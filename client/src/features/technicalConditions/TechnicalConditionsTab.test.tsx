import type {
  ApplicationDto,
  EngineerDto,
  TechnicalConditionsDto,
  UserDto,
} from '@tu-registry/shared';
import { screen, waitFor, within } from '@testing-library/react';
import { http as mock, HttpResponse } from 'msw';
import { describe, expect, it } from 'vitest';
import { makeApplication, makePdf, makeProcessing, makeTechnicalConditions } from '@/test/fixtures';
import { addModule, renderApp } from '@/test/renderApp';
import { apiError, makeUser, server, signedInAs } from '@/test/server';

const owner = makeUser({ id: 'owner000000000000000001', role: 'USER' });
const admin = makeUser({ id: 'admin000000000000000001', role: 'ADMIN' });
const APP = makeApplication();
const TU = `*/api/v1/applications/${APP.id}/technical-conditions`;
const TU_ID = 'tu000000000000000000001';

const engineers: EngineerDto[] = [
  { id: 'e00000000000000000000001', fullName: 'Бойко Андрій', department: 'ODESA', isActive: true },
  { id: 'e00000000000000000000002', fullName: 'Ткач Ярослав', department: 'ODESA', isActive: true },
];
const cancelled = (overrides: Partial<TechnicalConditionsDto> = {}) =>
  makeTechnicalConditions({
    id: 'tu000000000000000000000',
    tuNumber: '0031/ТУ',
    version: 2,
    cancellation: {
      reason: 'Помилка в розрахунку',
      at: '2026-03-19T10:00:00.000Z',
      by: { id: owner.id, fullName: 'Олена Коваль' },
    },
    ...overrides,
  });

function openCard(
  rows: TechnicalConditionsDto[],
  user: UserDto = owner,
  app: ApplicationDto = APP,
) {
  const current = { rows };
  server.use(
    signedInAs(user),
    mock.get(`*/api/v1/applications/${app.id}`, () => HttpResponse.json(app)),
    mock.get(`*/api/v1/applications/${app.id}/processing`, () =>
      HttpResponse.json(makeProcessing()),
    ),
    mock.get(`*/api/v1/applications/${app.id}/history`, () => HttpResponse.json([])),
    mock.get(`*/api/v1/applications/${app.id}/responses`, () => HttpResponse.json([])),
    mock.get(TU, () => HttpResponse.json(current.rows)),
    mock.get('*/api/v1/engineers', () => HttpResponse.json(engineers)),
  );
  return { ...renderApp(`/applications/${app.id}?tab=tu`), current };
}

const section = () => screen.findByRole('tabpanel', { name: 'ТУ' });
const validSet = () => screen.findByRole('region', { name: /^Технічні умови №/ });

