import type { InvoiceDto, ProjectDto } from '@tu-registry/shared';
import { screen, within } from '@testing-library/react';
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

const saved: InvoiceDto = {
  id: 'inv000000000000000000009',
  applicationId: APP.id,
  projectId: null,
  standard: true,
  invoiceNumber: null,
  agreementNumber: null,
  estimateQueue: null,
  invoiceDate: '2026-03-25',
  comment: null,
  works: [{ group: 'CONSTRUCTION', name: 'Вартість стандартного приєднання', amount: 24000 }],
  totals: { CONSTRUCTION: 24000, TIE_IN: 0, WORK_PLAN: 0, EARTHWORKS: 0, total: 24000 },
  workingDays: null,
  overdueBy: 0,
  basis: null,
  cancellation: null,
  createdBy: person,
  createdAt: '2026-03-25T10:00:00.000Z',
  version: 1,
};

const project: ProjectDto = {
  id: 'pr0000000000000000000001',
  applicationId: APP.id,
  technicalConditionsId: 'tu000000000000000000001',
  approvalNumber: '86',
  approvalDate: '2026-04-20',
  designOrganization: 'ТОВ «Проєктбуд»',
  designOrganizationId: 'dd0000000000000000000001',
  engineer: { id: 'e00000000000000000000001', fullName: 'Бойко Андрій' },
  scan: null,
  previousScans: [],
  cancellation: null,
  createdBy: person,
  createdAt: '2026-04-20T10:00:00.000Z',
  version: 1,
};

/** A standard connection's card: its TU and contract, the invoices and projects as given. */
function stubCard(invoices: InvoiceDto[], projects: ProjectDto[] = []) {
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
      HttpResponse.json([makeContract({ connectionType: 'STANDARD', contractNumber: '127' })]),
    ),
    mock.get(`${BASE}/projects`, () => HttpResponse.json(projects)),
    mock.get(`${BASE}/estimates`, () => HttpResponse.json([])),
    mock.get(`${BASE}/invoices`, () => HttpResponse.json(invoices)),
    mock.get(`${BASE}/bills`, () => HttpResponse.json([])),
    mock.get(`${BASE}/subcontracts`, () => HttpResponse.json([])),
    mock.post(`${BASE}/invoices/standard`, async ({ request }) => {
      created.push(await request.json());
      invoices.push(saved);
      return HttpResponse.json(saved, { status: 201 });
    }),
    mock.put(`${BASE}/invoices/:iid/files/:kind`, ({ params }) => {
      uploads.push(String(params.kind));
      return HttpResponse.json(saved);
    }),
  );
  return { created, uploads };
}

describe('a standard connection’s calculation (2026-12-01)', () => {
  it('comes after the contract: one sum with the certificate of the cost', async () => {
    const { created, uploads } = stubCard([]);
    const { user } = renderApp(`/applications/${APP.id}`);

    // The calculation and its bill before the project.
    await user.click(await screen.findByRole('button', { name: 'Додати модуль' }));
    const modules = within(await screen.findByRole('list', { name: 'Модулі' }));
    expect(modules.getAllByRole('button').map((button) => button.textContent)).toEqual([
      // No response for a registrar (2026-12-26).
      'Технічні умовиуже додано',
      'Договіруже додано',
      'Розрахунок',
      'Рахунок',
      'Проєкт',
      'Договір субпідряду',
      'Монтаж',
      'Врізка',
    ]);
    await user.click(modules.getByRole('button', { name: 'Розрахунок' }));

    const dialog = await screen.findByRole('dialog', {
      name: 'Розрахунок стандартного приєднання',
    });
    // No agreement, no number, no date: the moment it is entered is kept.
    expect(within(dialog).queryByLabelText('До додаткової угоди №')).toBeNull();
    expect(within(dialog).queryByLabelText('№ розрахунку')).toBeNull();
    expect(within(dialog).queryByLabelText('Дата розрахунку')).toBeNull();
    expect(within(dialog).queryByText('Робіт ще не додано.')).toBeNull();
    expect(within(dialog).getByText(/Потужність за ТУ: 2,5 м³\/год/)).toBeVisible();
    expect(
      within(dialog).getByRole('link', { name: 'Калькулятор вартості приєднання НКРЕКП' }),
    ).toHaveAttribute('href', 'https://www.nerc.gov.ua/calculator-gas');
    expect(within(dialog).getByText('Скан довідки про вартість')).toBeVisible();

    await user.click(within(dialog).getByRole('button', { name: 'Додати' }));
    expect(await within(dialog).findByText('Вкажіть суму числом')).toBeVisible();
    expect(created).toEqual([]);

    const amount = within(dialog).getByLabelText('Вартість приєднання з ПДВ, грн');
    await user.type(amount, '24000');
    await user.tab();
    expect((amount as HTMLInputElement).value).toMatch(/^24\s000,00$/);
    await user.upload(
      within(dialog).getByLabelText('PDF-файл скану'),
      new File(['%PDF'], 'Довідка.pdf', { type: 'application/pdf' }),
    );
    await user.click(within(dialog).getByRole('button', { name: 'Додати' }));

    expect(
      await screen.findByText(/^Розрахунок від 25\.03\.2026,? \d\d:\d\d додано$/),
    ).toBeVisible();
    expect(created).toEqual([{ comment: null, amount: 24000 }]);
    expect(uploads).toEqual(['basis']);
  });

  it('shows its one sum, no agreement, no export; its project has no estimate', async () => {
    stubCard(
      [
        {
          ...saved,
          basis: { name: 'Довідка.pdf', size: 4, uploadedAt: saved.createdAt, uploadedBy: person },
        },
      ],
      [project],
    );
    const { user } = renderApp(`/applications/${APP.id}?tab=invoice`);

    const view = await screen.findByRole('region', {
      name: /^Розрахунок від 25\.03\.2026,? \d\d:\d\d$/,
    });
    expect(
      within(view).getByRole('region', { name: 'Вартість стандартного приєднання' }),
    ).toHaveTextContent(/24\s000,00\sгрн/);
    expect(within(view).queryByText('Додаткова угода')).toBeNull();
    expect(within(view).queryByRole('button', { name: 'Завантажити розрахунок' })).toBeNull();
    expect(
      within(view).getByRole('button', { name: 'Відкрити скан довідки про вартість' }),
    ).toBeVisible();

    await user.click(screen.getByRole('tab', { name: 'Проєкт' }));
    expect(await screen.findByText('ТОВ «Проєктбуд»')).toBeVisible();
    expect(screen.queryByText(/Кошторис/)).toBeNull();
  });
});
