import type {
  DesignOrganizationDto,
  EngineerDto,
  EstimateDto,
  ProjectDto,
} from '@tu-registry/shared';
import { screen, waitFor, within } from '@testing-library/react';
import { http as mock, HttpResponse } from 'msw';
import { describe, expect, it } from 'vitest';
import { makeApplication, makeProcessing, makeTechnicalConditions } from '@/test/fixtures';
import { addModule, renderApp } from '@/test/renderApp';
import { makeUser, server, signedInAs } from '@/test/server';

const owner = makeUser({ id: 'owner000000000000000001', role: 'USER' });
const APP = makeApplication();
const BASE = `*/api/v1/applications/${APP.id}`;
const PROJECT_ID = 'pr0000000000000000000001';
const ESTIMATE_ID = 'es0000000000000000000001';

const engineers: EngineerDto[] = [
  {
    id: 'e00000000000000000000001',
    fullName: 'Бойко Андрій',
    department: 'ODESA',
    isActive: true,
    user: null,
  },
  {
    id: 'e00000000000000000000002',
    fullName: 'Ткач Ярослав',
    department: 'ODESA',
    isActive: true,
    user: null,
  },
];

const ORGANIZATION_ID = 'dd0000000000000000000001';
const organizations: DesignOrganizationDto[] = [
  { id: 'dd0000000000000000000002', name: 'ПП «Застара»', licenseValidUntil: '2020-01-31' },
  { id: ORGANIZATION_ID, name: 'ТОВ «Проєктбуд»', licenseValidUntil: '2099-12-31' },
];

const project = (overrides: Partial<ProjectDto> = {}): ProjectDto => ({
  id: PROJECT_ID,
  applicationId: APP.id,
  technicalConditionsId: 'tu000000000000000000001',
  approvalNumber: '125/П',
  designOrganization: 'ТОВ «Проєктбуд»',
  designOrganizationId: 'dd0000000000000000000001',
  approvalDate: '2026-03-25',
  engineer: { id: engineers[0]!.id, fullName: 'Бойко Андрій' },
  scan: null,
  previousScans: [],
  cancellation: null,
  createdBy: { id: owner.id, fullName: 'Олена Коваль' },
  createdAt: '2026-03-25T10:00:00.000Z',
  version: 1,
  ...overrides,
});

const estimate = (overrides: Partial<EstimateDto> = {}): EstimateDto => ({
  id: ESTIMATE_ID,
  applicationId: APP.id,
  projectId: PROJECT_ID,
  queue: 1,
  checkDate: '2026-03-26',
  amount: 12345.67,
  subcontractAmount: null,
  scan: null,
  imd: null,
  superseded: null,
  createdBy: { id: owner.id, fullName: 'Олена Коваль' },
  createdAt: '2026-03-26T10:00:00.000Z',
  version: 1,
  ...overrides,
});

/** The card with its documents; the projects and estimates as given. */
const stubCard = (projects: ProjectDto[], estimates: { rows: EstimateDto[] }) =>
  server.use(
    signedInAs(owner),
    mock.get(BASE, () => HttpResponse.json(APP)),
    mock.get(`${BASE}/processing`, () => HttpResponse.json(makeProcessing())),
    mock.get(`${BASE}/history`, () => HttpResponse.json([])),
    mock.get(`${BASE}/responses`, () => HttpResponse.json([])),
    mock.get(`${BASE}/contracts`, () => HttpResponse.json([])),
    mock.get(`${BASE}/projects`, () => HttpResponse.json(projects)),
    mock.get(`${BASE}/estimates`, () => HttpResponse.json(estimates.rows)),
    mock.get(`${BASE}/invoices`, () => HttpResponse.json([])),
    mock.get(`${BASE}/technical-conditions`, () => HttpResponse.json([makeTechnicalConditions()])),
    mock.get('*/api/v1/engineers', () => HttpResponse.json(engineers)),
    mock.get('*/api/v1/design-organizations', () => HttpResponse.json(organizations)),
  );

