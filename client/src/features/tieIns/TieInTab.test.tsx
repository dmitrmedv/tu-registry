import type { InstallationOrganizationDto, TieInDto } from '@tu-registry/shared';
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

const SVP = '5d0000000000000000000001';
const MD = '5d0000000000000000000002';
const organizations: InstallationOrganizationDto[] = [
  { id: MD, name: 'Монтажна дільниця', shortName: 'МД', isActive: true },
  { id: SVP, name: 'Служба врізок та підключень', shortName: 'СВП', isActive: true },
];
const scan = {
  name: 'Схема.pdf',
  size: 1000,
  uploadedAt: '2026-02-19T10:00:00.000Z',
  uploadedBy: person,
};

const saved: TieInDto = {
  id: 'tie000000000000000000001',
  applicationId: APP.id,
  organization: { id: SVP, name: 'Служба врізок та підключень', shortName: 'СВП' },
  tieInDate: null,
  enteredDate: '2026-02-19',
  scheme: null,
  formN: null,
  act: null,
  cancellation: null,
  createdBy: person,
  createdAt: '2026-02-19T10:00:00.000Z',
  version: 1,
};

function stubCard(rows: TieInDto[], connectionType = 'NON_STANDARD') {
  const created: unknown[] = [];
  server.use(
    signedInAs(owner),
    mock.get(BASE, () => HttpResponse.json(APP)),
    mock.get(`${BASE}/processing`, () => HttpResponse.json(makeProcessing())),
    mock.get(`${BASE}/history`, () => HttpResponse.json([])),
    mock.get(`${BASE}/responses`, () => HttpResponse.json([])),
    mock.get(`${BASE}/technical-conditions`, () =>
      HttpResponse.json([makeTechnicalConditions({ connectionType: connectionType as never })]),
    ),
    mock.get(`${BASE}/contracts`, () => HttpResponse.json([makeContract()])),
    mock.get(`${BASE}/projects`, () => HttpResponse.json([])),
    mock.get(`${BASE}/invoices`, () => HttpResponse.json([])),
    mock.get(`${BASE}/bills`, () => HttpResponse.json([])),
    mock.get(`${BASE}/subcontracts`, () => HttpResponse.json([])),
    mock.get(`${BASE}/tie-ins`, () => HttpResponse.json(rows)),
    mock.get('*/api/v1/installation-organizations', () => HttpResponse.json(organizations)),
    mock.post(`${BASE}/tie-ins`, async ({ request }) => {
      const body = (await request.json()) as { organizationId: string };
      created.push(body);
      const made = {
        ...saved,
        organization: body.organizationId === 'NONE' ? null : saved.organization,
      };
      rows.push(made);
      return HttpResponse.json(made, { status: 201 });
    }),
  );
  return { created };
}

