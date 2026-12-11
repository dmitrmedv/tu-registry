import type { BillDto, InvoiceDto } from '@tu-registry/shared';
import { screen, waitFor, within } from '@testing-library/react';
import { http as mock, HttpResponse } from 'msw';
import { describe, expect, it } from 'vitest';
import { makeApplication, makeContract, makePdf, makeProcessing } from '@/test/fixtures';
import { addModule, renderApp } from '@/test/renderApp';
import { makeUser, server, signedInAs } from '@/test/server';

const owner = makeUser({ id: 'owner000000000000000001', role: 'USER' });
const APP = makeApplication();
const BASE = `*/api/v1/applications/${APP.id}`;
const person = { id: owner.id, fullName: 'Олена Коваль' };

const invoice = (id: string, agreementNumber: number, works: InvoiceDto['works']): InvoiceDto => ({
  id,
  applicationId: APP.id,
  projectId: 'aaaaaaaaaaaaaaaaaaaaaaaa',
  standard: false,
  invoiceNumber: null,
  agreementNumber,
  invoiceDate: '2026-03-25',
  comment: null,
  works,
  totals: { CONSTRUCTION: 0, TIE_IN: 0, WORK_PLAN: 0, EARTHWORKS: 0, total: 0 },
  workingDays: 3,
  overdueBy: 0,
  basis: null,
  cancellation: null,
  createdBy: person,
  createdAt: '2026-03-25T10:00:00.000Z',
  version: 1,
});

const FIRST = invoice('111111111111111111111111', 1, [
  { group: 'CONSTRUCTION', name: 'Будівельно-монтажні роботи', amount: 500 },
]);
const SECOND = invoice('222222222222222222222222', 2, [
  { group: 'CONSTRUCTION', name: 'Будівельно-монтажні роботи', amount: 1000 },
  { group: 'TIE_IN', name: 'Врізання', amount: 200 },
  { group: 'WORK_PLAN', name: 'Пуск та наладка ШРП', amount: 50.5 },
  { group: 'EARTHWORKS', name: 'Нанесення геодезії', amount: 30 },
]);
const OLD_CONTRACT = makeContract({ id: 'cccccccccccccccccccccc01', contractNumber: '125-8' });
const CONTRACT = makeContract({
  id: 'cccccccccccccccccccccc02',
  contractNumber: '126-8',
  contractDate: '2026-03-24',
});

const PAYMENT_1 = 'aaaaaaaaaaaaaaaaaaaaaa01';
const PAYMENT_2 = 'aaaaaaaaaaaaaaaaaaaaaa02';

const saved: BillDto = {
  id: 'bbbbbbbbbbbbbbbbbbbbbbbb',
  applicationId: APP.id,
  invoiceId: SECOND.id,
  standard: false,
  agreementNumber: 2,
  payer: null,
  contractId: CONTRACT.id,
  contractNumber: '126-8',
  contractDate: '2026-03-24',
  lines: [
    {
      key: 'CONSTRUCTION',
      name: 'Будівельно-монтажні роботи',
      amount: 1000,
      billNumber: '12',
      billDate: '2026-03-25',
      scan: null,
      payments: [
        { id: PAYMENT_1, amount: 1000.12, date: '2026-03-25', receipt: null },
        { id: PAYMENT_2, amount: 200, date: '2026-03-26', receipt: null },
      ],
      paid: 1200.12,
    },
    {
      key: 'EARTHWORKS:Стара робота',
      name: 'Стара робота',
      amount: null,
      billNumber: '7',
      billDate: null,
      scan: null,
      payments: [],
      paid: 0,
    },
  ],
  totals: { net: 833.33, vat: 166.67, total: 1000 },
  cancellation: null,
  createdBy: person,
  createdAt: '2026-03-25T10:00:00.000Z',
  version: 1,
};

/** The bill as it was before any payment: the payments are entered from the table's row. */
const unpaid: BillDto = {
  ...saved,
  lines: saved.lines.map((line) => ({ ...line, payments: [], paid: 0 })),
};

