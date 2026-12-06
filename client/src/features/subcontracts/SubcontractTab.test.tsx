import { EMPTY_SIGNER, type SubcontractDto, type SubcontractorDto } from '@tu-registry/shared';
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

function stubCard(rows: SubcontractDto[]) {
  const created: unknown[] = [];
  const uploads: string[] = [];
  server.use(
    signedInAs(owner),
    mock.get(BASE, () => HttpResponse.json(APP)),
    mock.get(`${BASE}/processing`, () => HttpResponse.json(makeProcessing())),
    mock.get(`${BASE}/history`, () => HttpResponse.json([])),
    mock.get(`${BASE}/responses`, () => HttpResponse.json([])),
    mock.get(`${BASE}/technical-conditions`, () =>
      HttpResponse.json([makeTechnicalConditions({ connectionType: 'STANDARD' })]),
    ),
    mock.get(`${BASE}/contracts`, () =>
      HttpResponse.json([makeContract({ connectionType: 'STANDARD' })]),
    ),
    mock.get(`${BASE}/projects`, () => HttpResponse.json([])),
    mock.get(`${BASE}/invoices`, () => HttpResponse.json([])),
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

describe('the subcontract (2026-12-01)', () => {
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