describe('the tie-in (2026-12-06)', () => {
  const openDialog = async (user: ReturnType<typeof renderApp>['user']) => {
    await user.click(await screen.findByRole('button', { name: 'Додати модуль' }));
    const modules = within(await screen.findByRole('list', { name: 'Модулі' }));
    await user.click(modules.getByRole('button', { name: 'Врізка' }));
    return screen.findByRole('dialog', { name: 'Нова врізка' });
  };
  const optionsOf = (select: HTMLElement) =>
    within(select)
      .getAllByRole('option')
      .map((option) => option.textContent);

  it('is added: the department and the scheme; the date and the act come later (decision 90)', async () => {
    const { created } = stubCard([]);
    const { user } = renderApp(`/applications/${APP.id}`);
    const dialog = await openDialog(user);

    const department = within(dialog).getByLabelText('Відділ, що виконує врізання');
    expect(optionsOf(department)).toEqual([
      'Оберіть відділ',
      'Монтажна дільниця',
      'Служба врізок та підключень',
    ]);
    expect(within(dialog).getByText('Скан схеми')).toBeVisible();
    expect(within(dialog).getByText('Скан форми Н')).toBeVisible();
    expect(within(dialog).queryByText('Скан акта надання послуги з приєднання')).toBeNull();
    expect(
      within(dialog).queryByLabelText('Дата фактичного врізання (наряд на врізання)'),
    ).toBeNull();

    await user.selectOptions(department, SVP);
    await user.click(within(dialog).getByRole('button', { name: 'Додати' }));
    expect(await screen.findByText('Врізка (СВП) додано')).toBeVisible();
    expect(created).toEqual([{ organizationId: SVP, tieInDate: null }]);
  });

  it('offers «Без врізання» for more capacity, without the date', async () => {
    const { created } = stubCard([], 'NON_STANDARD_CAPACITY');
    const { user } = renderApp(`/applications/${APP.id}`);
    const dialog = await openDialog(user);
    const department = within(dialog).getByLabelText('Відділ, що виконує врізання');
    expect(optionsOf(department)).toContain('Без врізання');
    await user.selectOptions(department, 'NONE');
    expect(
      within(dialog).queryByLabelText('Дата фактичного врізання (наряд на врізання)'),
    ).toBeNull();
    await user.click(within(dialog).getByRole('button', { name: 'Додати' }));
    expect(await screen.findByText('Врізка (без врізання) додано')).toBeVisible();
    expect(created).toEqual([{ organizationId: 'NONE', tieInDate: null }]);
  });

  it('shows the tie-in in its tab with its scans', async () => {
    stubCard([
      { ...saved, tieInDate: '2026-02-20', scheme: scan, act: { ...scan, name: 'Акт.pdf' } },
    ]);
    renderApp(`/applications/${APP.id}?tab=tieIn`);
    const frame = await screen.findByRole('region', { name: 'Врізка (СВП) від 19.02.2026' });
    expect(frame).toHaveTextContent('Служба врізок та підключень');
    expect(within(frame).getByRole('button', { name: 'Переглянути скан схеми' })).toBeVisible();
    expect(within(frame).queryByRole('button', { name: 'Переглянути скан форми Н' })).toBeNull();
    // The tie-in done: its own part, with its act (decision 91).
    const done = screen.getByRole('region', { name: 'Виконання: Врізка (СВП)' });
    expect(done).toHaveTextContent('Дата фактичного врізання20.02.2026');
    expect(
      within(done).getByRole('button', {
        name: 'Переглянути скан акта надання послуги з приєднання',
      }),
    ).toBeVisible();
    expect(within(done).getByRole('button', { name: 'Змінити виконання' })).toBeVisible();
  });

  it('marks the tie-in done from its own part: the date, then the act', async () => {
    const patches: unknown[] = [];
    const uploads: string[] = [];
    stubCard([saved]);
    server.use(
      mock.patch(`${BASE}/tie-ins/:tid`, async ({ request }) => {
        patches.push(await request.json());
        return HttpResponse.json({ ...saved, tieInDate: '2026-02-20', version: 2 });
      }),
      mock.put(`${BASE}/tie-ins/:tid/files/:kind`, ({ params }) => {
        uploads.push(String(params.kind));
        return HttpResponse.json({ ...saved, tieInDate: '2026-02-20', act: scan, version: 2 });
      }),
    );
    const { user } = renderApp(`/applications/${APP.id}?tab=tieIn`);
    await screen.findByRole('region', { name: 'Врізка (СВП) від 19.02.2026' });
    // Not done yet: one action in its part, nothing in the rows.
    const done = screen.getByRole('region', { name: 'Виконання: Врізка (СВП)' });
    await user.click(within(done).getByRole('button', { name: 'Врізання виконано' }));

    const dialog = screen.getByRole('dialog', { name: 'Врізка (СВП)' });
    await user.type(
      within(dialog).getByLabelText('Дата фактичного врізання (наряд на врізання)'),
      '2026-02-20',
    );
    await user.upload(
      within(dialog).getByLabelText('PDF-файл скану'),
      new File(['%PDF'], 'Акт.pdf', { type: 'application/pdf' }),
    );
    await user.click(within(dialog).getByRole('button', { name: 'Зберегти' }));

    expect(await screen.findByText('Врізка (СВП) збережено')).toBeVisible();
    expect(patches).toEqual([{ organizationId: SVP, tieInDate: '2026-02-20', version: 1 }]);
    expect(uploads).toEqual(['act']);
  });
});
