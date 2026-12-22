import {
  type AgreementDto,
  EMPTY_SIGNER,
  type EstimateDto,
  type InvoiceDto,
  type SubcontractDto,
  type SubcontractorDto,
} from '@tu-registry/shared';
import { screen, waitFor, within } from '@testing-library/react';
import { http as mock, HttpResponse } from 'msw';
import { describe, expect, it } from 'vitest';
import {
  makeApplication,
  makeContract,
  makeProcessing,
  makeTechnicalConditions,
} from '@/test/fixtures';
import { renderApp } from '@/test/renderApp';
import { makeUser, server, signedInAs } from '@/test/server';

const owner = makeUser({ id: 'owner000000000000000001', role: 'USER' });
const APP = makeApplication();
const BASE = `*/api/v1/applications/${APP.id}`;
const person = { id: owner.id, fullName: 'Олена Коваль' };

const details = {
  vatPayer: false,
  director: 'Хаджиоглов І.Л.',
  directorGenitive: 'Хаджиоглова І.Л.',
  address: null,
  iban: null,
  bank: null,
  mfo: null,
  edrpou: null,
};
const subcontractors: SubcontractorDto[] = [
  { id: '5c0000000000000000000001', name: 'ТОВ «Спецмонтаж»', isActive: true, ...details },
  { id: '5c0000000000000000000002', name: 'ТОВ «Старий»', isActive: false, ...details },
];

const saved: SubcontractDto = {
  id: 'sub000000000000000000001',
  applicationId: APP.id,
  technicalConditionsId: 'tu000000000000000000001',
  connectionType: 'STANDARD',
  invoiceId: null,
  contractNumber: '3527',
  contractDate: '2026-02-19',
  amount: 30673.42,
  workDays: 60,
  dueDate: '2026-04-20',
  subcontractorId: subcontractors[0]!.id,
  subcontractor: { name: 'ТОВ «Спецмонтаж»', ...details },
  signerId: null,
  signer: EMPTY_SIGNER,
  scan: null,
  estimate: null,
  estimateScan: null,
  cancellation: null,
  createdBy: person,
  createdAt: '2026-02-19T10:00:00.000Z',
  version: 1,
};

/** The queues' sources (2026-12-13): a standard connection has none. */
type Sources = {
  connectionType?: 'STANDARD' | 'NON_STANDARD';
  agreements?: AgreementDto[];
  invoices?: InvoiceDto[];
  estimates?: EstimateDto[];
};

function stubCard(rows: SubcontractDto[], sources: Sources = {}) {
  const { connectionType = 'STANDARD', agreements = [], invoices = [], estimates = [] } = sources;
  const created: unknown[] = [];
  const uploads: string[] = [];
  server.use(
    signedInAs(owner),
    mock.get(BASE, () => HttpResponse.json(APP)),
    mock.get(`${BASE}/processing`, () => HttpResponse.json(makeProcessing())),
    mock.get(`${BASE}/history`, () => HttpResponse.json([])),
    mock.get(`${BASE}/responses`, () => HttpResponse.json([])),
    mock.get(`${BASE}/technical-conditions`, () =>
      HttpResponse.json([makeTechnicalConditions({ connectionType })]),
    ),
    mock.get(`${BASE}/contracts`, () => HttpResponse.json([makeContract({ connectionType })])),
    mock.get(`${BASE}/projects`, () => HttpResponse.json([])),
    mock.get(`${BASE}/invoices`, () => HttpResponse.json(invoices)),
    mock.get(`${BASE}/agreements`, () => HttpResponse.json(agreements)),
    mock.get(`${BASE}/estimates`, () => HttpResponse.json(estimates)),
    mock.get(`${BASE}/bills`, () => HttpResponse.json([])),
    mock.get(`${BASE}/subcontracts`, () => HttpResponse.json(rows)),
    mock.get(`${BASE}/subcontracts/draft`, () =>
      HttpResponse.json({ contractNumber: '3527', contractDate: '2026-02-19' }),
    ),
    mock.get('*/api/v1/subcontractors', () => HttpResponse.json(subcontractors)),
    mock.post(`${BASE}/subcontracts`, async ({ request }) => {
      created.push(await request.json());
      rows.push(saved);
      return HttpResponse.json(saved, { status: 201 });
    }),
    mock.put(`${BASE}/subcontracts/:sid/files/:kind`, async ({ params, request }) => {
      const form = await request.formData();
      uploads.push(`${String(params.kind)}:${[...form.keys()].join()}`);
      return HttpResponse.json(saved);
    }),
  );
  return { created, uploads };
}