/** The scans sent: «CONSTRUCTION scan», «CONSTRUCTION receipt <payment>», «… removed». */
const scanCalls: string[] = [];
const scanPath = ({
  key,
  pid,
}: {
  key?: string | readonly string[];
  pid?: string | readonly string[];
}) => `${String(key)} ${pid ? `receipt ${String(pid)}` : 'scan'}`;

const stubCard = (created: unknown[], bills: BillDto[] = []) => {
  scanCalls.length = 0;
  server.use(
    signedInAs(owner),
    mock.get(BASE, () => HttpResponse.json(APP)),
    mock.get(`${BASE}/processing`, () => HttpResponse.json(makeProcessing())),
    mock.get(`${BASE}/history`, () => HttpResponse.json([])),
    mock.get(`${BASE}/responses`, () => HttpResponse.json([])),
    mock.get(`${BASE}/technical-conditions`, () => HttpResponse.json([])),
    mock.get(`${BASE}/contracts`, () => HttpResponse.json([CONTRACT, OLD_CONTRACT])),
    mock.get(`${BASE}/projects`, () => HttpResponse.json([])),
    mock.get(`${BASE}/estimates`, () => HttpResponse.json([])),
    mock.get(`${BASE}/invoices`, () => HttpResponse.json([FIRST, SECOND])),
    mock.get(`${BASE}/bills`, () => HttpResponse.json(bills)),
    mock.post(`${BASE}/bills`, async ({ request }) => {
      created.push(await request.json());
      return HttpResponse.json(saved, { status: 201 });
    }),
    mock.patch(`${BASE}/bills/:bid`, async ({ request }) => {
      created.push(await request.json());
      return HttpResponse.json(saved);
    }),
    ...['/lines/:key/scan', '/lines/:key/payments/:pid/receipt'].flatMap((path) => [
      mock.put(`${BASE}/bills/:bid${path}`, ({ params }) => {
        scanCalls.push(scanPath(params));
        return HttpResponse.json(saved);
      }),
      mock.delete(`${BASE}/bills/:bid${path}`, ({ params }) => {
        scanCalls.push(`${scanPath(params)} removed`);
        return HttpResponse.json(saved);
      }),
    ]),
  );
};

const lineOf = (dialog: HTMLElement, name: string) =>
  within(within(dialog).getByRole('region', { name }));

