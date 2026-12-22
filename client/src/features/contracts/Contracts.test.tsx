import {
  type BillDto,
  type ContractDraftDto,
  type ContractDto,
  kyivCalendarDate,
  type SaveContractInput,
} from '@tu-registry/shared';
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { http as mock, HttpResponse } from 'msw';
import { describe, expect, it, vi } from 'vitest';
import {
  makeApplication,
  makeContract,
  makeProcessing,
  makeTechnicalConditions,
} from '@/test/fixtures';
import { addModule, renderApp } from '@/test/renderApp';
import { apiError, makeUser, server, signedInAs } from '@/test/server';

// A non-standard contract's Word document: its filling is `contractDocx.test`'s; here, what is
// made of it on saving.
const made = vi.hoisted(() => ({ documents: [] as unknown[], downloads: [] as string[] }));
vi.mock(import('./contractDocx'), async (importOriginal) => ({
  ...(await importOriginal()),
  contractDocx: async (doc: unknown) => {
    made.documents.push(doc);
    return new Blob(['PK']);
  },
}));
vi.mock(import('@/shared/lib/pdf'), async (importOriginal) => ({
  ...(await importOriginal()),
  downloadFile: async (_load: unknown, name: string) => {
    made.downloads.push(name);
  },
}));

const owner = makeUser({ id: 'owner000000000000000001', role: 'USER' });
const admin = makeUser({ id: 'admin000000000000000001', role: 'ADMIN' });
const APP = makeApplication();
const CONTRACTS = `*/api/v1/applications/${APP.id}/contracts`;
const DOCX_TYPE = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';

// A reconstruction's contract: the form of 2026-11-20 (a non-standard one has its own, below).
const draft: ContractDraftDto = {
  connectionType: 'RECONSTRUCTION',
  contractNumber: '125-8',
  contractDate: '2026-03-20',
  department: 'ODESA',
  customer: 'Франко Іван Якович',
  address: 'м. Одеса, вул. Лесі Українки, 34',
  projectDeveloper: null,
  meterInstaller: null,
};

/** The card's endpoints; GET of the contracts answers with whatever `rows` holds then. */
function stubCard(rows: ContractDto[], user = owner) {
  const current = { rows };
  server.use(
    signedInAs(user),
    mock.get(`*/api/v1/applications/${APP.id}`, () => HttpResponse.json(APP)),
    mock.get(`*/api/v1/applications/${APP.id}/processing`, () =>
      HttpResponse.json(makeProcessing()),
    ),
    mock.get(`*/api/v1/applications/${APP.id}/history`, () => HttpResponse.json([])),
    mock.get(`*/api/v1/applications/${APP.id}/responses`, () => HttpResponse.json([])),
    mock.get(`*/api/v1/applications/${APP.id}/technical-conditions`, () =>
      HttpResponse.json([makeTechnicalConditions({ connectionType: 'NON_STANDARD' })]),
    ),
    mock.get(CONTRACTS, () => HttpResponse.json(current.rows)),
  );
  return current;
}

