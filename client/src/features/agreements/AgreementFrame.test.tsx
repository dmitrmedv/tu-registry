import {
  type AgreementDto,
  type BillDto,
  EMPTY_SIGNER,
  type InvoiceDto,
} from '@tu-registry/shared';
import { screen, waitFor, within } from '@testing-library/react';
import { http as mock, HttpResponse } from 'msw';
import { describe, expect, it } from 'vitest';
import { makeApplication, makeContract, makeProcessing } from '@/test/fixtures';
import { renderApp } from '@/test/renderApp';
import { makeUser, server, signedInAs } from '@/test/server';

const owner = makeUser({ id: 'owner000000000000000001', role: 'USER' });
const APP = makeApplication();
const BASE = `*/api/v1/applications/${APP.id}`;
const person = { id: owner.id, fullName: 'Олена Коваль' };

const invoice = (id: string, agreementNumber: number | null, total: number): InvoiceDto => ({
  id,
  applicationId: APP.id,
  projectId: 'aaaaaaaaaaaaaaaaaaaaaaaa',
  standard: false,
  invoiceNumber: null,
  agreementNumber,
  estimateQueue: null,
  invoiceDate: '2026-03-25',
  comment: null,
  works: [{ group: 'CONSTRUCTION', name: 'Будівельно-монтажні роботи', amount: total }],
  totals: { CONSTRUCTION: total, TIE_IN: 0, WORK_PLAN: 0, EARTHWORKS: 0, total },
  workingDays: 3,
  overdueBy: 0,
  basis: null,
  cancellation: null,
  createdBy: person,
  createdAt: '2026-03-25T10:00:00.000Z',
  version: 1,
});

const CALCULATION = invoice('111111111111111111111111', null, 554533.23);
const CONTRACT = makeContract({
  id: 'cccccccccccccccccccccc02',
  contractNumber: '5476',
  contractDate: '2026-03-24',
});

/** The calculation's bill to the contract: an agreement is drawn up on it (2026-12-12). */
const BILL: BillDto = {
  id: 'bbbbbbbbbbbbbbbbbbbbbbbb',
  applicationId: APP.id,
  invoiceId: CALCULATION.id,
  standard: false,
  agreementNumber: null,
  payer: null,
  contractId: CONTRACT.id,
  contractNumber: CONTRACT.contractNumber,
  contractDate: CONTRACT.contractDate,
  lines: [],
  totals: { net: 0, vat: 0, total: 0 },
  cancellation: null,
  createdBy: person,
  createdAt: '2026-03-25T10:00:00.000Z',
  version: 1,
};

const saved: AgreementDto = {
  id: 'dddddddddddddddddddddddd',
  applicationId: APP.id,
  contractId: CONTRACT.id,
  invoiceId: CALCULATION.id,
  kind: 'REGULAR',
  agreementNumber: 1,
  agreementDate: '2026-03-25',
  amount: 554533.23,
  term: null,
  customerParty: null,
  customerDetails: null,
  payer: null,
  payerParty: null,
  payerDetails: null,
  signer: EMPTY_SIGNER,
  cancellation: null,
  createdBy: person,
  createdAt: '2026-03-25T10:00:00.000Z',
  version: 1,
};

const stubCard = (created: unknown[], agreements: AgreementDto[] = [], bills = [BILL]) =>
  server.use(
    signedInAs(owner),
    mock.get(BASE, () => HttpResponse.json(APP)),
    mock.get(`${BASE}/processing`, () => HttpResponse.json(makeProcessing())),
    mock.get(`${BASE}/history`, () => HttpResponse.json([])),
    mock.get(`${BASE}/responses`, () => HttpResponse.json([])),
    mock.get(`${BASE}/technical-conditions`, () => HttpResponse.json([])),
    mock.get(`${BASE}/contracts`, () => HttpResponse.json([CONTRACT])),
    mock.get(`${BASE}/projects`, () => HttpResponse.json([])),
    mock.get(`${BASE}/estimates`, () => HttpResponse.json([])),
    mock.get(`${BASE}/invoices`, () => HttpResponse.json([CALCULATION])),
    mock.get(`${BASE}/bills`, () => HttpResponse.json(bills)),
    mock.get(`${BASE}/agreements`, () => HttpResponse.json(agreements)),
    mock.post(`${BASE}/agreements`, async ({ request }) => {
      created.push(await request.json());
      return HttpResponse.json(saved, { status: 201 });
    }),
  );