describe('bill in the application card', () => {
  it('starts from the latest agreement and contract; the lines follow the calculation', async () => {
    const created: unknown[] = [];
    stubCard(created);
    const { user } = renderApp(`/applications/${APP.id}`);

    await addModule(user, 'Рахунок');
    const dialog = await screen.findByRole('dialog', { name: 'Новий рахунок' });
    expect(within(dialog).getByLabelText('Рахунок до додаткової угоди №')).toHaveValue(SECOND.id);
    expect(within(dialog).getByLabelText('договору №')).toHaveValue(CONTRACT.id);

    // Construction; the tie-in with the work plan; each earthworks permit on its own.
    const regions = within(dialog)
      .getAllByRole('region')
      .map((region) => region.getAttribute('aria-label'));
    expect(regions).toEqual(['Будівельно-монтажні роботи', 'Врізання', 'Нанесення геодезії']);
    expect(within(dialog).getByRole('region', { name: 'Врізання' })).toHaveTextContent(
      /250,50\sгрн/,
    );
    // The sums include the VAT: it is taken out of them.
    expect(within(dialog).getByText('Всього без ПДВ').parentElement).toHaveTextContent(
      /1\s067,08\sгрн/,
    );
    expect(within(dialog).getByText('ПДВ 20%').parentElement).toHaveTextContent(/213,42\sгрн/);
    expect(within(dialog).getByText('Разом').parentElement).toHaveTextContent(/1\s280,50\sгрн/);

    const construction = lineOf(dialog, 'Будівельно-монтажні роботи');
    await user.type(construction.getByLabelText('№ рахунку'), '12');
    await user.type(construction.getByLabelText('Дата рахунку'), '2026-03-25');
    // The payments are a later event, entered from the table (decision 90).
    expect(construction.queryByLabelText(/Оплачено, грн/)).toBeNull();
    expect(construction.queryByRole('button', { name: 'Додати оплату' })).toBeNull();
    await user.type(lineOf(dialog, 'Врізання').getByLabelText('№ рахунку'), '13');

    // Another agreement: its lines; what was typed stays with its line.
    await user.selectOptions(
      within(dialog).getByLabelText('Рахунок до додаткової угоди №'),
      FIRST.id,
    );
    expect(within(dialog).getAllByRole('region')).toHaveLength(1);
    expect(lineOf(dialog, 'Будівельно-монтажні роботи').getByLabelText('№ рахунку')).toHaveValue(
      '12',
    );
    expect(within(dialog).getByText('Разом').parentElement).toHaveTextContent(/500,00\sгрн/);
    await user.selectOptions(
      within(dialog).getByLabelText('Рахунок до додаткової угоди №'),
      SECOND.id,
    );
    await user.selectOptions(within(dialog).getByLabelText('договору №'), OLD_CONTRACT.id);

    await user.click(within(dialog).getByRole('button', { name: 'Додати' }));

    expect(await screen.findByText('Рахунок до дод. угоди № 2 додано')).toBeVisible();
    expect(created).toEqual([
      {
        invoiceId: SECOND.id,
        contractId: OLD_CONTRACT.id,
        lines: [
          {
            key: 'CONSTRUCTION',
            billNumber: '12',
            billDate: '2026-03-25',
            payments: [],
          },
          { key: 'TIE_IN', billNumber: null, billDate: null, payments: [] },
          {
            key: 'EARTHWORKS:Нанесення геодезії',
            billNumber: null,
            billDate: null,
            payments: [],
          },
        ],
      },
    ]);
  });

  it('bills a standard connection by its calculation: one line, its one sum (2026-12-01)', async () => {
    const created: unknown[] = [];
    const STANDARD = makeContract({
      id: 'cccccccccccccccccccccc03',
      connectionType: 'STANDARD',
      contractNumber: '127',
      contractDate: '2026-03-26',
    });
    const CALCULATION: InvoiceDto = {
      ...invoice('333333333333333333333333', 1, [
        { group: 'CONSTRUCTION', name: 'Вартість стандартного приєднання', amount: 24000 },
      ]),
      projectId: null,
      standard: true,
      agreementNumber: null,
      workingDays: null,
      totals: { CONSTRUCTION: 24000, TIE_IN: 0, WORK_PLAN: 0, EARTHWORKS: 0, total: 24000 },
    };
    stubCard([]);
    server.use(
      mock.get(`${BASE}/contracts`, () => HttpResponse.json([STANDARD, CONTRACT])),
      mock.get(`${BASE}/invoices`, () => HttpResponse.json([FIRST, SECOND, CALCULATION])),
      mock.post(`${BASE}/bills`, async ({ request }) => {
        created.push(await request.json());
        return HttpResponse.json(
          {
            ...saved,
            invoiceId: CALCULATION.id,
            standard: true,
            agreementNumber: null,
            contractId: STANDARD.id,
            contractNumber: '127',
            lines: [],
          },
          { status: 201 },
        );
      }),
    );
    const { user } = renderApp(`/applications/${APP.id}`);

    await addModule(user, 'Рахунок');
    const dialog = await screen.findByRole('dialog', { name: 'Новий рахунок' });
    expect(within(dialog).queryByLabelText('Рахунок до додаткової угоди №')).toBeNull();
    expect(within(dialog).getByLabelText('Рахунок до договору №')).toHaveValue(STANDARD.id);
    expect(
      within(dialog)
        .getAllByRole('region')
        .map((region) => region.getAttribute('aria-label')),
    ).toEqual(['Стандартне приєднання']);
    expect(within(dialog).getByText('Разом').parentElement).toHaveTextContent(/24\s000,00\sгрн/);
    await user.type(lineOf(dialog, 'Стандартне приєднання').getByLabelText('№ рахунку'), '31');

    await user.click(within(dialog).getByRole('button', { name: 'Додати' }));

    expect(await screen.findByText('Рахунок до договору № 127 додано')).toBeVisible();
    expect(created).toEqual([
      {
        invoiceId: CALCULATION.id,
        contractId: STANDARD.id,
        lines: [{ key: 'STANDARD', billNumber: '31', billDate: null, payments: [] }],
      },
    ]);
  });

  it('enters a line’s payments from its row, in parts; the rest of the bill kept', async () => {
    const sent: unknown[] = [];
    stubCard(sent, [unpaid]);
    const { user } = renderApp(`/applications/${APP.id}`);
    await user.click(await screen.findByRole('tab', { name: 'Рахунок' }));
    const row = within(await screen.findByRole('row', { name: 'Будівельно-монтажні роботи' }));
    // A work no longer in the calculation is not paid.
    expect(
      within(screen.getByRole('row', { name: 'Стара робота' })).queryByRole('button'),
    ).toBeNull();
    await user.click(
      row.getByRole('button', { name: 'Внести оплату: Будівельно-монтажні роботи' }),
    );

    const dialog = await screen.findByRole('dialog', {
      name: 'Оплата: Будівельно-монтажні роботи',
    });
    // The line's payments only: the bill's own data stays as it is.
    expect(within(dialog).queryByLabelText('№ рахунку')).toBeNull();
    expect(within(dialog).queryByLabelText('договору №')).toBeNull();
    expect(within(dialog).getAllByRole('region')).toHaveLength(1);
    const line = lineOf(dialog, 'Будівельно-монтажні роботи');
    // One payment to fill in; more when paid in parts (2026-12-01).
    const first = within(line.getByRole('group', { name: 'Оплата 1' }));
    await user.type(first.getByLabelText(/Оплачено, грн/), '1000,12');
    await user.tab();
    expect((first.getByLabelText(/Оплачено, грн/) as HTMLInputElement).value).toMatch(
      /^1\s000,12$/,
    );
    await user.type(first.getByLabelText(/Дата оплати/), '2026-03-25');
    await user.click(line.getByRole('button', { name: 'Додати оплату' }));
    const second = within(line.getByRole('group', { name: 'Оплата 2' }));
    await user.type(second.getByLabelText(/Оплачено, грн/), '200');
    const receipt = (n: number) =>
      line.getByRole('button', {
        name: `Додати скан квитанції (оплата ${n}): Будівельно-монтажні роботи`,
      });
    // The receipt once the payment's sum and date are in (2026-12-01).
    expect(receipt(2)).toBeDisabled();
    await user.type(second.getByLabelText(/Дата оплати/), '2026-03-26');
    expect(receipt(2)).toBeEnabled();
    await user.upload(
      line.getByLabelText('PDF-файл (скан квитанції (оплата 2): Будівельно-монтажні роботи)'),
      makePdf('Квитанція 2.pdf'),
    );
    expect(line.getByText(/Сплачено разом: 1\s200,12\sгрн/)).toBeVisible();
    expect(scanCalls).toEqual([]);
    await user.click(within(dialog).getByRole('button', { name: 'Зберегти' }));

    expect(await screen.findByText('Оплату збережено: Будівельно-монтажні роботи')).toBeVisible();
    // The whole bill, as it was, with the line's payments; then the receipt to its payment.
    expect(sent).toEqual([
      {
        version: 1,
        invoiceId: SECOND.id,
        contractId: CONTRACT.id,
        lines: [
          {
            key: 'CONSTRUCTION',
            billNumber: '12',
            billDate: '2026-03-25',
            payments: [
              { id: null, amount: 1000.12, date: '2026-03-25' },
              { id: null, amount: 200, date: '2026-03-26' },
            ],
          },
          { key: 'TIE_IN', billNumber: null, billDate: null, payments: [] },
          {
            key: 'EARTHWORKS:Нанесення геодезії',
            billNumber: null,
            billDate: null,
            payments: [],
          },
          { key: 'EARTHWORKS:Стара робота', billNumber: '7', billDate: null, payments: [] },
        ],
      },
    ]);
    expect(scanCalls).toEqual([`CONSTRUCTION receipt ${PAYMENT_2}`]);
  });

  it('checks the payment date against the bill date', async () => {
    stubCard([], [unpaid]);
    const { user } = renderApp(`/applications/${APP.id}`);
    await user.click(await screen.findByRole('tab', { name: 'Рахунок' }));
    await user.click(
      await screen.findByRole('button', { name: 'Внести оплату: Будівельно-монтажні роботи' }),
    );
    const dialog = await screen.findByRole('dialog', {
      name: 'Оплата: Будівельно-монтажні роботи',
    });
    const construction = lineOf(dialog, 'Будівельно-монтажні роботи');
    await user.click(construction.getByRole('button', { name: 'Додати оплату' }));
    const first = within(construction.getByRole('group', { name: 'Оплата 1' }));
    await user.type(first.getByLabelText(/Оплачено, грн/), '100');
    await user.type(first.getByLabelText(/Дата оплати/), '2026-03-24');

    await user.click(within(dialog).getByRole('button', { name: 'Зберегти' }));

    // A payment added is filled in or removed: its sum and date are required.
    const second = within(construction.getByRole('group', { name: 'Оплата 2' }));
    expect(await second.findByText('Вкажіть суму числом')).toBeVisible();
    expect(second.getByText('Вкажіть дату оплати')).toBeVisible();
    await user.click(
      second.getByRole('button', { name: 'Видалити оплату 2: Будівельно-монтажні роботи' }),
    );
    expect(construction.queryByRole('group', { name: 'Оплата 2' })).toBeNull();

    await user.click(within(dialog).getByRole('button', { name: 'Зберегти' }));
    expect(await first.findByText('Дата оплати не може бути раніше дати рахунку')).toBeVisible();
  });

  it('shows the bill: a row per work with its sum with VAT and payment, a dropped work', async () => {
    stubCard([], [saved]);
    renderApp(`/applications/${APP.id}`);

    const tab = await screen.findByRole('tab', { name: 'Рахунок' });
    tab.click();
    const bill = await screen.findByRole('region', { name: 'Рахунок до дод. угоди № 2' });
    expect(bill).toHaveTextContent('Додаткова угода № 2');
    const construction = within(bill).getByRole('row', { name: 'Будівельно-монтажні роботи' });
    // The bill, the sum with VAT, then each payment and its date: all of it paid.
    expect(construction).toHaveTextContent(
      /№ 12 від 25\.03\.261\s000,00\sгрн1\s000,12\sгрн200,00\sгрнразом 1\s200,12\sгрн25\.03\.202626\.03\.2026Сплачено/,
    );
    const old = within(bill).getByRole('row', { name: 'Стара робота' });
    expect(old).toHaveTextContent('немає в розрахунку');
    expect(old).toHaveTextContent('Не сплачено');
    expect(within(bill).getByText('Загальна вартість:').parentElement).toHaveTextContent(
      /1\s000,00\sгрн/,
    );
    expect(within(bill).getByText('Сплачено:').parentElement).toHaveTextContent(/1\s200,12\sгрн/);
    expect(within(bill).getByText('Переплата:').parentElement).toHaveTextContent(/200,12\sгрн/);
  });

  it('paid exactly: no remainder line (2026-11-27)', async () => {
    const exact: BillDto = {
      ...saved,
      lines: saved.lines.map((line) =>
        line.key === 'CONSTRUCTION'
          ? { ...line, payments: [{ ...line.payments[0]!, amount: 1000 }], paid: 1000 }
          : line,
      ),
    };
    stubCard([], [exact]);
    const { user } = renderApp(`/applications/${APP.id}`);
    await user.click(await screen.findByRole('tab', { name: 'Рахунок' }));
    const bill = await screen.findByRole('region', { name: 'Рахунок до дод. угоди № 2' });
    expect(within(bill).getByText('Сплачено:').parentElement).toHaveTextContent(/1\s000,00\sгрн/);
    expect(within(bill).queryByText('Залишок:')).not.toBeInTheDocument();
    expect(within(bill).queryByText('Переплата:')).not.toBeInTheDocument();
  });

  it('names the payer of a tripartite agreement: the bill goes to it (2026-11-29)', async () => {
    stubCard([], [{ ...saved, payer: 'ТОВ «Платник»' }]);
    const { user } = renderApp(`/applications/${APP.id}`);
    await user.click(await screen.findByRole('tab', { name: 'Рахунок' }));
    const bill = await screen.findByRole('region', { name: 'Рахунок до дод. угоди № 2' });
    expect(within(bill).getByText('Платник: ТОВ «Платник»')).toBeVisible();
  });

  it('takes the bill’s scan in a new bill: sent once it is saved', async () => {
    const created: unknown[] = [];
    stubCard(created);
    const { user } = renderApp(`/applications/${APP.id}`);
    await addModule(user, 'Рахунок');
    const dialog = await screen.findByRole('dialog', { name: 'Новий рахунок' });
    const line = lineOf(dialog, 'Будівельно-монтажні роботи');

    await user.upload(
      line.getByLabelText('PDF-файл (скан рахунку: Будівельно-монтажні роботи)'),
      makePdf('Рахунок 12.pdf'),
    );
    expect(line.getByText('Рахунок 12.pdf')).toBeVisible();
    // A file that is not a PDF is refused at once.
    await user.upload(
      line.getByLabelText('PDF-файл (скан рахунку: Будівельно-монтажні роботи)'),
      new File(['x'], 'scan.txt', { type: 'text/plain' }),
    );
    expect(line.queryByText('scan.txt')).toBeNull();
    expect(scanCalls).toEqual([]);

    await user.click(within(dialog).getByRole('button', { name: 'Додати' }));

    expect(await screen.findByText('Рахунок до дод. угоди № 2 додано')).toBeVisible();
    // The bill first, then its scan.
    expect(created).toHaveLength(1);
    expect(scanCalls).toEqual(['CONSTRUCTION scan']);
  });

  it('opens the scans from the tab; without one the cells are plain text', async () => {
    const withScans: BillDto = {
      ...saved,
      lines: [
        {
          ...saved.lines[0]!,
          scan: {
            name: 'Рахунок 12.pdf',
            size: 1000,
            uploadedAt: '2026-03-25T10:00:00.000Z',
            uploadedBy: person,
          },
          payments: [
            saved.lines[0]!.payments[0]!,
            {
              ...saved.lines[0]!.payments[1]!,
              receipt: {
                name: 'Квитанція 2.pdf',
                size: 1000,
                uploadedAt: '2026-03-26T10:00:00.000Z',
                uploadedBy: person,
              },
            },
          ],
        },
        saved.lines[1]!,
      ],
    };
    stubCard([], [withScans]);
    const { user } = renderApp(`/applications/${APP.id}`);
    await user.click(await screen.findByRole('tab', { name: 'Рахунок' }));
    const row = within(await screen.findByRole('row', { name: 'Будівельно-монтажні роботи' }));
    expect(
      row.getByRole('button', { name: 'Відкрити скан рахунку: Будівельно-монтажні роботи' }),
    ).toBeVisible();
    // Each payment's sum opens its own receipt; the first has none: plain text (2026-11-26).
    expect(row.getAllByRole('button').map((button) => button.getAttribute('aria-label'))).toEqual([
      'Відкрити скан рахунку: Будівельно-монтажні роботи',
      'Відкрити скан квитанції: Будівельно-монтажні роботи, оплата 2',
      // Another part, or a correction (decision 90).
      'Змінити оплату: Будівельно-монтажні роботи',
    ]);
    expect(
      within(screen.getByRole('row', { name: 'Стара робота' })).queryByRole('button'),
    ).toBeNull();
  });

  it('removes a scan in the bill’s dialog, replaces a receipt in the payments’ — on «Зберегти»', async () => {
    const created: unknown[] = [];
    const withScan: BillDto = {
      ...saved,
      lines: [
        {
          ...saved.lines[0]!,
          scan: {
            name: 'Рахунок 12.pdf',
            size: 1000,
            uploadedAt: '2026-03-25T10:00:00.000Z',
            uploadedBy: person,
          },
        },
        saved.lines[1]!,
      ],
    };
    stubCard(created, [withScan]);
    const { user } = renderApp(`/applications/${APP.id}`);
    await user.click(await screen.findByRole('tab', { name: 'Рахунок' }));
    await user.click(await screen.findByRole('button', { name: 'Редагувати' }));
    const dialog = await screen.findByRole('dialog', { name: 'Рахунок до дод. угоди № 2' });
    const line = lineOf(dialog, 'Будівельно-монтажні роботи');
    // The bill's own data: the payments are their own action (decision 90).
    expect(line.queryByRole('group', { name: 'Оплата 1' })).toBeNull();

    await user.click(
      line.getByRole('button', { name: 'Видалити скан рахунку: Будівельно-монтажні роботи' }),
    );
    expect(line.getByText('(буде видалено)')).toBeVisible();
    expect(scanCalls).toEqual([]);
    await user.click(within(dialog).getByRole('button', { name: 'Зберегти' }));

    expect(await screen.findByText('Рахунок до дод. угоди № 2 збережено')).toBeVisible();
    // The payments as they were, unseen in the dialog.
    const stored = {
      key: 'CONSTRUCTION',
      billNumber: '12',
      billDate: '2026-03-25',
      payments: [
        { id: PAYMENT_1, amount: 1000.12, date: '2026-03-25' },
        { id: PAYMENT_2, amount: 200, date: '2026-03-26' },
      ],
    };
    expect((created[0] as { lines: unknown[] }).lines[0]).toEqual(stored);
    expect(scanCalls).toEqual(['CONSTRUCTION scan removed']);

    // Stored payments are filled in: their receipts may be added at once.
    await user.click(
      screen.getByRole('button', { name: 'Змінити оплату: Будівельно-монтажні роботи' }),
    );
    const paying = await screen.findByRole('dialog', {
      name: 'Оплата: Будівельно-монтажні роботи',
    });
    const paid = lineOf(paying, 'Будівельно-монтажні роботи');
    expect(
      (
        within(paid.getByRole('group', { name: 'Оплата 1' })).getByLabelText(
          /Оплачено, грн/,
        ) as HTMLInputElement
      ).value,
    ).toMatch(/^1\s000,12$/);
    await user.upload(
      paid.getByLabelText('PDF-файл (скан квитанції (оплата 1): Будівельно-монтажні роботи)'),
      makePdf('Квитанція 1.pdf'),
    );
    await waitFor(() => expect(paid.getByText('(буде додано)')).toBeVisible());
    await user.click(within(paying).getByRole('button', { name: 'Зберегти' }));

    expect(await screen.findByText('Оплату збережено: Будівельно-монтажні роботи')).toBeVisible();
    expect((created[1] as { lines: unknown[] }).lines[0]).toEqual(stored);
    expect(scanCalls).toEqual(['CONSTRUCTION scan removed', `CONSTRUCTION receipt ${PAYMENT_1}`]);
  });
});