describe('the «Договір» module', () => {
  it('opens the new contract’s page from «Додати модуль», filled from the TU', async () => {
    const current = stubCard([]);
    const drafts: (string | null)[] = [];
    const saved: SaveContractInput[] = [];
    const uploads: string[] = [];
    server.use(
      mock.get(`${CONTRACTS}/draft`, ({ request }) => {
        const department = new URL(request.url).searchParams.get('department');
        drafts.push(department);
        return HttpResponse.json(
          department === 'RENI' ? { ...draft, department, contractNumber: '7-12' } : draft,
        );
      }),
      mock.post(CONTRACTS, async ({ request }) => {
        const body = (await request.json()) as SaveContractInput;
        saved.push(body);
        current.rows = [
          makeContract({ connectionType: 'RECONSTRUCTION', contractNumber: body.contractNumber }),
        ];
        return HttpResponse.json(current.rows[0], { status: 201 });
      }),
      mock.put(`${CONTRACTS}/:cid/files/:kind`, ({ params }) => {
        uploads.push(String(params.kind));
        return HttpResponse.json(current.rows[0]);
      }),
    );
    const { user, router } = renderApp(`/applications/${APP.id}`);

    await addModule(user, 'Договір');

    expect(
      await screen.findByRole('heading', { name: 'Договір на реконструкцію' }),
    ).toBeInTheDocument();
    expect(router.state.location.pathname).toBe(`/applications/${APP.id}/contracts/new`);
    expect(screen.getByLabelText('№ договору')).toHaveValue('125-8');
    expect(screen.getByLabelText('Дата договору')).toHaveValue('2026-03-20');
    expect(screen.getByLabelText('Замовник')).toHaveValue('Франко Іван Якович');
    expect(screen.getByLabelText('Адреса обʼєкта')).toHaveValue('м. Одеса, вул. Лесі Українки, 34');
    expect(screen.getByLabelText('Управління')).toHaveValue('ODESA');

    // The suggested number follows the department.
    await user.selectOptions(screen.getByLabelText('Управління'), 'RENI');
    await waitFor(() => expect(screen.getByLabelText('№ договору')).toHaveValue('7-12'));
    expect(drafts).toEqual([null, 'RENI']);

    const word = new File(['PK'], 'Договір.docx', { type: DOCX_TYPE });
    await user.upload(screen.getByLabelText('Файл DOCX'), word);
    await user.type(screen.getByLabelText('Представник замовника'), 'Франко Тарас');
    await user.click(screen.getByRole('button', { name: 'Додати договір' }));

    expect(await screen.findByText('Договір № 7-12 додано')).toBeInTheDocument();
    expect(saved).toEqual([
      expect.objectContaining({
        contractNumber: '7-12',
        department: 'RENI',
        representative: 'Франко Тарас',
        signedDate: null,
      }),
    ]);
    expect(uploads).toEqual(['document']);
    await waitFor(() => expect(router.state.location.search).toBe('?tab=contract'));
    expect(await screen.findByRole('region', { name: 'Договір № 7-12' })).toBeInTheDocument();
  });

  it('refuses a file of the wrong type in the document zone', async () => {
    stubCard([]);
    server.use(mock.get(`${CONTRACTS}/draft`, () => HttpResponse.json(draft)));
    renderApp(`/applications/${APP.id}/contracts/new`);

    const input = await screen.findByLabelText('Файл DOCX');
    fireEvent.change(input, {
      target: { files: [new File(['%PDF'], 'скан.pdf', { type: 'application/pdf' })] },
    });

    expect(screen.getByRole('alert')).toHaveTextContent('Оберіть файл Word (.docx)');
  });

  it('says why there is no contract without valid technical conditions', async () => {
    stubCard([]);
    server.use(
      mock.get(`${CONTRACTS}/draft`, () =>
        apiError(409, 'NO_TECHNICAL_CONDITIONS', 'Спершу внесіть ТУ.'),
      ),
    );
    renderApp(`/applications/${APP.id}/contracts/new`);

    expect(await screen.findByRole('heading', { name: 'Договір недоступний' })).toBeInTheDocument();
    expect(screen.getByText('Спершу внесіть ТУ.')).toBeInTheDocument();
  });

  it('shows the contracts in the tab and annuls one with a reason', async () => {
    const current = stubCard([
      makeContract({ signedDate: '2026-03-25', representative: 'Франко Тарас' }),
    ]);
    const cancelled: unknown[] = [];
    server.use(
      mock.post(`${CONTRACTS}/:cid/cancel`, async ({ request }) => {
        cancelled.push(await request.json());
        current.rows = [
          makeContract({
            version: 2,
            cancellation: {
              reason: 'Помилка в даних',
              at: '2026-03-26T09:00:00.000Z',
              by: { id: owner.id, fullName: owner.fullName },
            },
          }),
        ];
        return HttpResponse.json(current.rows[0]);
      }),
    );
    const { user } = renderApp(`/applications/${APP.id}?tab=contract`);

    const frame = await screen.findByRole('region', { name: 'Договір № 125-8' });
    // The valid TU's connection in the card's header (mock-up of 2026-11-20).
    expect(screen.getByText('Нестандартне приєднання')).toBeVisible();
    expect(frame).toHaveTextContent('№ 125-8 від 20.03.2026');
    expect(frame).toHaveTextContent('25.03.2026');
    expect(frame).toHaveTextContent('Франко Тарас');
    expect(within(frame).getByRole('link', { name: 'Редагувати' })).toHaveAttribute(
      'href',
      `/applications/${APP.id}/contracts/ct000000000000000000001/edit`,
    );
    expect(within(frame).queryByRole('button', { name: 'Видалити' })).toBeNull();
    expect(screen.getByRole('link', { name: 'Додати договір' })).toHaveAttribute(
      'href',
      `/applications/${APP.id}/contracts/new`,
    );

    await user.click(within(frame).getByRole('button', { name: 'Анулювати' }));
    const dialog = screen.getByRole('dialog', { name: 'Анулювати договір № 125-8?' });
    await user.type(within(dialog).getByLabelText('Причина скасування'), 'Помилка в даних');
    await user.click(within(dialog).getByRole('button', { name: 'Анулювати договір' }));

    expect(await screen.findByText('Договір № 125-8 анульовано')).toBeInTheDocument();
    expect(cancelled).toEqual([{ reason: 'Помилка в даних', version: 1 }]);
    const annulled = await screen.findByRole('region', { name: 'Договір № 125-8' });
    await waitFor(() => expect(screen.getByText('Анульовано')).toBeVisible());
    expect(within(annulled).queryByRole('link', { name: 'Редагувати' })).toBeNull();
  });

  it('pages through the contracts in one frame, an annulled one in red', async () => {
    const annulled = makeContract({
      id: 'ct000000000000000000001',
      cancellation: {
        reason: 'Помилка в даних',
        at: '2026-03-26T09:00:00.000Z',
        by: { id: owner.id, fullName: owner.fullName },
      },
    });
    const earlier = makeContract({ id: 'ct000000000000000000002', contractNumber: '126-8' });
    const latest = makeContract({
      id: 'ct000000000000000000003',
      contractNumber: '127-8',
      contractDate: '2026-03-27',
      representative: 'Франко Тарас',
    });
    stubCard([annulled, earlier, latest]);
    const { user } = renderApp(`/applications/${APP.id}?tab=contract`);

    // The latest valid one first; the last of the list, so › is off.
    const shown = await screen.findByRole('region', { name: 'Договір № 127-8' });
    expect(shown).toHaveTextContent('Франко Тарас');
    expect(screen.getByRole('button', { name: 'Наступний договір' })).toBeDisabled();

    await user.click(screen.getByRole('button', { name: 'Попередній договір' }));
    expect(screen.getByRole('region', { name: 'Договір № 126-8' })).toBeVisible();
    expect(screen.queryByText('Анульовано')).toBeNull();

    await user.click(screen.getByRole('button', { name: 'Попередній договір' }));
    const first = screen.getByRole('region', { name: 'Договір № 125-8' });
    expect(screen.getByText('Анульовано')).toBeVisible();
    expect(first).toHaveTextContent('Помилка в даних');
    expect(screen.getByRole('button', { name: 'Попередній договір' })).toBeDisabled();
    expect(within(first).queryByRole('link', { name: 'Редагувати' })).toBeNull();
    expect(screen.queryAllByRole('region', { name: /^Договір №/ })).toHaveLength(1);
  });

  it('shows no paging for a single contract', async () => {
    stubCard([makeContract()]);
    renderApp(`/applications/${APP.id}?tab=contract`);

    expect(await screen.findByRole('region', { name: 'Договір № 125-8' })).toBeVisible();
    expect(screen.queryByRole('button', { name: 'Попередній договір' })).toBeNull();
  });

  it('lets an administrator delete a contract for good', async () => {
    const current = stubCard([makeContract()], admin);
    server.use(
      mock.delete(`${CONTRACTS}/:cid`, () => {
        current.rows = [];
        return new HttpResponse(null, { status: 204 });
      }),
    );
    const { user } = renderApp(`/applications/${APP.id}?tab=contract`);

    const frame = await screen.findByRole('region', { name: 'Договір № 125-8' });
    await user.click(within(frame).getByRole('button', { name: 'Видалити' }));
    await user.click(
      within(screen.getByRole('dialog', { name: 'Видалити договір № 125-8?' })).getByRole(
        'button',
        { name: 'Видалити' },
      ),
    );

    expect(await screen.findByText('Договір № 125-8 видалено')).toBeInTheDocument();
  });

  it('takes no agreement for a standard connection; its term follows the paid bill (2026-12-01)', async () => {
    const today = kyivCalendarDate();
    const contract = makeContract({ connectionType: 'STANDARD', contractNumber: '127' });
    stubCard([contract]);
    const billOf = (paidAmount: number): BillDto => ({
      id: 'bbbbbbbbbbbbbbbbbbbbbbbb',
      applicationId: APP.id,
      invoiceId: 'inv000000000000000000001',
      standard: true,
      agreementNumber: null,
      payer: null,
      contractId: contract.id,
      contractNumber: contract.contractNumber,
      contractDate: contract.contractDate,
      lines: [
        {
          key: 'STANDARD',
          name: 'Стандартне приєднання',
          amount: 24000,
          billNumber: '31',
          billDate: today,
          scan: null,
          payments: [
            { id: 'aaaaaaaaaaaaaaaaaaaaaa01', amount: paidAmount, date: today, receipt: null },
          ],
          paid: paidAmount,
          issue: null,
          issueOutdated: false,
        },
      ],
      totals: { net: 20000, vat: 4000, total: 24000 },
      cancellation: null,
      createdBy: { id: owner.id, fullName: 'Олена Коваль' },
      createdAt: '2026-03-25T10:00:00.000Z',
      version: 1,
    });
    let bills = [billOf(23999.99)];
    server.use(mock.get(`*/api/v1/applications/${APP.id}/bills`, () => HttpResponse.json(bills)));
    renderApp(`/applications/${APP.id}?tab=contract`);

    expect(await screen.findByText(/^№ 127 від/)).toBeVisible();
    // No agreements, no payment block: the cost is the calculation's, paid by its bill.
    expect(screen.queryByRole('button', { name: 'Додати додаткову угоду' })).toBeNull();
    expect(screen.queryByText('Додаткова угода')).toBeNull();
    expect(screen.queryByRole('region', { name: 'Оплата приєднання' })).toBeNull();
    expect(screen.queryByText('Вартість приєднання з ПДВ')).toBeNull();
    // Not paid in full: no term yet.
    expect(screen.queryByText('Строк виконання робіт')).toBeNull();
    cleanup();

    bills = [billOf(24000)];
    renderApp(`/applications/${APP.id}?tab=contract`);
    // Paid in full: 90 calendar days from the next day.
    const term = await screen.findByText('Строк виконання робіт');
    expect(term.parentElement).toHaveTextContent('залишилось 90 дн.');
  });

  it('edits a contract on its page: the fields, then the chosen scan', async () => {
    const current = stubCard([makeContract({ connectionType: 'RECONSTRUCTION' })]);
    const patches: unknown[] = [];
    const uploads: string[] = [];
    server.use(
      mock.patch(`${CONTRACTS}/:cid`, async ({ request }) => {
        patches.push(await request.json());
        current.rows = [
          makeContract({ connectionType: 'RECONSTRUCTION', signedDate: '2026-03-25', version: 2 }),
        ];
        return HttpResponse.json(current.rows[0]);
      }),
      mock.put(`${CONTRACTS}/:cid/files/:kind`, ({ params }) => {
        uploads.push(String(params.kind));
        return HttpResponse.json(current.rows[0]);
      }),
    );
    const { user, router } = renderApp(
      `/applications/${APP.id}/contracts/ct000000000000000000001/edit`,
    );

    expect(
      await screen.findByRole('heading', { name: 'Договір на реконструкцію № 125-8' }),
    ).toBeInTheDocument();
    const save = screen.getByRole('button', { name: 'Зберегти' });
    expect(save).toBeDisabled();
    await user.type(screen.getByLabelText('Дата укладання договору'), '2026-03-25');
    await user.upload(
      screen.getByLabelText('PDF-файл скану'),
      new File(['%PDF'], 'Підписаний.pdf', { type: 'application/pdf' }),
    );
    await user.click(save);

    expect(await screen.findByText('Договір № 125-8 збережено')).toBeInTheDocument();
    expect(patches).toEqual([expect.objectContaining({ signedDate: '2026-03-25', version: 1 })]);
    expect(uploads).toEqual(['scan']);
    expect(router.state.location.search).toBe('?tab=contract');
  });

  describe('a non-standard connection’s contract (Figma 2026-12-16)', () => {
    const nonStandard: ContractDraftDto = {
      ...draft,
      connectionType: 'NON_STANDARD',
      projectDeveloper: 'CUSTOMER',
      meterInstaller: 'GRM_OPERATOR',
    };

    it('asks for its own fields and saves its Word document from the template', async () => {
      made.documents.length = 0;
      made.downloads.length = 0;
      const current = stubCard([]);
      const saved: SaveContractInput[] = [];
      const uploads: { kind: string; name: string }[] = [];
      server.use(
        mock.get(`${CONTRACTS}/draft`, () => HttpResponse.json(nonStandard)),
        mock.post(CONTRACTS, async ({ request }) => {
          const body = (await request.json()) as SaveContractInput;
          saved.push(body);
          current.rows = [makeContract({ ...(body as Partial<ContractDto>), signedDate: null })];
          return HttpResponse.json(current.rows[0], { status: 201 });
        }),
        mock.put(`${CONTRACTS}/:cid/files/:kind`, async ({ params, request }) => {
          const file = (await request.formData()).get(String(params.kind)) as File;
          uploads.push({ kind: String(params.kind), name: file.name });
          return HttpResponse.json(current.rows[0]);
        }),
      );
      const { user, router } = renderApp(`/applications/${APP.id}/contracts/new`);

      expect(
        await screen.findByRole('heading', { name: 'Договір на нестандартне приєднання' }),
      ).toBeInTheDocument();
      // The mock-up's fields; the document is made, not chosen; no representative.
      expect(screen.getByLabelText('Адреса')).toHaveValue('м. Одеса, вул. Лесі Українки, 34');
      expect(screen.queryByLabelText('Файл DOCX')).toBeNull();
      expect(screen.queryByLabelText('Представник замовника')).toBeNull();
      expect(screen.getByLabelText('PDF-файл скану')).toBeInTheDocument();
      // Who does what: the TU's.
      const developer = screen.getByRole('group', { name: 'Розробник проєкту' });
      expect(within(developer).getByRole('radio', { name: 'Замовник' })).toBeChecked();
      const meter = screen.getByRole('group', { name: 'Облаштування ВОГ' });
      expect(within(meter).getByRole('radio', { name: 'Оператор ГРМ' })).toBeChecked();

      await user.click(screen.getByRole('button', { name: 'Додати договір' }));
      expect(await screen.findByText('Вкажіть, в особі кого діє замовник')).toBeInTheDocument();
      expect(screen.getByText('Вкажіть підставу для підписання')).toBeInTheDocument();
      expect(screen.getByText('Вкажіть місце забезпечення потужності')).toBeInTheDocument();
      expect(screen.getByText('Вкажіть точку приєднання обʼєкта')).toBeInTheDocument();
      expect(screen.getByText('Вкажіть прогнозовану точку вимірювання')).toBeInTheDocument();
      expect(saved).toEqual([]);

      await user.type(screen.getByLabelText('в особі'), 'Франка Івана Яковича');
      await user.type(screen.getByLabelText('підстава для підписання'), 'права власності');
      await user.type(
        screen.getByLabelText('Місце забезпечення потужності'),
        'діючому газопроводі низького тиску',
      );
      await user.type(screen.getByLabelText('Точка приєднання обʼєкта'), 'газопроводі-вводі');
      await user.type(
        screen.getByLabelText('Прогнозована точка вимірювання'),
        'встановити на межі балансової належності',
      );
      await user.click(within(meter).getByRole('radio', { name: 'Замовник' }));
      await user.click(screen.getByRole('button', { name: 'Додати договір' }));

      expect(await screen.findByText('Договір № 125-8 додано')).toBeInTheDocument();
      expect(saved).toEqual([
        expect.objectContaining({
          customerPerson: 'Франка Івана Яковича',
          customerBasis: 'права власності',
          capacityLocation: 'діючому газопроводі низького тиску',
          connectionLocation: 'газопроводі-вводі',
          meteringLocation: 'встановити на межі балансової належності',
          projectDeveloper: 'CUSTOMER',
          meterInstaller: 'CUSTOMER',
        }),
      ]);
      // The document of the contract as saved, with its TU, goes up and down.
      await waitFor(() =>
        expect(uploads).toEqual([{ kind: 'document', name: 'Договір № 125-8.docx' }]),
      );
      expect(made.documents).toEqual([
        expect.objectContaining({
          contract: expect.objectContaining({ customerPerson: 'Франка Івана Яковича' }),
          tu: expect.objectContaining({ tuNumber: '32' }),
        }),
      ]);
      expect(made.downloads).toEqual(['Договір № 125-8.docx']);
      await waitFor(() => expect(router.state.location.search).toBe('?tab=contract'));
    });

    it('shows the server’s refusal of its fields next to them', async () => {
      stubCard([]);
      server.use(
        mock.get(`${CONTRACTS}/draft`, () =>
          HttpResponse.json({ ...nonStandard, projectDeveloper: null }),
        ),
        mock.post(CONTRACTS, () =>
          HttpResponse.json(
            {
              error: {
                code: 'VALIDATION_ERROR',
                message: 'Не більше 1000 символів',
                details: {
                  formErrors: [],
                  fieldErrors: { capacityLocation: ['Не більше 1000 символів'] },
                },
              },
            },
            { status: 400 },
          ),
        ),
      );
      const { user } = renderApp(`/applications/${APP.id}/contracts/new`);

      await screen.findByRole('heading', { name: 'Договір на нестандартне приєднання' });
      await user.click(screen.getByRole('button', { name: 'Додати договір' }));
      expect(await screen.findByText('Оберіть розробника проєкту')).toBeInTheDocument();

      await user.type(screen.getByLabelText('в особі'), 'Франка Івана Яковича');
      await user.type(screen.getByLabelText('підстава для підписання'), 'права власності');
      await user.type(screen.getByLabelText('Місце забезпечення потужності'), 'газопроводі');
      await user.type(screen.getByLabelText('Точка приєднання обʼєкта'), 'вводі');
      await user.type(screen.getByLabelText('Прогнозована точка вимірювання'), 'на межі');
      const developer = screen.getByRole('group', { name: 'Розробник проєкту' });
      await user.click(within(developer).getByRole('radio', { name: 'Оператор ГРМ' }));
      await user.click(screen.getByRole('button', { name: 'Додати договір' }));

      expect(await screen.findByText('Не більше 1000 символів')).toBeInTheDocument();
    });

    it('remakes the document when a saved one is edited', async () => {
      made.documents.length = 0;
      const filled = makeContract({
        customerPerson: 'Франка Івана Яковича',
        customerBasis: 'права власності',
        capacityLocation: 'газопроводі',
        connectionLocation: 'вводі',
        meteringLocation: 'на межі',
        projectDeveloper: 'CUSTOMER',
        meterInstaller: 'GRM_OPERATOR',
        document: {
          name: 'Договір № 125-8.docx',
          size: 2,
          uploadedAt: '2026-03-21T09:00:00.000Z',
          uploadedBy: { id: owner.id, fullName: owner.fullName },
        },
      });
      const current = stubCard([filled]);
      const uploads: string[] = [];
      server.use(
        mock.patch(`${CONTRACTS}/:cid`, async ({ request }) => {
          const body = (await request.json()) as Partial<ContractDto>;
          current.rows = [{ ...filled, ...body, version: 2 }];
          return HttpResponse.json(current.rows[0]);
        }),
        mock.put(`${CONTRACTS}/:cid/files/:kind`, ({ params }) => {
          uploads.push(String(params.kind));
          return HttpResponse.json(current.rows[0]);
        }),
      );
      const { user } = renderApp(`/applications/${APP.id}/contracts/${filled.id}/edit`);

      const basis = await screen.findByLabelText('підстава для підписання');
      expect(screen.queryByText('Документ договору (DOCX)')).toBeNull();
      await user.clear(basis);
      await user.type(basis, 'довіреності № 5');
      await user.click(screen.getByRole('button', { name: 'Зберегти' }));

      expect(await screen.findByText('Договір № 125-8 збережено')).toBeInTheDocument();
      expect(uploads).toEqual(['document']);
      expect(made.documents).toEqual([
        expect.objectContaining({
          contract: expect.objectContaining({ customerBasis: 'довіреності № 5' }),
        }),
      ]);
    });
  });
});
