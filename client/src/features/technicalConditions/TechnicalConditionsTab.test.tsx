import type {
  ApplicationDto,
  EngineerDto,
  TechnicalConditionsDto,
  UserDto,
} from '@tu-registry/shared';
import { screen, waitFor, within } from '@testing-library/react';
import { http as mock, HttpResponse } from 'msw';
import { kyivCalendarDate } from '@tu-registry/shared';
import { describe, expect, it, vi } from 'vitest';
import {
  makeApplication,
  makeDocx,
  makeProcessing,
  makeTechnicalConditions,
} from '@/test/fixtures';
import { addModule, renderApp } from '@/test/renderApp';
import { apiError, makeUser, server, signedInAs } from '@/test/server';

// The Word rendering itself is docx-preview's; here only that the document is handed to it.
const rendered = vi.hoisted(() => [] as unknown[]);
vi.mock('docx-preview', () => ({
  renderAsync: async (data: unknown, target: HTMLElement) => {
    rendered.push(data);
    const page = document.createElement('p');
    page.textContent = 'Технічні умови на приєднання';
    target.append(page);
  },
}));

const owner = makeUser({ id: 'owner000000000000000001', role: 'USER' });
const admin = makeUser({ id: 'admin000000000000000001', role: 'ADMIN' });
// Assigned: the conditions are written to the executor (2026-12-19).
const APP = makeApplication({
  assignment: {
    engineerId: 'e00000000000000000000001',
    engineerName: 'Бойко Андрій',
    assignedAt: '2026-03-18T09:00:00.000Z',
    assignedBy: { id: 'head0000000000000000001', fullName: 'Гук Олена' },
  },
});
const TU = `*/api/v1/applications/${APP.id}/technical-conditions`;
const TU_ID = 'tu000000000000000000001';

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
const cancelled = (overrides: Partial<TechnicalConditionsDto> = {}) =>
  makeTechnicalConditions({
    id: 'tu000000000000000000000',
    tuNumber: '31',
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

/** Where the capacity is provided, the connection and metering points (2026-12-19). */
async function fillPoints(user: ReturnType<typeof renderApp>['user']) {
  await user.type(
    screen.getByLabelText('Місце забезпечення потужності'),
    'Газопровід по вул. Прикладній',
  );
  await user.type(screen.getByLabelText('Точка приєднання обʼєкта'), 'Фасад будинку');
  await user.type(screen.getByLabelText('Прогнозована точка вимірювання'), 'Лічильник на фасаді');
}
const validSet = () => screen.findByRole('region', { name: /^Технічні умови №/ });

describe('technical conditions in the application card', () => {
  it('shows the valid set first, pages to a cancelled one; no second «Додати»', async () => {
    const { user } = openCard([
      cancelled(),
      makeTechnicalConditions({ workingDays: 12, connectionType: 'STANDARD' }),
    ]);

    const valid = await validSet();
    expect(valid).toHaveAccessibleName('Технічні умови № 32 від 20.03.2026');
    // Label and value per row, as on the mock-up; no deadline figures.
    for (const row of [
      'Тип приєднанняСтандартне',
      'Технічні умови№ 32 від 20.03.2026',
      'Замовник за ТУТОВ «Приклад»',
      'ОбʼєктОпалення, гаряче водопостачання, приготування їжі',
      'Адресам. Київ, вул. Прикладна, 1',
      'ТискНизький',
      'Точка приєднанняПідземний газопровід',
      'Потужність2,5 м³/год',
      'ВиконавецьБойко А.',
    ]) {
      expect(valid).toHaveTextContent(row);
    }
    // No longer shown (2026-12-20).
    expect(valid).not.toHaveTextContent('Фактична дата отримання');
    expect(valid).not.toHaveTextContent('робоч');
    // The name stays in the form only (2026-12-16).
    expect(valid).not.toHaveTextContent('Назва');
    expect(valid).not.toHaveTextContent('Функціональне призначення');
    expect(screen.getByRole('button', { name: 'Наступні ТУ' })).toBeDisabled();
    expect(screen.queryByRole('link', { name: 'Додати ТУ' })).toBeNull();

    // The same frame, paged back to the cancelled set (2026-11-20).
    await user.click(screen.getByRole('button', { name: 'Попередні ТУ' }));
    const old = await validSet();
    expect(old).toHaveAccessibleName('Технічні умови № 31 від 20.03.2026');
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

  it('adds technical conditions with a Word document on their own page, the capacity with a comma', async () => {
    const { user, current } = openCard([cancelled()]);
    const posted: unknown[] = [];
    let word: File | null = null;
    server.use(
      mock.post(TU, async ({ request }) => {
        posted.push(await request.json());
        current.rows = [cancelled(), makeTechnicalConditions()];
        return HttpResponse.json(makeTechnicalConditions(), { status: 201 });
      }),
      mock.put(`${TU}/${TU_ID}/document`, async ({ request }) => {
        word = (await request.formData()).get('document') as File;
        return HttpResponse.json(makeTechnicalConditions());
      }),
    );

    await user.click(await screen.findByRole('link', { name: 'Додати ТУ' }));
    await user.type(await screen.findByLabelText('Номер ТУ'), '32');
    // Filled in from the application; the conditions may name the customer otherwise.
    expect(screen.getByLabelText('Адреса')).toHaveValue('м. Київ, вул. Прикладна, 1');
    // The application's category starts the functional purpose; the name is typed (2026-12-16).
    expect(screen.getByLabelText('Назва')).toHaveValue('');
    const purpose = screen.getByLabelText('Функціональне призначення');
    expect(purpose).toHaveValue('Житловий будинок');
    // The fields grow with the text instead of scrolling.
    for (const label of [
      'Замовник за ТУ',
      'Назва',
      'Функціональне призначення',
      'Місце забезпечення потужності',
      'Точка приєднання обʼєкта',
      'Прогнозована точка вимірювання',
    ]) {
      expect(screen.getByLabelText(label).className).toMatch(/autoGrow/);
    }
    await user.type(screen.getByLabelText('Назва'), 'Котельня');
    await user.clear(purpose);
    await user.type(purpose, 'Опалення, ГВП');
    // Today by default (2026-12-19).
    expect(screen.getByLabelText('Дата ТУ')).toHaveValue(kyivCalendarDate());
    const customer = screen.getByLabelText('Замовник за ТУ');
    expect(customer).toHaveValue('ТОВ «Приклад»');
    await user.clear(customer);
    await user.type(customer, 'Франко Іван Якович');
    await user.clear(screen.getByLabelText('Дата ТУ'));
    await user.type(screen.getByLabelText('Дата ТУ'), '2026-03-20');
    // Required fields carry a * (aria-required); number and date not (2026-12-19).
    for (const label of [
      'Замовник за ТУ',
      'Назва',
      'Функціональне призначення',
      'Адреса',
      'Місце забезпечення потужності',
      'Точка приєднання обʼєкта',
      'Прогнозована точка вимірювання',
      'Q, м³/год',
    ]) {
      expect(screen.getByLabelText(label)).toHaveAttribute('aria-required', 'true');
    }
    expect(screen.getByLabelText('Номер ТУ')).not.toHaveAttribute('aria-required');
    expect(screen.getByLabelText('Дата ТУ')).not.toHaveAttribute('aria-required');
    expect(screen.getByRole('radio', { name: 'Стандарт' })).toHaveAttribute(
      'aria-required',
      'true',
    );
    expect(screen.queryByText(/необовʼязково/)).toBeNull();
    // No engineer to choose: the application's executor (2026-12-19).
    expect(screen.queryByLabelText('Виконавець')).toBeNull();
    await fillPoints(user);
    await user.type(screen.getByLabelText('Q, м³/год'), '2,5');
    await user.click(screen.getByRole('radio', { name: 'Стандарт' }));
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
    // No comment or scan on the page since 2026-12-19.
    expect(screen.queryByLabelText('Коментар')).toBeNull();
    expect(screen.queryByLabelText('PDF-файл скану')).toBeNull();
    await user.upload(screen.getByLabelText('Файл DOCX'), makeDocx('ТУ 0032.docx'));
    await user.click(screen.getByRole('button', { name: 'Внести ТУ' }));

    expect(await screen.findByText('Технічні умови № 32 додано')).toBeVisible();
    expect(posted).toEqual([
      {
        tuNumber: '32',
        preparedDate: '2026-03-20',
        gasFlow: 2.5,
        connectionType: 'STANDARD',
        gasPressure: 'LOW',
        connectionPoint: 'UNDERGROUND',
        customer: 'Франко Іван Якович',
        address: 'м. Київ, вул. Прикладна, 1',
        objectName: 'Котельня',
        functionalPurpose: 'Опалення, ГВП',
        capacityLocation: 'Газопровід по вул. Прикладній',
        objectConnectionPoint: 'Фасад будинку',
        meteringPoint: 'Лічильник на фасаді',
        projectDeveloper: 'CUSTOMER',
        meterInstaller: 'CUSTOMER',
      },
    ]);
    expect(word!.name).toBe('ТУ 0032.docx');
    expect(await validSet()).toHaveAccessibleName('Технічні умови № 32 від 20.03.2026');
  });

  it('checks the form before sending', async () => {
    const { user } = openCard([]);
    await addModule(user, 'Технічні умови');
    await screen.findByLabelText('Номер ТУ');
    await user.type(screen.getByLabelText('Q, м³/год'), '0,0001');
    await user.click(screen.getByRole('button', { name: 'Внести ТУ' }));

    for (const message of [
      'Не більше трьох знаків після коми',
      'Оберіть тип приєднання',
      'Оберіть тиск газу',
      'Оберіть точку приєднання',
      'Вкажіть: назва',
      'Вкажіть: місце забезпечення потужності',
      'Вкажіть: точка приєднання обʼєкта',
      'Вкажіть: прогнозована точка вимірювання',
    ]) {
      expect(await screen.findByText(message)).toBeVisible();
    }
    // Number and date are given once agreed (2026-12-19).
    expect(screen.queryByText('Вкажіть номер ТУ')).toBeNull();
    expect(screen.queryByText('Вкажіть коректну дату')).toBeNull();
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
      mock.put(`${TU}/${TU_ID}/document`, () => HttpResponse.json(saved)),
    );
    await addModule(user, 'Технічні умови');
    await user.type(await screen.findByLabelText('Номер ТУ'), '32');
    await user.type(screen.getByLabelText('Назва'), 'Котельня');
    await fillPoints(user);
    await user.upload(screen.getByLabelText('Файл DOCX'), makeDocx());
    await user.clear(screen.getByLabelText('Дата ТУ'));
    await user.type(screen.getByLabelText('Дата ТУ'), '2026-03-20');
    await user.click(screen.getByRole('radio', { name: 'Реконструкція' }));
    // No * on them (2026-12-19), no «Не вказано»: a second click clears a choice.
    expect(screen.getByLabelText('Q, м³/год')).toHaveAttribute('aria-required', 'false');
    expect(screen.getByRole('radio', { name: 'Низький' })).toHaveAttribute(
      'aria-required',
      'false',
    );
    expect(screen.queryByRole('radio', { name: 'Не вказано' })).toBeNull();
    const low = screen.getByRole('radio', { name: 'Низький' });
    await user.click(low);
    expect(low).toBeChecked();
    await user.click(low);
    expect(low).not.toBeChecked();
    await user.click(screen.getByRole('button', { name: 'Внести ТУ' }));

    expect(await screen.findByText('Технічні умови № 32 додано')).toBeVisible();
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
    expect(await screen.findByRole('heading', { name: /Редагування ТУ № 32/ })).toBeVisible();
    const gasFlow = await screen.findByLabelText('Q, м³/год');
    expect(gasFlow).toHaveValue('2,5');
    await user.clear(gasFlow);
    await user.type(gasFlow, '3,25');
    await user.click(screen.getByRole('radio', { name: 'Середній' }));
    await user.click(screen.getByRole('button', { name: 'Зберегти' }));

    expect(await screen.findByText('Технічні умови № 32 збережено')).toBeVisible();
    expect(patched).toEqual([{ version: 1, gasFlow: 3.25, gasPressure: 'MEDIUM' }]);
    expect(router.state.location.search).toBe('?tab=tu');
  });

  it('takes conditions without number and date, the document left out (2026-12-19)', async () => {
    const saved = makeTechnicalConditions({ tuNumber: null, preparedDate: null, document: null });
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
    await user.type(await screen.findByLabelText('Назва'), 'Котельня');
    await fillPoints(user);
    await user.type(screen.getByLabelText('Q, м³/год'), '2,5');
    await user.click(screen.getByRole('radio', { name: 'Стандарт' }));
    await user.click(screen.getByRole('radio', { name: 'Низький' }));
    await user.click(screen.getByRole('radio', { name: 'Підземний' }));
    await user.click(screen.getByRole('button', { name: 'Внести ТУ' }));

    expect(await screen.findByText('Технічні умови додано')).toBeVisible();
    expect(posted[0]).toMatchObject({ tuNumber: null, preparedDate: null });
    expect(
      await screen.findByRole('region', { name: 'Технічні умови (не зареєстровані)' }),
    ).toBeVisible();
  });

  it('registers the conditions: the next number and today’s date, once all is filled (2026-12-19)', async () => {
    const asked: string[] = [];
    server.use(
      mock.get(`${TU}/next-number`, ({ request }) => {
        asked.push(new URL(request.url).search);
        return HttpResponse.json({ tuNumber: '7' });
      }),
    );
    const { user } = openCard([]);
    await addModule(user, 'Технічні умови');
    const button = await screen.findByRole('button', { name: 'Реєстрація ТУ' });
    expect(button).toBeDisabled();
    await user.type(screen.getByLabelText('Назва'), 'Котельня');
    await fillPoints(user);
    await user.type(screen.getByLabelText('Q, м³/год'), '2,5');
    await user.click(screen.getByRole('radio', { name: 'Стандарт' }));
    await user.click(screen.getByRole('radio', { name: 'Низький' }));
    expect(button).toBeDisabled();
    await user.click(screen.getByRole('radio', { name: 'Підземний' }));
    expect(button).toBeEnabled();

    await user.click(button);
    expect(await screen.findByDisplayValue('7')).toBe(screen.getByLabelText('Номер ТУ'));
    expect(screen.getByLabelText('Дата ТУ')).toHaveValue(kyivCalendarDate());
    expect(asked).toEqual([`?date=${kyivCalendarDate()}`]);
    // Number and date both there: nothing left to register (2026-12-19).
    expect(button).toBeDisabled();
    await user.clear(screen.getByLabelText('Номер ТУ'));
    expect(button).toBeEnabled();
  });

  it('asks for the executor first; offers no engineer to choose (2026-12-19)', async () => {
    const { user } = openCard([], owner, { ...APP, assignment: null });
    await addModule(user, 'Технічні умови');
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Виконавця заяви не призначено: ТУ записуються на виконавця',
    );
    expect(screen.queryByLabelText('Виконавець')).toBeNull();
  });

  it('replaces or removes the Word document on the edit page on «Зберегти» (2026-12-19)', async () => {
    let word: File | null = null;
    const { user } = openCard([makeTechnicalConditions()]);
    server.use(
      mock.put(`${TU}/${TU_ID}/document`, async ({ request }) => {
        word = (await request.formData()).get('document') as File;
        return HttpResponse.json(makeTechnicalConditions());
      }),
    );
    await user.click(within(await section()).getByRole('link', { name: 'Редагувати' }));
    // A trash icon; no «Замінити»: removed, then added (2026-12-19).
    const trash = await screen.findByRole('button', { name: 'Видалити документ' });
    expect(trash).not.toHaveTextContent('Видалити документ');
    expect(screen.queryByRole('button', { name: 'Замінити документ' })).toBeNull();
    await user.click(trash);
    // No scan zone on the page since 2026-12-19.
    expect(screen.queryByLabelText('PDF-файл скану')).toBeNull();
    await user.upload(screen.getByLabelText('Файл DOCX'), makeDocx('ТУ 0032 нова.docx'));
    await user.click(screen.getByRole('button', { name: 'Зберегти' }));

    expect(await screen.findByText('Документ ТУ збережено')).toBeVisible();
    expect(word!.name).toBe('ТУ 0032 нова.docx');
  });

  it('opens the Word document in a tab of its own: «Перегляд», no download (2026-12-21)', async () => {
    openCard([makeTechnicalConditions()]);
    const set = await validSet();
    expect(within(set).queryByRole('button', { name: /^Документ ТУ/ })).toBeNull();
    const view = within(set).getByRole('link', { name: 'Перегляд ТУ: ТУ 0032.docx' });
    expect(view).toHaveAttribute(
      'href',
      `/applications/${APP.id}/technical-conditions/${TU_ID}/document`,
    );
    expect(view).toHaveAttribute('target', '_blank');
  });

  it('shows the Word document’s pages on its own page, with 🖨 «Друк» and ⬇ (2026-12-21)', async () => {
    let asked = 0;
    server.use(
      signedInAs(owner),
      mock.get(TU, () => HttpResponse.json([makeTechnicalConditions()])),
      mock.get(`${TU}/${TU_ID}/document`, () => {
        asked += 1;
        return new HttpResponse(makeDocx('ТУ 0032.docx'));
      }),
    );
    const print = vi.spyOn(window, 'print').mockImplementation(() => {});
    const { user } = renderApp(`/applications/${APP.id}/technical-conditions/${TU_ID}/document`);
    expect(await screen.findByRole('heading', { name: /^ТУ № 32 від/ })).toHaveTextContent(
      'ТУ 0032.docx',
    );
    expect(await screen.findByText('Технічні умови на приєднання')).toBeVisible();
    expect(rendered).toHaveLength(1);
    expect(asked).toBe(1);
    // Without the app's frame: no navigation.
    expect(screen.queryByRole('navigation', { name: 'Основна навігація' })).toBeNull();
    await user.click(screen.getByRole('button', { name: 'Друк' }));
    expect(print).toHaveBeenCalledOnce();
    print.mockRestore();
    // ⬇ the Word document itself.
    const saved: string[] = [];
    const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (
      this: HTMLAnchorElement,
    ) {
      saved.push(this.download);
    });
    await user.click(screen.getByRole('button', { name: 'Завантажити ТУ 0032.docx' }));
    await waitFor(() => expect(saved).toEqual(['ТУ 0032.docx']));
    expect(asked).toBe(2);
    click.mockRestore();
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
    const dialog = screen.getByRole('dialog', { name: 'Скасувати технічні умови № 32?' });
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
        payer: null,
        contractScan: null,
        contractDocument: null,
        issue: null,
        issueOutdated: false,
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
    const dialog = screen.getByRole('dialog', { name: 'Видалити технічні умови № 32?' });
    expect(dialog).toHaveTextContent('оплату за рахунком № 125/Б');
    await user.click(within(dialog).getByRole('button', { name: 'Видалити' }));

    expect(await screen.findByText('Технічні умови № 32 видалено')).toBeVisible();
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