const PROJECT = 'pr0000000000000000000001';
const calculation = (id: string, estimateQueue: number) =>
  ({ id, projectId: PROJECT, standard: false, estimateQueue, cancellation: null }) as InvoiceDto;
const agreementTo = (invoiceId: string, agreementNumber: number, agreementDate: string) =>
  ({
    id: `ag${invoiceId.slice(2)}`,
    invoiceId,
    kind: 'REGULAR',
    agreementNumber,
    agreementDate,
    cancellation: null,
  }) as AgreementDto;
const estimateOf = (queue: number, subcontractAmount: number, superseded = false) =>
  ({
    id: `es${queue}${superseded ? 'x' : ''}`,
    projectId: PROJECT,
    queue,
    subcontractAmount,
    superseded: superseded ? { at: '2026-02-01T10:00:00.000Z', by: person } : null,
  }) as EstimateDto;
/** Two queues, each with its agreement; the first one's subcontract is there already. */
const queues: Sources = {
  connectionType: 'NON_STANDARD',
  invoices: [
    calculation('ca0000000000000000000001', 1),
    calculation('ca0000000000000000000002', 2),
  ],
  agreements: [
    agreementTo('ca0000000000000000000001', 1, '2026-02-10'),
    agreementTo('ca0000000000000000000002', 2, '2026-02-15'),
  ],
  estimates: [estimateOf(1, 30000), estimateOf(2, 9000, true), estimateOf(2, 12500.5)],
};

