import type {
  AgreementDto,
  InstallationDto,
  InvoiceDto,
  InstallationOrganizationDto,
  SubcontractDto,
  SupervisorDto,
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

const CALCULATION = 'ca0000000000000000000001';
const SECOND = 'ca0000000000000000000002';
const owner = makeUser({ id: 'owner000000000000000001', role: 'USER' });
const APP = makeApplication();
const BASE = `*/api/v1/applications/${APP.id}`;
const person = { id: owner.id, fullName: 'Олена Коваль' };

const SVP = '5d0000000000000000000001';
const MD = '5d0000000000000000000002';
const organizations: InstallationOrganizationDto[] = [
  { id: MD, name: 'Монтажна дільниця', shortName: 'МД', isActive: true },
  { id: SVP, name: 'Служба врізок та підключень', shortName: 'СВП', isActive: true },
  { id: '5d0000000000000000000003', name: 'Стара служба', shortName: 'СС', isActive: false },
];
const supervisors: SupervisorDto[] = [
  {
    id: '5e0000000000000000000001',
    organizationId: SVP,
    fullName: 'Людковський В.О.',
    isActive: true,
  },
  { id: '5e0000000000000000000002', organizationId: MD, fullName: 'Тімофєєв С.О.', isActive: true },
  { id: '5e0000000000000000000003', organizationId: SVP, fullName: 'Старий О.О.', isActive: false },
];

const saved: InstallationDto = {
  id: 'ins000000000000000000001',
  applicationId: APP.id,
  kind: 'EXTERNAL',
  invoiceId: CALCULATION,
  organization: { id: SVP, name: 'Служба врізок та підключень', shortName: 'СВП' },
  transferDate: '2026-02-19',
  supervisor: { id: supervisors[0]!.id, fullName: 'Людковський В.О.' },
  workDays: 30,
  dueDate: '2026-03-21',
  overdueDays: 4,
  cancellation: null,
  createdBy: person,
  createdAt: '2026-02-19T10:00:00.000Z',
  version: 1,
};

/** The queues (2026-12-13): calculations with their agreements, by number. */
const calculation = (id: string) =>
  ({ id, projectId: null, standard: false, estimateQueue: null, cancellation: null }) as InvoiceDto;
const agreementTo = (invoiceId: string, agreementNumber: number) =>
  ({
    id: `ag${invoiceId.slice(2)}`,
    invoiceId,
    kind: 'REGULAR',
    agreementNumber,
    agreementDate: '2026-02-1' + agreementNumber,
    cancellation: null,
  }) as AgreementDto;

function stubCard(
  rows: InstallationDto[],
  {
    connectionType = 'NON_STANDARD',
    subcontracts = [] as Partial<SubcontractDto>[],
    calculations = [CALCULATION],
  } = {},
) {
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
    mock.get(`${BASE}/invoices`, () => HttpResponse.json(calculations.map(calculation))),
    mock.get(`${BASE}/agreements`, () =>
      HttpResponse.json(calculations.map((id, index) => agreementTo(id, index + 1))),
    ),
    mock.get(`${BASE}/estimates`, () => HttpResponse.json([])),
    mock.get(`${BASE}/bills`, () => HttpResponse.json([])),
    mock.get(`${BASE}/subcontracts`, () => HttpResponse.json(subcontracts)),
    mock.get(`${BASE}/installations`, () => HttpResponse.json(rows)),
    mock.get('*/api/v1/supervisors', () => HttpResponse.json(supervisors)),
    mock.get('*/api/v1/installation-organizations', () => HttpResponse.json(organizations)),
    mock.post(`${BASE}/installations`, async ({ request }) => {
      const body = (await request.json()) as Pick<InstallationDto, 'kind'>;
      created.push(body);
      const made = { ...saved, kind: body.kind };
      rows.push(made);
      return HttpResponse.json(made, { status: 201 });
    }),
  );
  return { created };
}