describe('technical conditions in the application card', () => {
  it('shows the valid set first, pages to a cancelled one; no second «Додати»', async () => {
    const { user } = openCard([
      cancelled(),
      makeTechnicalConditions({ workingDays: 12, connectionType: 'STANDARD' }),
    ]);

    const valid = await validSet();
    expect(valid).toHaveAccessibleName('Технічні умови № 0032/ТУ від 20.03.2026');
    // Label and value per row, as on the mock-up; no deadline figures.
    for (const row of [
      'Тип приєднанняСтандартне',
      'Технічні умови№ 0032/ТУ від 20.03.2026',
      'Замовник за ТУТОВ «Приклад»',
      'Адреса за ТУм. Київ, вул. Прикладна, 1',
      'ТискНизький',
      'Точка приєднанняПідземний газопровід',
      'Потужність2,5 м³/год',
      'ВиконавецьБойко А.',
      'Фактична дата отримання ТУ',
    ]) {
      expect(valid).toHaveTextContent(row);
    }
    expect(valid).not.toHaveTextContent('робоч');
    expect(screen.getByRole('button', { name: 'Наступні ТУ' })).toBeDisabled();
    expect(screen.queryByRole('link', { name: 'Додати ТУ' })).toBeNull();

    // The same frame, paged back to the cancelled set (2026-11-20).
    await user.click(screen.getByRole('button', { name: 'Попередні ТУ' }));
    const old = await validSet();
    expect(old).toHaveAccessibleName('Технічні умови № 0031/ТУ від 20.03.2026');
    expect(screen.getByText('Скасовано')).toBeVisible();
    expect(old).toHaveTextContent('Помилка в розрахунку');
    expect(screen.getByRole('button', { name: 'Попередні ТУ' })).toBeDisabled();
    expect(within(old).queryByRole('link', { name: 'Редагувати' })).toBeNull();
    expect(screen.queryByRole('link', { name: 'Додати ТУ' })).toBeNull();
  });

  it('shows the comment under the rows, as the application card does', async () => {
    openCard([makeTechnicalConditions({ comment: 'Котельня на даху\nвхід з двору' })]);
    const comment = await screen.findByRole('region', { name: 'Коментар' });
    expect(comment).toHaveTextContent('Котельня на даху');
    expect(await validSet()).toContainElement(comment);
  });

  it('offers a new set in the tab once the valid one is cancelled', async () => {
    openCard([cancelled()]);
    expect(await validSet()).toBeVisible();
    expect(screen.getByText('Скасовано')).toBeVisible();
    expect(screen.queryByRole('button', { name: 'Попередні ТУ' })).toBeNull();
    expect(screen.getByRole('link', { name: 'Додати ТУ' })).toBeVisible();
  });

  it('adds technical conditions with a scan on their own page, the capacity with a comma', async () => {
    const { user, current } = openCard([cancelled()]);
    const posted: unknown[] = [];
    let uploaded: File | null = null;
    server.use(
      mock.post(TU, async ({ request }) => {
        posted.push(await request.json());
        current.rows = [cancelled(), makeTechnicalConditions()];
        return HttpResponse.json(makeTechnicalConditions(), { status: 201 });
      }),
      mock.put(`${TU}/${TU_ID}/scan`, async ({ request }) => {
        uploaded = (await request.formData()).get('scan') as File;
        return HttpResponse.json(makeTechnicalConditions());
      }),
    );

    await user.click(await screen.findByRole('link', { name: 'Додати ТУ' }));
    await user.type(await screen.findByLabelText('Номер ТУ'), '0032/ТУ');
    // Filled in from the application; the conditions may name the customer otherwise.
    expect(screen.getByLabelText('Адреса за ТУ')).toHaveValue('м. Київ, вул. Прикладна, 1');
    const customer = screen.getByLabelText('Замовник за ТУ');
    expect(customer).toHaveValue('ТОВ «Приклад»');
    await user.clear(customer);
    await user.type(customer, 'Франко Іван Якович');
    await user.clear(screen.getByLabelText('Дата ТУ'));
    await user.type(screen.getByLabelText('Дата ТУ'), '2026-03-20');
    await user.selectOptions(await screen.findByLabelText('Виконавець'), 'Бойко Андрій');
    await user.type(screen.getByLabelText('Потужність, м³/год'), '2,5');
    await user.click(screen.getByRole('radio', { name: 'Стандартне' }));
    await user.click(screen.getByRole('radio', { name: 'Низький' }));
    await user.click(screen.getByRole('radio', { name: 'Підземний' }));
    // Who does what: the application's by default (2026-12-12).
    expect(
      within(screen.getByRole('group', { name: 'Розробник проєкту' })).getByRole('radio', {
        name: 'Замовник',
      }),
    ).toBeChecked();
    await user.click(
      within(screen.getByRole('group', { name: 'Облаштування ВОГ' })).getByRole('radio', {
        name: 'Замовник',
      }),
    );
    await user.type(screen.getByLabelText('Коментар'), 'Котельня на даху');
    await user.upload(screen.getByLabelText('PDF-файл скану'), makePdf('ТУ.pdf'));
    await user.click(screen.getByRole('button', { name: 'Внести ТУ' }));

    expect(await screen.findByText('Технічні умови № 0032/ТУ додано')).toBeVisible();
    expect(posted).toEqual([
      {
        tuNumber: '0032/ТУ',
        preparedDate: '2026-03-20',
        engineer: 'e00000000000000000000001',
        gasFlow: 2.5,
        connectionType: 'STANDARD',
        gasPressure: 'LOW',
        connectionPoint: 'UNDERGROUND',
        customer: 'Франко Іван Якович',
        address: 'м. Київ, вул. Прикладна, 1',
        projectDeveloper: 'CUSTOMER',
        meterInstaller: 'CUSTOMER',
        comment: 'Котельня на даху',
      },
    ]);
    expect(uploaded!.name).toBe('ТУ.pdf');
    expect(await validSet()).toHaveAccessibleName('Технічні умови № 0032/ТУ від 20.03.2026');
  });

  it('checks the form before sending', async () => {
    const { user } = openCard([]);
    await addModule(user, 'Технічні умови');
    await screen.findByLabelText('Виконавець');
    await user.type(screen.getByLabelText('Потужність, м³/год'), '0,0001');
    await user.click(screen.getByRole('button', { name: 'Внести ТУ' }));

    for (const message of [
      'Вкажіть номер ТУ',
      'Не більше трьох знаків після коми',
      'Оберіть тип приєднання',
      'Оберіть тиск газу',
      'Оберіть точку приєднання',
    ]) {
      expect(await screen.findByText(message)).toBeVisible();
    }
    // Its placeholder option says the same, so the message is checked on the field itself.
    expect(screen.getByLabelText('Виконавець')).toHaveAccessibleDescription('Оберіть інженера');
  });

  it('takes a reconstruction without gas flow, pressure or point; shows no such rows', async () => {
    const saved = makeTechnicalConditions({
      connectionType: 'RECONSTRUCTION',
      gasFlow: null,
      gasPressure: null,
      connectionPoint: null,
    });
    const { user, current } = openCard([]);
    const posted: Record<string, unknown>[] = [];
    server.use(
      mock.post(TU, async ({ request }) => {
        posted.push((await request.json()) as Record<string, unknown>);
        current.rows = [saved];
        return HttpResponse.json(saved, { status: 201 });
      }),
    );
    await addModule(user, 'Технічні умови');
    await user.type(await screen.findByLabelText('Номер ТУ'), '0032/ТУ');
    await user.selectOptions(await screen.findByLabelText('Виконавець'), 'Бойко Андрій');
    await user.click(screen.getByRole('radio', { name: 'Реконструкція' }));
    // Said in the labels (2026-12-12), no «Не вказано»: a second click clears a choice.
    expect(screen.getByRole('group', { name: 'Тиск газу (необовʼязково)' })).toBeVisible();
    expect(screen.getByRole('group', { name: 'Точка приєднання (необовʼязково)' })).toBeVisible();
    expect(screen.getByLabelText('Потужність, м³/год (необовʼязково)')).toBeVisible();
    expect(screen.queryByRole('radio', { name: 'Не вказано' })).toBeNull();
    const low = screen.getByRole('radio', { name: 'Низький' });
    await user.click(low);
    expect(low).toBeChecked();
    await user.click(low);
    expect(low).not.toBeChecked();
    await user.click(screen.getByRole('button', { name: 'Внести ТУ' }));

    expect(await screen.findByText('Технічні умови № 0032/ТУ додано')).toBeVisible();
    expect(posted[0]).toMatchObject({
      connectionType: 'RECONSTRUCTION',
      gasFlow: null,
      gasPressure: null,
      connectionPoint: null,
    });
    const set = await validSet();
    // Nothing entered — no row (2026-12-11).
    expect(set).not.toHaveTextContent('Тиск');
    expect(set).not.toHaveTextContent('Потужність');
    expect(set).not.toHaveTextContent('Точка приєднання');
  });

  it('edits on its own page only what changed, then returns to the tab', async () => {
    const patched: unknown[] = [];
    const { user, router } = openCard([makeTechnicalConditions()]);
    server.use(
      mock.patch(`${TU}/${TU_ID}`, async ({ request }) => {
        patched.push(await request.json());
        return HttpResponse.json(makeTechnicalConditions({ gasFlow: 3.25, gasPressure: 'MEDIUM' }));
      }),
    );

    await user.click(await within(await section()).findByRole('link', { name: 'Редагувати' }));
    expect(await screen.findByRole('heading', { name: /Редагування ТУ № 0032\/ТУ/ })).toBeVisible();
    const gasFlow = await screen.findByLabelText('Потужність, м³/год');
    expect(gasFlow).toHaveValue('2,5');
    await user.clear(gasFlow);
    await user.type(gasFlow, '3,25');
    await user.click(screen.getByRole('radio', { name: 'Середній' }));
    await user.click(screen.getByRole('button', { name: 'Зберегти' }));

    expect(await screen.findByText('Технічні умови № 0032/ТУ збережено')).toBeVisible();
    expect(patched).toEqual([{ version: 1, gasFlow: 3.25, gasPressure: 'MEDIUM' }]);
    expect(router.state.location.search).toBe('?tab=tu');
  });

  it('removes the scan on the edit page only on «Зберегти»', async () => {
    const scan = {
      name: 'ТУ.pdf',
      size: 2048,
      uploadedAt: '2026-03-17T10:00:00.000Z',
      uploadedBy: { id: owner.id, fullName: 'Олена Коваль' },
    };
    let removed = 0;
    const { user } = openCard([makeTechnicalConditions({ scan })]);
    server.use(
      mock.delete(`${TU}/${TU_ID}/scan`, () => {
        removed += 1;
        return HttpResponse.json(makeTechnicalConditions());
      }),
    );

    await user.click(await within(await section()).findByRole('link', { name: 'Редагувати' }));
    await user.click(await screen.findByRole('button', { name: 'Видалити скан' }));
    expect(removed).toBe(0);
    await user.click(screen.getByRole('button', { name: 'Зберегти' }));

    expect(await screen.findByText('Скан видалено')).toBeVisible();
    expect(removed).toBe(1);
  });

  it('cancels with a reason', async () => {
    const sent: unknown[] = [];
    const { user } = openCard([makeTechnicalConditions()]);
    server.use(
      mock.post(`${TU}/${TU_ID}/cancel`, async ({ request }) => {
        sent.push(await request.json());
        return HttpResponse.json(makeTechnicalConditions());
      }),
    );

    await user.click(await within(await section()).findByRole('button', { name: 'Скасувати' }));
    const dialog = screen.getByRole('dialog', { name: 'Скасувати технічні умови № 0032/ТУ?' });
    await user.type(within(dialog).getByLabelText('Причина скасування'), 'Помилка в розрахунку');
    await user.click(within(dialog).getByRole('button', { name: 'Скасувати документ' }));

    expect(screen.queryByRole('dialog')).toBeNull();
    expect(sent).toEqual([{ reason: 'Помилка в розрахунку', version: 1 }]);
  });

  it("shows the server's refusal when an admin restores a set while another is valid", async () => {
    const { user } = openCard([cancelled(), makeTechnicalConditions()], admin);
    server.use(
      mock.post(`${TU}/tu000000000000000000000/restore`, () =>
        apiError(
          409,
          'DOCUMENT_TAKEN',
          'У заяви вже є інші чинні технічні умови: спершу скасуйте їх.',
        ),
      ),
    );

    await user.click(await screen.findByRole('button', { name: 'Попередні ТУ' }));
    await user.click(within(await section()).getByRole('button', { name: 'Відновити' }));
    expect(
      await screen.findByText('У заяви вже є інші чинні технічні умови: спершу скасуйте їх.'),
    ).toBeVisible();
  });

  it('lets an admin delete a set for good, with its payment; a user may not', async () => {
    const valid = makeTechnicalConditions({
      connectionType: 'NON_STANDARD',
      payment: {
        id: 'pay00000000000000000001',
        invoiceNumber: '125/Б',
        invoiceDate: '2026-03-23',
        amount: 2750,
        paidDate: null,
        paidAmount: null,
        actTransferMonth: null,
        invoiceScan: null,
        receiptScan: null,
        actScan: null,
        contractNumber: null,
        contractDate: null,
        contractScan: null,
        contractDocument: null,
        createdBy: { id: owner.id, fullName: 'Олена Коваль' },
        createdAt: '2026-03-23T09:00:00.000Z',
        version: 1,
      },
    });
    const sent: string[] = [];
    const { user, current } = openCard([valid], admin);
    server.use(
      mock.delete(`${TU}/${TU_ID}`, ({ request }) => {
        sent.push(new URL(request.url).searchParams.get('version') ?? '');
        current.rows = [];
        return new HttpResponse(null, { status: 204 });
      }),
    );

    await user.click(within(await validSet()).getByRole('button', { name: 'Видалити' }));
    const dialog = screen.getByRole('dialog', { name: 'Видалити технічні умови № 0032/ТУ?' });
    expect(dialog).toHaveTextContent('оплату за рахунком № 125/Б');
    await user.click(within(dialog).getByRole('button', { name: 'Видалити' }));

    expect(await screen.findByText('Технічні умови № 0032/ТУ видалено')).toBeVisible();
    // Nothing of the module is left, so its tab goes too.
    await waitFor(() => expect(screen.queryByRole('tab', { name: 'ТУ' })).toBeNull());
    expect(sent).toEqual(['1']);
  });

  it('gives a user no way to delete technical conditions', async () => {
    const { user } = openCard([cancelled(), makeTechnicalConditions()]);
    await validSet();
    expect(within(await section()).queryByRole('button', { name: 'Видалити' })).toBeNull();
    await user.click(screen.getByRole('button', { name: 'Попередні ТУ' }));
    expect(await validSet()).toHaveTextContent('Скасовано');
    expect(within(await section()).queryByRole('button', { name: 'Видалити' })).toBeNull();
  });

  it('offers nothing to change on an annulled application', async () => {
    openCard([cancelled()], owner, makeApplication({ status: 'ANNULLED' }));
    expect(await validSet()).toHaveTextContent('Скасовано');
    expect(screen.queryByRole('button', { name: 'Додати ТУ' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Додати модуль' })).toBeNull();
  });
});