describe('project in the application card', () => {
  it('adds a project by the TU engineer, without the estimate', async () => {
    const created: unknown[] = [];
    stubCard([], { rows: [] });
    server.use(
      mock.post(`${BASE}/projects`, async ({ request }) => {
        created.push(await request.json());
        return HttpResponse.json(project(), { status: 201 });
      }),
    );
    const { user } = renderApp(`/applications/${APP.id}`);

    await addModule(user, 'Проєкт');
    const dialog = await screen.findByRole('dialog', { name: 'Новий проєкт' });
    const engineer = await within(dialog).findByLabelText('Виконавець');
    expect(engineer).toHaveValue(engineers[0]!.id);
    expect(within(dialog).queryByLabelText('Дата перевірки кошторису')).toBeNull();
    await user.type(within(dialog).getByLabelText('№ узгодження'), '125/П');
    await user.click(within(dialog).getByRole('button', { name: 'Додати' }));
    expect(
      await within(dialog).findByText('Оберіть проєктну організацію', { selector: 'p' }),
    ).toBeVisible();
    // An expired license is shown, but cannot be chosen (2026-12-12).
    const organization = within(dialog).getByLabelText('Проєктна організація');
    expect(
      within(organization).getByRole('option', {
        name: 'ПП «Застара» (ліцензія закінчилась 31.01.2020)',
      }),
    ).toBeDisabled();
    await user.selectOptions(organization, 'ТОВ «Проєктбуд»');
    await user.click(within(dialog).getByRole('button', { name: 'Додати' }));

    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(created).toEqual([
      {
        approvalNumber: '125/П',
        approvalDate: expect.any(String),
        designOrganizationId: ORGANIZATION_ID,
        engineer: engineers[0]!.id,
      },
    ]);
  });

  it('keeps the typed-in organization of an older project; the server refuses an expired one', async () => {
    const sent: unknown[] = [];
    stubCard([project({ designOrganization: 'ПП «Старий запис»', designOrganizationId: null })], {
      rows: [],
    });
    server.use(
      mock.patch(`${BASE}/projects/${PROJECT_ID}`, async ({ request }) => {
        const body = await request.json();
        sent.push(body);
        if ((body as { designOrganizationId?: string }).designOrganizationId) {
          const message = 'Ліцензія проєктної організації закінчилась 11.12.2026';
          return HttpResponse.json(
            {
              error: {
                code: 'VALIDATION_ERROR',
                message,
                details: { formErrors: [], fieldErrors: { designOrganizationId: [message] } },
              },
            },
            { status: 400 },
          );
        }
        return HttpResponse.json(project({ approvalNumber: '126/П', designOrganizationId: null }));
      }),
    );
    const { user } = renderApp(`/applications/${APP.id}?tab=project`);

    const frame = await screen.findByRole('region', { name: /^Проєкт № 125\/П від / });
    expect(frame).toHaveTextContent('ПП «Старий запис»');
    await user.click(within(frame).getByRole('button', { name: 'Редагувати' }));
    const dialog = await screen.findByRole('dialog', { name: 'Проєкт № 125/П' });
    const organization = await within(dialog).findByLabelText('Проєктна організація');
    expect(organization).toHaveDisplayValue('ПП «Старий запис» (не з довідника)');

    await user.selectOptions(organization, 'ТОВ «Проєктбуд»');
    await user.click(within(dialog).getByRole('button', { name: 'Зберегти' }));
    expect(
      await within(dialog).findByText('Ліцензія проєктної організації закінчилась 11.12.2026'),
    ).toBeVisible();

    await user.selectOptions(organization, 'ПП «Старий запис» (не з довідника)');
    const number = within(dialog).getByLabelText('№ узгодження');
    await user.clear(number);
    await user.type(number, '126/П');
    await user.click(within(dialog).getByRole('button', { name: 'Зберегти' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(sent).toEqual([
      { version: 1, designOrganizationId: ORGANIZATION_ID },
      { version: 1, approvalNumber: '126/П' },
    ]);
  });

  it('adds the estimate beside the project: its sum, then the IMD check file', async () => {
    const estimates = { rows: [] as EstimateDto[] };
    const created: unknown[] = [];
    const uploads: string[] = [];
    stubCard([project()], estimates);
    server.use(
      mock.post(`${BASE}/estimates`, async ({ request }) => {
        created.push(await request.json());
        estimates.rows = [estimate()];
        return HttpResponse.json(estimate(), { status: 201 });
      }),
      mock.put(`${BASE}/estimates/${ESTIMATE_ID}/files/:kind`, async ({ params, request }) => {
        const form = await request.formData();
        uploads.push(`${String(params.kind)}:${(form.get('imd') as File).name}`);
        return HttpResponse.json(estimate());
      }),
    );
    const { user } = renderApp(`/applications/${APP.id}?tab=project`);

    const frame = await screen.findByRole('region', { name: 'Кошторис до проєкту № 125/П' });
    await user.click(await within(frame).findByRole('button', { name: 'Додати кошторис' }));
    const dialog = await screen.findByRole('dialog', { name: 'Новий кошторис' });
    await user.type(within(dialog).getByLabelText('Дата перевірки кошторису'), '2026-03-26');
    await user.type(within(dialog).getByLabelText('Сума кошторису, грн'), '12345,67');
    await user.type(within(dialog).getByLabelText('Сума по кошторису (субпідряд), грн'), '4000,5');
    await user.upload(
      within(dialog).getByLabelText('Файл IMD'),
      new File(['IMD'], 'Перевірка.imd', { type: '' }),
    );
    await user.click(within(dialog).getByRole('button', { name: 'Додати' }));

    await waitFor(() => expect(uploads).toEqual(['imd:Перевірка.imd']));
    expect(created).toEqual([
      { queue: 1, checkDate: '2026-03-26', amount: 12345.67, subcontractAmount: 4000.5 },
    ]);
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    const shown = await screen.findByRole('region', { name: 'Кошторис до проєкту № 125/П' });
    await waitFor(() => expect(shown).toHaveTextContent('26.03.2026'));
  });

  it('recalculates the estimate: the replaced one is paged to as «Перераховано»', async () => {
    const estimates = {
      rows: [
        estimate({
          amount: 1000,
          superseded: {
            at: '2026-04-10T09:00:00.000Z',
            by: { id: owner.id, fullName: 'Олена Коваль' },
          },
          imd: {
            name: 'Перший.imd',
            size: 3,
            uploadedAt: '2026-03-26T10:00:00.000Z',
            uploadedBy: { id: owner.id, fullName: 'Олена Коваль' },
          },
        }),
        estimate({ id: 'es0000000000000000000002', amount: 1500, checkDate: null }),
      ],
    };
    const created: unknown[] = [];
    stubCard([project()], estimates);
    server.use(
      mock.post(`${BASE}/estimates`, async ({ request }) => {
        created.push(await request.json());
        return HttpResponse.json(estimate({ id: 'es0000000000000000000003' }), { status: 201 });
      }),
    );
    const { user } = renderApp(`/applications/${APP.id}?tab=project`);

    const frame = await screen.findByRole('region', { name: 'Кошторис до проєкту № 125/П' });
    // The current one first: the last, so › is off.
    await waitFor(() => expect(frame).toHaveTextContent(/1\s500,00/));
    expect(frame).not.toHaveTextContent('Перераховано');
    expect(within(frame).getByRole('button', { name: 'Наступний кошторис' })).toBeDisabled();
    expect(within(frame).getByRole('button', { name: 'Редагувати кошторис' })).toBeEnabled();

    await user.click(within(frame).getByRole('button', { name: 'Попередній кошторис' }));
    expect(frame).toHaveTextContent('Перераховано');
    expect(frame).toHaveTextContent(/1\s000,00/);
    expect(
      within(frame).getByRole('button', { name: 'Завантажити файл перевірки кошторису (.imd)' }),
    ).toBeEnabled();
    expect(within(frame).queryByRole('button', { name: 'Редагувати кошторис' })).toBeNull();
    // Only the current estimate of a queue is recalculated (2026-12-13).
    expect(within(frame).queryByRole('button', { name: 'Перерахувати кошторис' })).toBeNull();

    await user.click(within(frame).getByRole('button', { name: 'Наступний кошторис' }));
    expect(frame).toHaveTextContent('Черга№ 1');
    await user.click(within(frame).getByRole('button', { name: 'Перерахувати кошторис' }));
    const dialog = await screen.findByRole('dialog', { name: 'Перерахований кошторис' });
    expect(dialog).toHaveTextContent('проєкт не зміниться');
    await user.type(within(dialog).getByLabelText('Сума кошторису, грн'), '2000');
    await user.click(within(dialog).getByRole('button', { name: 'Додати' }));
    // The subcontract sum is optional: left empty.
    await waitFor(() =>
      expect(created).toEqual([
        { queue: 1, checkDate: null, amount: 2000, subcontractAmount: null },
      ]),
    );
  });

  it("adds the next queue's estimate beside the current one (2026-12-13)", async () => {
    const created: unknown[] = [];
    stubCard([project()], { rows: [estimate({ amount: 1000 })] });
    server.use(
      mock.post(`${BASE}/estimates`, async ({ request }) => {
        created.push(await request.json());
        return HttpResponse.json(estimate({ id: 'es0000000000000000000002', queue: 2 }), {
          status: 201,
        });
      }),
    );
    const { user } = renderApp(`/applications/${APP.id}?tab=project`);

    const frame = await screen.findByRole('region', { name: 'Кошторис до проєкту № 125/П' });
    const add = await within(frame).findByRole('button', {
      name: 'Додати кошторис наступної черги',
    });
    expect(add).toHaveAttribute('title', 'Кошторис черги № 2');
    await user.click(add);
    const dialog = await screen.findByRole('dialog', { name: 'Новий кошторис черги № 2' });
    expect(dialog).not.toHaveTextContent('Перераховано');
    await user.type(within(dialog).getByLabelText('Сума кошторису, грн'), '500');
    await user.click(within(dialog).getByRole('button', { name: 'Додати' }));
    await waitFor(() =>
      expect(created).toEqual([
        { queue: 2, checkDate: null, amount: 500, subcontractAmount: null },
      ]),
    );
  });
});
