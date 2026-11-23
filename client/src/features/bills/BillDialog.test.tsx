import type { BillDto, InvoiceDto } from '@tu-registry/shared';
import { screen, within } from '@testing-library/react';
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

const saved: BillDto = {
  id: 'bbbbbbbbbbbbbbbbbbbbbbbb',
  applicationId: APP.id,
  invoiceId: SECOND.id,
  agreementNumber: 2,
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
      paidAmount: 1200.12,
      paidDate: null,
      scan: null,
    },
    {
      key: 'EARTHWORKS:Стара робота',
      name: 'Стара робота',
      amount: null,
      billNumber: '7',
      billDate: null,
      paidAmount: null,
      paidDate: null,
      scan: null,
    },
  ],
  totals: { net: 1000, vat: 200, total: 1200 },
  cancellation: null,
  createdBy: person,
  createdAt: '2026-03-25T10:00:00.000Z',
  version: 1,
};

const stubCard = (created: unknown[], bills: BillDto[] = []) =>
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
  );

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
    expect(within(dialog).getByText('Всього без ПДВ').parentElement).toHaveTextContent(
      /1\s280,50\sгрн/,
    );
    expect(within(dialog).getByText('ПДВ 20%').parentElement).toHaveTextContent(/256,10\sгрн/);
    expect(within(dialog).getByText('Разом').parentElement).toHaveTextContent(/1\s536,60\sгрн/);

    const construction = lineOf(dialog, 'Будівельно-монтажні роботи');
    await user.type(construction.getByLabelText('№ рахунку'), '12');
    await user.type(construction.getByLabelText('Дата рахунку'), '2026-03-25');
    await user.type(construction.getByLabelText('Оплачено, грн'), '1200,12');
    await user.tab();
    expect((construction.getByLabelText('Оплачено, грн') as HTMLInputElement).value).toMatch(
      /^1\s200,12$/,
    );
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
    expect(within(dialog).getByText('Разом').parentElement).toHaveTextContent(/600,00\sгрн/);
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
            paidAmount: 1200.12,
            paidDate: null,
          },
          { key: 'TIE_IN', billNumber: null, billDate: null, paidAmount: null, paidDate: null },
          {
            key: 'EARTHWORKS:Нанесення геодезії',
            billNumber: null,
            billDate: null,
            paidAmount: null,
            paidDate: null,
          },
        ],
      },
    ]);
  });

  it('checks the payment date against the bill date', async () => {
    stubCard([]);
    const { user } = renderApp(`/applications/${APP.id}`);
    await addModule(user, 'Рахунок');
    const dialog = await screen.findByRole('dialog', { name: 'Новий рахунок' });
    const construction = lineOf(dialog, 'Будівельно-монтажні роботи');
    await user.type(construction.getByLabelText('Дата рахунку'), '2026-03-25');
    await user.type(construction.getByLabelText('Дата оплати'), '2026-03-24');

    await user.click(within(dialog).getByRole('button', { name: 'Додати' }));

    expect(
      await construction.findByText('Дата оплати не може бути раніше дати рахунку'),
    ).toBeVisible();
  });

  it('shows the bill: its lines with what was billed and paid, a dropped work, the VAT', async () => {
    stubCard([], [saved]);
    renderApp(`/applications/${APP.id}`);

    const tab = await screen.findByRole('tab', { name: 'Рахунок' });
    tab.click();
    const bill = await screen.findByRole('region', { name: 'Рахунок до дод. угоди № 2' });
    expect(within(bill).getByText('№ 126-8 від 24.03.2026')).toBeVisible();
    expect(
      within(bill).getByRole('region', { name: 'Будівельно-монтажні роботи' }),
    ).toHaveTextContent(/Рахунок № 12 від 25\.03\.2026 · оплачено 1\s200,12\sгрн/);
    expect(within(bill).getByRole('region', { name: 'Стара робота' })).toHaveTextContent(
      'немає в розрахунку',
    );
    expect(within(bill).getByText('Разом:').parentElement).toHaveTextContent(/1\s200,00\sгрн/);
  });

  it("adds a line's scan right on the tab, PDF only", async () => {
    const uploads: string[] = [];
    const withScan: BillDto = {
      ...saved,
      lines: saved.lines.map((line, index) =>
        index === 0
          ? {
              ...line,
              scan: {
                name: 'Рахунок 12.pdf',
                size: 1000,
                uploadedAt: '2026-03-25T10:00:00.000Z',
                uploadedBy: person,
              },
            }
          : line,
      ),
    };
    stubCard([], [saved]);
    server.use(
      mock.put(`${BASE}/bills/${saved.id}/lines/:key/scan`, ({ params }) => {
        uploads.push(String(params.key));
        return HttpResponse.json(withScan);
      }),
    );
    const { user } = renderApp(`/applications/${APP.id}`);
    await user.click(await screen.findByRole('tab', { name: 'Рахунок' }));
    const bill = await screen.findByRole('region', { name: 'Рахунок до дод. угоди № 2' });
    const old = within(within(bill).getByRole('region', { name: 'Стара робота' }));
    expect(old.getByRole('button', { name: 'Додати скан: Стара робота' })).toBeVisible();

    await user.upload(old.getByLabelText('PDF-файл скану: Стара робота'), makePdf('Рахунок 7.pdf'));

    expect(await screen.findByText('Скан додано')).toBeVisible();
    expect(uploads).toEqual(['EARTHWORKS:Стара робота']);

    // A file that is not a PDF is refused before it is sent.
    await user.upload(
      old.getByLabelText('PDF-файл скану: Стара робота'),
      new File(['x'], 'scan.txt', { type: 'text/plain' }),
    );
    expect(uploads).toHaveLength(1);
  });

  it('removes a scan after a confirmation', async () => {
    const removals: string[] = [];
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
      ],
    };
    stubCard([], [withScan]);
    server.use(
      mock.delete(`${BASE}/bills/${saved.id}/lines/:key/scan`, ({ params }) => {
        removals.push(String(params.key));
        return HttpResponse.json(saved);
      }),
    );
    const { user } = renderApp(`/applications/${APP.id}`);
    await user.click(await screen.findByRole('tab', { name: 'Рахунок' }));
    const line = within(await screen.findByRole('region', { name: 'Будівельно-монтажні роботи' }));
    expect(
      line.getByRole('button', { name: 'Відкрити скан: Будівельно-монтажні роботи' }),
    ).toBeVisible();

    await user.click(
      line.getByRole('button', { name: 'Видалити скан: Будівельно-монтажні роботи' }),
    );
    const confirm = await screen.findByRole('dialog', {
      name: 'Видалити скан рахунку «Будівельно-монтажні роботи»?',
    });
    await user.click(within(confirm).getByRole('button', { name: 'Видалити' }));

    expect(await screen.findByText('Скан видалено')).toBeVisible();
    expect(removals).toEqual(['CONSTRUCTION']);
  });
});