describe('the subcontract (2026-12-01)', () => {
  it("is made to a free additional agreement, its queue estimate's sum (2026-12-13)", async () => {
    const first = { ...saved, invoiceId: 'ca0000000000000000000001' };
    const { created } = stubCard([first], queues);
    const { user } = renderApp(`/applications/${APP.id}?tab=subcontract`);

    // The shown subcontract names its agreement.
    expect(await screen.findByText('Дод. угода № 1 від 10.02.2026')).toBeVisible();
    await user.click(await screen.findByRole('button', { name: 'Додати договір субпідряду' }));
    const dialog = await screen.findByRole('dialog', { name: 'Новий договір субпідряду' });
    const agreement = within(dialog).getByLabelText('До додаткової угоди') as HTMLSelectElement;
    expect(
      Array.from(agreement.options).map((option) => [option.textContent, option.disabled]),
    ).toEqual([
      ['Оберіть додаткову угоду', true],
      ['Дод. угода № 1 від 10.02.2026 (є договір субпідряду)', true],
      ['Дод. угода № 2 від 15.02.2026', false],
    ]);
    // The free one by default, with the current estimate's subcontract sum of its queue.
    expect(agreement).toHaveValue('ca0000000000000000000002');
    const amount = within(dialog).getByLabelText('Сума договору, грн') as HTMLInputElement;
    expect(amount.value).toMatch(/^12\s500,50$/);
    // The sum may be changed.
    await user.clear(amount);
    await user.type(amount, '12000');
    await user.type(within(dialog).getByLabelText('Кількість днів на виконання робіт'), '30');
    await user.selectOptions(within(dialog).getByLabelText('Субпідрядник'), subcontractors[0]!.id);
    await user.click(within(dialog).getByRole('button', { name: 'Додати' }));

    await waitFor(() => expect(created).toHaveLength(1));
    expect(created[0]).toMatchObject({ invoiceId: 'ca0000000000000000000002', amount: 12000 });
  });

  it('＋ is inactive and says why when every agreement has its subcontract (2026-12-13)', async () => {
    stubCard(
      [
        { ...saved, invoiceId: 'ca0000000000000000000001' },
        { ...saved, id: 'sc0000000000000000000002', invoiceId: 'ca0000000000000000000002' },
      ],
      queues,
    );
    renderApp(`/applications/${APP.id}?tab=subcontract`);

    const add = await screen.findByRole('button', { name: 'Додати договір субпідряду' });
    await waitFor(() =>
      expect(add).toHaveAttribute(
        'title',
        'Зовнішні мережі кожної додаткової угоди вже доручено: новий договір — до нової угоди',
      ),
    );
    expect(add).toBeDisabled();
  });

  it('is added with the next number, today, the term and the files', async () => {
    const { created, uploads } = stubCard([]);
    const { user } = renderApp(`/applications/${APP.id}`);

    await user.click(await screen.findByRole('button', { name: 'Додати модуль' }));
    const modules = within(await screen.findByRole('list', { name: 'Модулі' }));
    await user.click(modules.getByRole('button', { name: 'Договір субпідряду' }));

    const dialog = await screen.findByRole('dialog', { name: 'Новий договір субпідряду' });
    expect(within(dialog).getByLabelText('№ договору')).toHaveValue('3527');
    expect(within(dialog).getByLabelText('Дата договору')).toHaveValue('2026-02-19');
    // Active subcontractors only.
    const select = within(dialog).getByLabelText('Субпідрядник');
    expect(
      within(select)
        .getAllByRole('option')
        .map((option) => option.textContent),
    ).toEqual(['Оберіть субпідрядника', 'ТОВ «Спецмонтаж»']);

    await user.type(within(dialog).getByLabelText('Сума договору, грн'), '30673,42');
    await user.type(within(dialog).getByLabelText('Кількість днів на виконання робіт'), '60');
    expect(within(dialog).getByText('20.04.2026')).toBeVisible();
    await user.selectOptions(select, subcontractors[0]!.id);
    await user.upload(
      // The contract's scan comes first, then the estimate and its scan.
      within(dialog).getAllByLabelText('PDF-файл скану')[0]!,
      new File(['%PDF'], 'Договір.pdf', { type: 'application/pdf' }),
    );
    await user.click(within(dialog).getByRole('button', { name: 'Додати' }));

    expect(await screen.findByText('Договір субпідряду № 3527 додано')).toBeVisible();
    expect(created).toEqual([
      {
        contractNumber: '3527',
        contractDate: '2026-02-19',
        amount: 30673.42,
        workDays: 60,
        subcontractorId: subcontractors[0]!.id,
        // A standard connection has no agreements (2026-12-13).
        invoiceId: null,
      },
    ]);
    expect(uploads).toEqual(['scan:scan']);
  });

  it('takes the general contractor’s signer from the department’s register', async () => {
    const { created } = stubCard([]);
    const signer = (id: string, name: string, defaultFor: string[]) => ({
      id,
      department: APP.department,
      person: `технічного директора ${name}`,
      basis: 'довіреності №188 від «25» грудня 2025 року',
      position: 'Технічний директор',
      name,
      city: 'м. Одеса',
      documents: ['AGREEMENT', 'SUBCONTRACT'],
      defaultFor,
      isActive: true,
    });
    const queried: (string | null)[] = [];
    server.use(
      mock.get('*/api/v1/signers', ({ request }) => {
        queried.push(new URL(request.url).searchParams.get('document'));
        return HttpResponse.json([
          signer('5a0000000000000000000001', 'М.В. Ладига', ['SUBCONTRACT']),
          signer('5a0000000000000000000002', 'О.О. Іваненко', []),
        ]);
      }),
    );
    const { user } = renderApp(`/applications/${APP.id}`);
    await user.click(await screen.findByRole('button', { name: 'Додати модуль' }));
    const modules = within(await screen.findByRole('list', { name: 'Модулі' }));
    await user.click(modules.getByRole('button', { name: 'Договір субпідряду' }));

    const dialog = await screen.findByRole('dialog', { name: 'Новий договір субпідряду' });
    expect(queried).toContain('SUBCONTRACT');
    // No signer's fields to type: a choice among the register's, the default one first.
    expect(within(dialog).queryByLabelText(/^В особі/)).toBeNull();
    const picker = within(dialog).getByLabelText('Підписант Генпідрядника');
    expect(picker).toHaveValue('5a0000000000000000000001');
    await user.selectOptions(picker, '5a0000000000000000000002');
    await user.type(within(dialog).getByLabelText('Сума договору, грн'), '100');
    await user.type(within(dialog).getByLabelText('Кількість днів на виконання робіт'), '10');
    await user.selectOptions(within(dialog).getByLabelText('Субпідрядник'), subcontractors[0]!.id);
    await user.click(within(dialog).getByRole('button', { name: 'Додати' }));
    await waitFor(() => expect(created[0]).toMatchObject({ signerId: '5a0000000000000000000002' }));
  });

  it('shows the subcontract in its tab', async () => {
    stubCard([saved]);
    renderApp(`/applications/${APP.id}?tab=subcontract`);
    const frame = await screen.findByRole('region', {
      name: 'Договір субпідряду № 3527 від 19.02.2026',
    });
    expect(frame).toHaveTextContent('ТОВ «Спецмонтаж» · єдиний податок');
    expect(frame).toHaveTextContent(/30\s673,42\sгрн/);
    expect(frame).toHaveTextContent('20.04.2026');
    expect(within(frame).getByRole('button', { name: 'Завантажити договір' })).toBeVisible();
  });
});