/** A new agreement's kind is chosen first (2026-11-29). */
const chooseKind = async (user: { click: (element: Element) => Promise<void> }, kind: RegExp) => {
  const choice = await screen.findByRole('group', { name: 'Вид додаткової угоди' });
  await user.click(within(choice).getByRole('button', { name: kind }));
};

describe('additional agreement in the contract tab (2026-11-27)', () => {
  it('starts as № 1 with the calculation’s date and total, the term empty', async () => {
    const created: unknown[] = [];
    stubCard(created);
    const { user } = renderApp(`/applications/${APP.id}?tab=contract`);

    await user.click(await screen.findByRole('button', { name: 'Додати додаткову угоду' }));
    await chooseKind(user, /^Звичайна/);
    const dialog = await screen.findByRole('dialog', { name: 'Нова додаткова угода' });
    const form = within(dialog);
    expect(form.getByLabelText('Розрахунок')).toHaveValue(CALCULATION.id);
    expect(form.getByLabelText('№ додаткової угоди')).toHaveValue('1');
    expect(form.getByLabelText('Дата додаткової угоди')).toHaveValue('2026-03-25');
    expect((form.getByLabelText('Вартість приєднання, грн') as HTMLInputElement).value).toMatch(
      /^554\s533,23$/,
    );
    expect(form.getByLabelText('Строк приєднання (до)')).toHaveValue('');

    await user.click(form.getByRole('button', { name: 'Додати' }));
    await waitFor(() =>
      expect(created).toEqual([
        {
          kind: 'REGULAR',
          contractId: CONTRACT.id,
          invoiceId: CALCULATION.id,
          agreementNumber: 1,
          agreementDate: '2026-03-25',
          amount: 554533.23,
          term: null,
          customerParty: null,
          customerDetails: null,
          payer: null,
          payerParty: null,
          payerDetails: null,
          signer: EMPTY_SIGNER,
        },
      ]),
    );
  });

  it('signs for the operator as the department’s register says; changed here for this one only', async () => {
    const created: { signer?: unknown }[] = [];
    const signer = {
      person: 'технічного директора Ладиги Максима Валентиновича',
      basis: 'довіреності №188 від «25» грудня 2025р.',
      position: 'Технічний директор\nАТ «Одесагаз»',
      name: 'М.В. Ладига',
      city: 'м. Одеса',
    };
    stubCard(created);
    const queried: (string | null)[] = [];
    const other = { ...signer, name: 'О.О. Іваненко', basis: 'наказу № 1' };
    const register = (id: string, fields: typeof signer, defaultFor: string[]) => ({
      id,
      department: CONTRACT.department,
      ...fields,
      documents: ['AGREEMENT'],
      defaultFor,
      isActive: true,
    });
    server.use(
      mock.get('*/api/v1/signers', ({ request }) => {
        queried.push(new URL(request.url).searchParams.get('document'));
        return HttpResponse.json([
          register('5a0000000000000000000001', other, []),
          register('5a0000000000000000000002', signer, ['AGREEMENT']),
        ]);
      }),
    );
    const { user } = renderApp(`/applications/${APP.id}?tab=contract`);
    await user.click(await screen.findByRole('button', { name: 'Додати додаткову угоду' }));
    await chooseKind(user, /^Звичайна/);
    const form = within(await screen.findByRole('dialog', { name: 'Нова додаткова угода' }));
    expect(form.getByRole('group', { name: 'Підписант виконавця' })).toBeVisible();
    expect(queried).toContain('AGREEMENT');
    expect(form.getByLabelText('Що діє на підставі')).toHaveValue(signer.basis);
    expect(form.getByLabelText('Підписант з реєстру')).toHaveValue('5a0000000000000000000002');
    // Another of the register fills the fields; then the default again.
    await user.selectOptions(
      form.getByLabelText('Підписант з реєстру'),
      '5a0000000000000000000001',
    );
    expect(form.getByLabelText('Що діє на підставі')).toHaveValue('наказу № 1');
    await user.selectOptions(
      form.getByLabelText('Підписант з реєстру'),
      '5a0000000000000000000002',
    );
    await user.clear(form.getByLabelText('Що діє на підставі'));
    await user.type(form.getByLabelText('Що діє на підставі'), 'наказу № 5');
    await user.click(form.getByRole('button', { name: 'Додати' }));
    await waitFor(() => expect(created[0]?.signer).toEqual({ ...signer, basis: 'наказу № 5' }));
  });

  it('states a later queue’s whole construction cost so far (2026-11-29)', async () => {
    // The earlier queues' agreements, each to its own calculation (2026-12-13).
    const first = { ...saved, invoiceId: 'cccccccccccccccccccccc01' };
    const second = {
      ...saved,
      id: 'dddddddddddddddddddddd02',
      invoiceId: 'cccccccccccccccccccccc02',
      agreementNumber: 2,
      amount: 100.5,
    };
    stubCard([], [first, second]);
    const { user } = renderApp(`/applications/${APP.id}?tab=contract`);
    const frame = await screen.findByRole('region', { name: 'Додаткова угода № 2' });
    expect(
      within(frame).getByText('Загальна вартість будівництва').parentElement,
    ).toHaveTextContent(/554\s633,73\sгрн/);

    await user.click(within(frame).getByRole('button', { name: 'Додати додаткову угоду' }));
    await chooseKind(user, /^Звичайна/);
    const dialog = await screen.findByRole('dialog', { name: 'Нова додаткова угода' });
    const amount = within(dialog).getByLabelText('Вартість приєднання, грн');
    await user.clear(amount);
    await user.type(amount, '1000');
    expect(
      within(dialog).getByText('Загальна вартість будівництва').parentElement,
    ).toHaveTextContent(/555\s633,73\sгрн/);
    // № 1 is the first queue: no whole to state.
    const number = within(dialog).getByLabelText('№ додаткової угоди');
    await user.clear(number);
    await user.type(number, '1');
    expect(within(dialog).queryByText('Загальна вартість будівництва')).toBeNull();
  });

  it('is chosen tripartite before its form: the payer is asked, the number is the next (2026-11-29)', async () => {
    const created: Record<string, unknown>[] = [];
    const rows: AgreementDto[] = [saved];
    stubCard(created as unknown[]);
    server.use(
      mock.get(`${BASE}/agreements`, () => HttpResponse.json(rows)),
      mock.post(`${BASE}/agreements`, async ({ request }) => {
        const body = (await request.json()) as Record<string, unknown>;
        created.push(body);
        rows.push({
          ...saved,
          id: 'dddddddddddddddddddddd03',
          kind: 'TRIPARTITE',
          agreementNumber: 2,
          payer: String(body.payer),
        });
        return HttpResponse.json(rows.at(-1), { status: 201 });
      }),
    );
    const { user } = renderApp(`/applications/${APP.id}?tab=contract`);
    const frame = await screen.findByRole('region', { name: 'Додаткова угода № 1' });

    await user.click(within(frame).getByRole('button', { name: 'Додати додаткову угоду' }));
    // The only billed calculation has its ordinary one: only a tripartite is left (2026-12-13).
    const kinds = within(await screen.findByRole('group', { name: 'Вид додаткової угоди' }));
    const regular = kinds.getByRole('button', { name: /^Звичайна/ });
    expect(regular).toBeDisabled();
    expect(regular).toHaveTextContent(
      'До кожного розрахунку з рахунком уже є звичайна додаткова угода: нова — до нового розрахунку',
    );
    await chooseKind(user, /^Тристороння/);
    const dialog = await screen.findByRole('dialog', { name: 'Нова тристороння додаткова угода' });
    const form = within(dialog);
    // On the ordinary one's calculation, numbered after it.
    expect(form.getByLabelText('Розрахунок')).toHaveValue(CALCULATION.id);
    expect(form.getByLabelText('№ додаткової угоди')).toHaveValue('2');
    expect(form.queryByText('Загальна вартість будівництва')).toBeNull();
    await user.type(form.getByLabelText(/^Платник/, { selector: 'input' }), 'ТОВ «Платник»');
    await user.click(form.getByRole('button', { name: 'Додати' }));

    await waitFor(() =>
      expect(created).toEqual([
        expect.objectContaining({
          kind: 'TRIPARTITE',
          agreementNumber: 2,
          payer: 'ТОВ «Платник»',
          payerParty: null,
          payerDetails: null,
        }),
      ]),
    );
    const shown = await screen.findByRole('region', { name: 'Додаткова угода № 2' });
    expect(within(shown).getByText('Платник').parentElement).toHaveTextContent('ТОВ «Платник»');
    // Its Word template is to come.
    expect(within(shown).queryByRole('button', { name: 'Сформувати документ Word' })).toBeNull();
  });

  it('offers only a calculation without an ordinary agreement; the taken one is shown (2026-12-13)', async () => {
    const next = invoice('222222222222222222222222', 2, 1000);
    stubCard([], [saved], [BILL, { ...BILL, id: 'bbbbbbbbbbbbbbbbbbbbbb02', invoiceId: next.id }]);
    server.use(mock.get(`${BASE}/invoices`, () => HttpResponse.json([CALCULATION, next])));
    const { user } = renderApp(`/applications/${APP.id}?tab=contract`);
    const frame = await screen.findByRole('region', { name: 'Додаткова угода № 1' });

    await user.click(within(frame).getByRole('button', { name: 'Додати додаткову угоду' }));
    await chooseKind(user, /^Звичайна/);
    const dialog = await screen.findByRole('dialog', { name: 'Нова додаткова угода' });
    const calculation = within(dialog).getByLabelText('Розрахунок') as HTMLSelectElement;
    expect(calculation).toHaveValue(next.id);
    const taken = Array.from(calculation.options).find(
      (option) => option.value === CALCULATION.id,
    )!;
    expect(taken).toBeDisabled();
    expect(taken.textContent).toMatch(/\(є додаткова угода\)$/);
  });

  it('numbers the next one after the contract’s valid agreements', async () => {
    // № 3 is to an earlier queue's calculation: this one's ordinary agreement is still to make.
    stubCard([], [{ ...saved, agreementNumber: 3, invoiceId: 'cccccccccccccccccccccc00' }]);
    const { user } = renderApp(`/applications/${APP.id}?tab=contract`);
    const frame = await screen.findByRole('region', { name: 'Додаткова угода № 3' });
    expect(frame).toHaveTextContent(/№ 3 від 25\.03\.2026/);
    expect(frame).toHaveTextContent(/554\s533,23\sгрн/);
    // No term yet — no row (2026-12-11).
    expect(within(frame).queryByText('Строк приєднання')).toBeNull();

    await user.click(within(frame).getByRole('button', { name: 'Додати додаткову угоду' }));
    await chooseKind(user, /^Звичайна/);
    const dialog = await screen.findByRole('dialog', { name: 'Нова додаткова угода' });
    expect(within(dialog).getByLabelText('№ додаткової угоди')).toHaveValue('4');
  });

  it('waits for the calculation’s bill: the agreement is drawn up on it (2026-12-12)', async () => {
    stubCard(
      [],
      [],
      [{ ...BILL, cancellation: { reason: 'Помилка', at: BILL.createdAt, by: person } }],
    );
    renderApp(`/applications/${APP.id}?tab=contract`);
    expect(await screen.findByRole('button', { name: 'Додати додаткову угоду' })).toBeDisabled();
    expect(
      screen.getByText('Спершу додайте рахунок: додаткова угода складається на його основі.'),
    ).toBeVisible();
  });

  it('a further one waits for a bill too: the add icon is off without one', async () => {
    stubCard([], [saved], []);
    renderApp(`/applications/${APP.id}?tab=contract`);
    const frame = await screen.findByRole('region', { name: 'Додаткова угода № 1' });
    const add = within(frame).getByRole('button', { name: 'Додати додаткову угоду' });
    expect(add).toBeDisabled();
    expect(add).toHaveAttribute(
      'title',
      'Спершу додайте рахунок: додаткова угода складається на його основі',
    );
  });
});