describe('the installation (2026-12-02)', () => {
  const openDialog = async (user: ReturnType<typeof renderApp>['user']) => {
    await user.click(await screen.findByRole('button', { name: 'Додати модуль' }));
    const modules = within(await screen.findByRole('list', { name: 'Модулі' }));
    await user.click(modules.getByRole('button', { name: 'Монтаж' }));
    return screen.findByRole('dialog', { name: 'Новий монтаж' });
  };
  const optionsOf = (select: HTMLElement) =>
    within(select)
      .getAllByRole('option')
      .map((option) => option.textContent);

  it('is added: the kind, the organization, its person, the date and 30 days', async () => {
    const { created } = stubCard([]);
    const { user } = renderApp(`/applications/${APP.id}`);
    const dialog = await openDialog(user);

    const kind = within(dialog).getByLabelText('Вид монтажу');
    expect(optionsOf(kind)).toEqual(['Оберіть вид монтажу', 'Зовнішні мережі', 'Внутрішні мережі']);
    // Active organizations only; the people of the chosen one.
    const organization = within(dialog).getByLabelText('Монтажна організація');
    expect(optionsOf(organization)).toEqual([
      'Оберіть організацію',
      'Монтажна дільниця',
      'Служба врізок та підключень',
    ]);
    const people = within(dialog).getByLabelText('Відповідальна особа');
    expect(optionsOf(people)).toEqual(['Спершу оберіть організацію']);
    expect(within(dialog).getByLabelText('Кількість днів на виконання робіт')).toHaveValue('30');

    await user.selectOptions(kind, 'INTERNAL');
    await user.selectOptions(organization, SVP);
    // Its only active person is chosen at once.
    expect(optionsOf(people)).toEqual(['Оберіть відповідальну особу', 'Людковський В.О.']);
    expect(people).toHaveValue(supervisors[0]!.id);
    const date = within(dialog).getByLabelText('Дата передачі проєктної документації');
    await user.clear(date);
    await user.type(date, '2026-02-19');
    expect(within(dialog).getByText('21.03.2026')).toBeVisible();
    await user.click(within(dialog).getByRole('button', { name: 'Додати' }));

    expect(await screen.findByText('Монтаж (внутрішні мережі, СВП) додано')).toBeVisible();
    expect(created).toEqual([
      {
        kind: 'INTERNAL',
        organizationId: SVP,
        transferDate: '2026-02-19',
        supervisorId: supervisors[0]!.id,
        workDays: 30,
        // The internal networks take no agreement (2026-12-13).
        invoiceId: null,
      },
    ]);
  });

  it('the external networks go to a free agreement: a queue by a subcontractor is not (2026-12-13)', async () => {
    const { created } = stubCard([], {
      calculations: [CALCULATION, SECOND],
      subcontracts: [{ id: 'sub1', cancellation: null, invoiceId: CALCULATION }],
    });
    const { user } = renderApp(`/applications/${APP.id}`);
    const dialog = await openDialog(user);

    const kind = within(dialog).getByLabelText('Вид монтажу');
    expect(optionsOf(kind)).toEqual(['Оберіть вид монтажу', 'Зовнішні мережі', 'Внутрішні мережі']);
    // No agreement for the internal networks.
    expect(within(dialog).queryByLabelText('До додаткової угоди')).toBeNull();
    await user.selectOptions(kind, 'EXTERNAL');
    const agreement = within(dialog).getByLabelText('До додаткової угоди') as HTMLSelectElement;
    expect(
      Array.from(agreement.options).map((option) => [option.textContent, option.disabled]),
    ).toEqual([
      ['Оберіть додаткову угоду', true],
      ['Дод. угода № 1 від 11.02.2026 (є договір субпідряду)', true],
      ['Дод. угода № 2 від 12.02.2026', false],
    ]);
    expect(agreement).toHaveValue(SECOND);
    await user.selectOptions(within(dialog).getByLabelText('Монтажна організація'), SVP);
    await user.click(within(dialog).getByRole('button', { name: 'Додати' }));

    await waitFor(() => expect(created).toHaveLength(1));
    expect(created[0]).toMatchObject({ kind: 'EXTERNAL', invoiceId: SECOND });
  });

  it('offers no external networks while a subcontract is in force', async () => {
    stubCard([], { subcontracts: [{ id: 'sub1', cancellation: null, invoiceId: CALCULATION }] });
    const { user } = renderApp(`/applications/${APP.id}`);
    const dialog = await openDialog(user);
    const kind = within(dialog).getByLabelText('Вид монтажу');
    expect(optionsOf(kind)).toEqual(['Внутрішні мережі']);
    expect(kind).toHaveValue('INTERNAL');
  });

  it('a reconstruction is a reconstruction, with no choice', async () => {
    stubCard([], { connectionType: 'RECONSTRUCTION' });
    const { user } = renderApp(`/applications/${APP.id}`);
    const dialog = await openDialog(user);
    const kind = within(dialog).getByLabelText('Вид монтажу');
    expect(optionsOf(kind)).toEqual(['Реконструкція']);
    expect(kind).toHaveValue('RECONSTRUCTION');
  });

  it('shows the installation in its tab, overdue in red', async () => {
    stubCard([saved]);
    renderApp(`/applications/${APP.id}?tab=installation`);
    const frame = await screen.findByRole('region', {
      name: 'Монтаж (зовнішні мережі, СВП) від 19.02.2026',
    });
    expect(frame).toHaveTextContent('Зовнішні мережі');
    expect(frame).toHaveTextContent('Служба врізок та підключень');
    expect(frame).toHaveTextContent('Людковський В.О.');
    expect(frame).toHaveTextContent('21.03.2026');
    expect(within(frame).getByText('Прострочено на 4 дн.')).toBeVisible();
  });

  it('a frame for each kind: the external networks on the left, made first or not', async () => {
    const internal: InstallationDto = {
      ...saved,
      id: 'ins000000000000000000002',
      kind: 'INTERNAL',
      transferDate: '2026-02-10',
      overdueDays: 0,
    };
    const external: InstallationDto = { ...saved, overdueDays: 0 };
    // The internal networks were made first.
    stubCard([internal, external]);
    renderApp(`/applications/${APP.id}?tab=installation`);
    const left = await screen.findByRole('region', {
      name: 'Монтаж (зовнішні мережі, СВП) від 19.02.2026',
    });
    const right = screen.getByRole('region', {
      name: 'Монтаж (внутрішні мережі, СВП) від 10.02.2026',
    });
    expect(left.compareDocumentPosition(right) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(within(left).getByRole('heading', { name: 'Зовнішні мережі' })).toBeVisible();
    expect(within(right).getByRole('heading', { name: 'Внутрішні мережі' })).toBeVisible();
    // Both kinds in force: nothing left to add.
    expect(screen.queryByRole('button', { name: 'Додати монтаж' })).toBeNull();
  });

  it('adds the internal networks beside the external ones', async () => {
    stubCard([{ ...saved, overdueDays: 0 }]);
    const { user } = renderApp(`/applications/${APP.id}?tab=installation`);
    const frame = await screen.findByRole('region', {
      name: 'Монтаж (зовнішні мережі, СВП) від 19.02.2026',
    });
    await user.click(within(frame).getByRole('button', { name: 'Додати монтаж' }));
    const dialog = await screen.findByRole('dialog', { name: 'Новий монтаж' });
    const kind = within(dialog).getByLabelText('Вид монтажу');
    expect(optionsOf(kind)).toEqual(['Внутрішні мережі']);
    expect(kind).toHaveValue('INTERNAL');
  });
});
