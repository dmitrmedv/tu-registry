import type { ApplicationDto, EngineerDto, ResponseDto, UserDto } from '@tu-registry/shared';
import { screen, waitFor, within } from '@testing-library/react';
import type { UserEvent } from '@testing-library/user-event';
import { http as mock, HttpResponse } from 'msw';
import { describe, expect, it } from 'vitest';
import { makeApplication, makeDocx, makeProcessing, makeResponse } from '@/test/fixtures';
import { addModule, renderApp } from '@/test/renderApp';
import { apiError, makeUser, server, signedInAs } from '@/test/server';

const owner = makeUser({ id: 'owner000000000000000001', role: 'VTV_HEAD' });
const registrar = makeUser({ id: 'user0000000000000000001', role: 'USER' });
const admin = makeUser({ id: 'admin000000000000000001', role: 'ADMIN' });
// Written to the application's executor (2026-12-26): no engineer to choose.
const APP = makeApplication({
  assignment: {
    engineerId: 'e00000000000000000000001',
    engineerName: 'Бойко Андрій',
    assignedAt: '2026-03-12T10:00:00.000Z',
    assignedBy: { id: 'head0000000000000000001', fullName: 'Гук Олена' },
  },
});
const RESPONSES = `*/api/v1/applications/${APP.id}/responses`;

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
  {
    id: 'e00000000000000000000003',
    fullName: 'Колишній Інженер',
    department: 'ODESA',
    isActive: false,
    user: null,
  },
];

/** The card with `responses`; GET answers with whatever `rows` holds at the time. */
function openCard(rows: ResponseDto[], user: UserDto = owner, app: ApplicationDto = APP) {
  const current = { rows };
  server.use(
    signedInAs(user),
    mock.get(`*/api/v1/applications/${app.id}`, () => HttpResponse.json(app)),
    mock.get(`*/api/v1/applications/${app.id}/processing`, () =>
      HttpResponse.json(makeProcessing()),
    ),
    mock.get(`*/api/v1/applications/${app.id}/history`, () => HttpResponse.json([])),
    mock.get(RESPONSES, () => HttpResponse.json(current.rows)),
    mock.get(`*/api/v1/applications/${app.id}/technical-conditions`, () => HttpResponse.json([])),
    mock.get(`*/api/v1/applications/${app.id}/contracts`, () => HttpResponse.json([])),
    mock.get(`*/api/v1/applications/${app.id}/projects`, () => HttpResponse.json([])),
    mock.get(`*/api/v1/applications/${app.id}/invoices`, () => HttpResponse.json([])),
    mock.get(`*/api/v1/applications/${app.id}/bills`, () => HttpResponse.json([])),
    mock.get(`*/api/v1/applications/${app.id}/subcontracts`, () => HttpResponse.json([])),
    mock.get('*/api/v1/engineers', () => HttpResponse.json(engineers)),
  );
  return { ...renderApp(`/applications/${app.id}?tab=response`), current };
}

/** Entered before 2026-12-27: a date only. */
const OLD_CLARIFICATION = {
  method: null,
  incomingNumber: null,
  date: '2026-03-20',
  note: null,
  enteredAt: null,
};

const section = () => screen.findByRole('tabpanel', { name: 'Відповідь' });
/** The response shown (2026-12-11): its left part, named after it, and its status. */
const onlyFrame = () => screen.findByRole('region', { name: /^Відповідь №/ });
const statusPart = () => screen.findByRole('region', { name: /^Статус відповіді/ });
/** The choices of the «Додати модуль» dialog: name and whether it can be added. */
async function moduleChoices(user: ReturnType<typeof renderApp>['user']) {
  await user.click(await screen.findByRole('button', { name: 'Додати модуль' }));
  const dialog = screen.getByRole('dialog', { name: 'Додати модуль' });
  return within(within(dialog).getByRole('list', { name: 'Модулі' }))
    .getAllByRole('button')
    .map((choice) => [choice.textContent, (choice as HTMLButtonElement).disabled]);
}

/** Over the number shown by itself (2026-12-26). */
async function typeNumber(user: UserEvent, dialog: HTMLElement, number: string) {
  const field = within(dialog).getByLabelText('№ Відповіді');
  await waitFor(() => expect(field).toHaveValue('1'));
  await user.clear(field);
  await user.type(field, number);
}

/** Required (2026-12-26). */
async function fillRemarks(user: UserEvent, dialog: HTMLElement) {
  await user.type(within(dialog).getByLabelText('Перелік зауважень'), 'Надати план БТІ');
}

describe('responses in the application card', () => {
  it('shows the next number and leaves it to the server unless typed over (2026-12-26)', async () => {
    const { user, current } = openCard([]);
    const posted: unknown[] = [];
    server.use(
      mock.get(`${RESPONSES}/next-number`, () => HttpResponse.json({ outgoingNumber: '7' })),
      mock.post(RESPONSES, async ({ request }) => {
        posted.push(await request.json());
        // Someone took № 7 meanwhile.
        current.rows = [makeResponse({ outgoingNumber: '8' })];
        return HttpResponse.json(current.rows[0], { status: 201 });
      }),
    );
    await addModule(user, 'Відповідь');
    const dialog = screen.getByRole('dialog', { name: 'Нова відповідь' });
    await waitFor(() => expect(within(dialog).getByLabelText('№ Відповіді')).toHaveValue('7'));
    await fillRemarks(user, dialog);
    await user.click(within(dialog).getByRole('button', { name: 'Додати' }));
    expect(await screen.findByText('Відповідь № 8 додано')).toBeVisible();
    expect(posted[0]).not.toHaveProperty('outgoingNumber');
  });

  it('asks for the remarks before sending (2026-12-26)', async () => {
    const { user } = openCard([]);
    await addModule(user, 'Відповідь');
    const dialog = screen.getByRole('dialog', { name: 'Нова відповідь' });
    await typeNumber(user, dialog, '1');
    await user.click(within(dialog).getByRole('button', { name: 'Додати' }));
    expect(await within(dialog).findByText('Вкажіть перелік зауважень')).toBeVisible();
  });

  it('shows one response at a time, the latest first, paging with ‹ › in the header', async () => {
    const { user } = openCard([
      makeResponse({ workingDays: 4, clarification: OLD_CLARIFICATION }),
      makeResponse({
        id: 'resp0000000000000000003',
        outgoingNumber: 'помилкова',
        cancellation: {
          reason: 'Внесено помилково',
          at: '2026-03-17T10:00:00.000Z',
          by: { id: owner.id, fullName: 'Олена Коваль' },
        },
      }),
      makeResponse({
        id: 'resp0000000000000000002',
        outgoingNumber: '130',
        responseDate: '2026-03-25',
        workingDays: 9,
      }),
    ]);

    const latest = await onlyFrame();
    expect(latest).toHaveAccessibleName('Відповідь № 130 від 25.03.2026');
    const region = await section();
    expect(
      within(region).getByRole('heading', { level: 3, name: /^Відповідь №/ }),
    ).toHaveTextContent('Відповідь № 130 від 25.03.2026');
    expect(screen.getByText('3 з 3')).toBeVisible();
    expect(screen.getByRole('button', { name: 'Наступна відповідь' })).toBeDisabled();
    // Label and value per row, as on the mock-up; no deadline figures.
    for (const row of [
      'Відповідь№ 130',
      'Дата реєстрації25.03.2026',
      'ВиконавецьБойко А.',
      'Перелік зауваженьУточнити площу',
      'Фактична дата отримання16.03.2026, 11:00',
    ]) {
      expect(latest).toHaveTextContent(row);
    }
    expect(latest).not.toHaveTextContent('робоч');
    expect(within(latest).getByText('Бойко А.')).toHaveAttribute('title', 'Бойко Андрій');
    expect(within(latest).getByRole('button', { name: 'Редагувати' })).toBeVisible();
    // Nothing entered of its status yet: one action in its place, no buttons in rows.
    const status = await statusPart();
    expect(within(status).getByRole('button', { name: 'Додати статус відповіді' })).toBeVisible();
    expect(within(status).queryByRole('button', { name: 'Змінити статус' })).toBeNull();

    // A cancelled one only says why, and offers no status to add.
    await user.click(screen.getByRole('button', { name: 'Попередня відповідь' }));
    const wrong = await screen.findByRole('region', {
      name: 'Відповідь № помилкова від 16.03.2026',
    });
    expect(screen.getByText('2 з 3')).toBeVisible();
    expect(screen.getByText('Скасовано')).toBeVisible();
    expect(wrong).toHaveTextContent('Скасував: Олена К.');
    expect(wrong).toHaveTextContent('Причина: Внесено помилково');
    expect(within(wrong).queryByRole('button', { name: 'Редагувати' })).toBeNull();
    expect(within(await statusPart()).queryByRole('button')).toBeNull();
    expect(await statusPart()).toHaveTextContent('Дані про передачу не внесено.');

    // The first: its status shown, changed from the part's bottom.
    await user.click(screen.getByRole('button', { name: 'Попередня відповідь' }));
    expect(await onlyFrame()).toHaveAccessibleName('Відповідь № 125 від 16.03.2026');
    expect(screen.getByRole('button', { name: 'Попередня відповідь' })).toBeDisabled();
    const firstStatus = await statusPart();
    expect(firstStatus).toHaveTextContent('Дата уточнення20.03.2026');
    expect(firstStatus).not.toHaveTextContent('Отримано особисто');
    // Its delivery is still to be marked; the clarification is corrected in its row (2026-12-27).
    expect(
      within(firstStatus).getByRole('button', { name: 'Додати статус відповіді' }),
    ).toBeVisible();
    expect(within(firstStatus).getByRole('button', { name: 'Змінити уточнення' })).toBeVisible();
    expect(within(firstStatus).getByRole('button', { name: 'Скасувати уточнення' })).toBeVisible();
  });

  it('has no tab until there is a response, and offers it in «Додати модуль»', async () => {
    const { user } = openCard([]);
    const tabs = await screen.findByRole('tablist', { name: 'Модулі заяви' });
    expect(
      within(tabs)
        .getAllByRole('tab')
        .map((tab) => tab.textContent),
    ).toEqual(['Заява']);
    expect(screen.getByRole('tab', { name: 'Заява' })).toHaveAttribute('aria-selected', 'true');
    expect(await moduleChoices(user)).toEqual([
      ['Відповідь', false],
      ['Технічні умови', false],
      ['Договір', false],
      ['Проєкт', false],
      ['Розрахунок', false],
      ['Рахунок', false],
      ['Договір субпідряду', false],
      ['Монтаж', false],
      ['Врізка', false],
    ]);
  });

  it('stops a ВТВ engineer past the term of the response (2026-12-19)', async () => {
    const engineerUser = makeUser({ id: 'eng00000000000000000001', role: 'ENGINEER' });
    const { user } = openCard([], engineerUser);
    await addModule(user, 'Відповідь');
    const dialog = screen.getByRole('dialog', { name: 'Нова відповідь' });
    await user.clear(within(dialog).getByLabelText('Дата відповіді'));
    // Due 19.03.
    await user.type(within(dialog).getByLabelText('Дата відповіді'), '2026-03-20');

    expect(within(dialog).getByRole('alert')).toHaveTextContent(
      'Строк надання відповіді минув 19.03.2026. Зберегти може лише начальник ВТВ із зазначенням причини.',
    );
    expect(within(dialog).getByRole('button', { name: 'Додати' })).toBeDisabled();
    expect(within(dialog).queryByLabelText('Причина прострочення')).toBeNull();
    expect(within(dialog).queryByText('Строк — до 19.03.2026')).toBeNull();
    // In time again: the button comes back.
    await user.clear(within(dialog).getByLabelText('Дата відповіді'));
    await user.type(within(dialog).getByLabelText('Дата відповіді'), '2026-03-19');
    // The last day is told ahead, under the date (2026-12-26).
    expect(within(dialog).getByText('Строк — до 19.03.2026')).toBeVisible();
    expect(within(dialog).queryByRole('alert')).toBeNull();
    expect(within(dialog).getByRole('button', { name: 'Додати' })).toBeEnabled();
  });

  it('asks the others for the reason past the term and sends it', async () => {
    const { user, current } = openCard([]);
    const posted: Record<string, unknown>[] = [];
    server.use(
      mock.post(RESPONSES, async ({ request }) => {
        const body = (await request.json()) as Record<string, unknown>;
        posted.push(body);
        if (!body.overdueReason) {
          const message = 'Строк надання відповіді минув 19.03.2026: вкажіть причину прострочення';
          return HttpResponse.json(
            {
              error: {
                code: 'VALIDATION_ERROR',
                message,
                details: { formErrors: [], fieldErrors: { overdueReason: [message] } },
              },
            },
            { status: 400 },
          );
        }
        current.rows = [makeResponse({ overdueReason: 'Замовник не надав план' })];
        return HttpResponse.json(current.rows[0], { status: 201 });
      }),
    );
    await addModule(user, 'Відповідь');
    const dialog = screen.getByRole('dialog', { name: 'Нова відповідь' });
    await typeNumber(user, dialog, '125');
    await fillRemarks(user, dialog);
    await user.clear(within(dialog).getByLabelText('Дата відповіді'));
    await user.type(within(dialog).getByLabelText('Дата відповіді'), '2026-03-20');
    expect(within(dialog).getByRole('status')).toHaveTextContent(
      'Строк надання відповіді минув 19.03.2026. Вкажіть причину прострочення.',
    );

    await user.click(within(dialog).getByRole('button', { name: 'Додати' }));
    expect(
      await within(dialog).findByText(
        'Строк надання відповіді минув 19.03.2026: вкажіть причину прострочення',
      ),
    ).toBeVisible();
    await user.type(
      within(dialog).getByLabelText('Причина прострочення'),
      'Замовник не надав план',
    );
    await user.click(within(dialog).getByRole('button', { name: 'Додати' }));
    await waitFor(() => expect(posted).toHaveLength(2));
    expect(posted[1]).toMatchObject({ overdueReason: 'Замовник не надав план' });
  });

  it('adds a response with its Word document, with no engineer to choose', async () => {
    const { user, current } = openCard([]);
    const posted: unknown[] = [];
    let uploaded: File | null = null;
    server.use(
      mock.post(RESPONSES, async ({ request }) => {
        posted.push(await request.json());
        current.rows = [makeResponse()];
        return HttpResponse.json(makeResponse(), { status: 201 });
      }),
      mock.put(`${RESPONSES}/resp0000000000000000001/document`, async ({ request }) => {
        uploaded = (await request.formData()).get('document') as File;
        return HttpResponse.json(makeResponse({ scan: null }));
      }),
    );

    await addModule(user, 'Відповідь');
    const dialog = screen.getByRole('dialog', { name: 'Нова відповідь' });
    expect(within(dialog).queryByLabelText('Інженер')).toBeNull();

    await typeNumber(user, dialog, '125');
    await fillRemarks(user, dialog);
    await user.clear(within(dialog).getByLabelText('Дата відповіді'));
    await user.type(within(dialog).getByLabelText('Дата відповіді'), '2026-03-16');
    await user.upload(within(dialog).getByLabelText('Файл DOCX'), makeDocx('Відповідь.docx'));
    await user.click(within(dialog).getByRole('button', { name: 'Додати' }));

    expect(await screen.findByText('Відповідь № 125 додано')).toBeVisible();
    expect(posted).toEqual([
      {
        outgoingNumber: '125',
        responseDate: '2026-03-16',
        description: 'Надати план БТІ',
      },
    ]);
    expect(uploaded!.name).toBe('Відповідь.docx');
    // The new module's tab opens, and the module cannot be added again.
    expect(await onlyFrame()).toHaveAccessibleName('Відповідь № 125 від 16.03.2026');
    expect(screen.getByRole('tab', { name: 'Відповідь' })).toHaveAttribute('aria-selected', 'true');
    expect(await moduleChoices(user)).toEqual([
      ['Відповідьуже додано', true],
      ['Технічні умови', false],
      ['Договір', false],
      ['Проєкт', false],
      ['Розрахунок', false],
      ['Рахунок', false],
      ['Договір субпідряду', false],
      ['Монтаж', false],
      ['Врізка', false],
    ]);
  });

  it('lets a registrar mark the status, but not add a response (2026-12-26)', async () => {
    openCard([makeResponse()], registrar);
    await section();
    expect(await screen.findByRole('button', { name: 'Додати статус відповіді' })).toBeVisible();
    expect(screen.queryByRole('button', { name: 'Додати відповідь' })).toBeNull();
  });

  it('does not offer a registrar the response among the modules', async () => {
    const { user } = openCard([], registrar);
    const names = (await moduleChoices(user)).map(([name]) => name);
    expect(names).toContain('Технічні умови');
    expect(names).not.toContain('Відповідь');
  });

  it('waits for the application’s executor (2026-12-26)', async () => {
    const { user } = openCard([], owner, makeApplication());
    await addModule(user, 'Відповідь');
    const dialog = screen.getByRole('dialog', { name: 'Нова відповідь' });
    expect(within(dialog).getByText(/^Виконавця заяви не призначено/)).toBeVisible();
    expect(within(dialog).getByRole('button', { name: 'Додати' })).toBeDisabled();
  });

  const cancelled = makeResponse({
    version: 2,
    cancellation: {
      reason: 'x',
      at: '2026-03-17T10:00:00.000Z',
      by: { id: owner.id, fullName: 'О' },
    },
  });

  it('offers no second response while there is a valid one (2026-12-26)', async () => {
    openCard([makeResponse()], admin);
    expect(
      await within(await onlyFrame()).findByRole('button', { name: 'Редагувати' }),
    ).toBeVisible();
    expect(screen.queryByRole('button', { name: 'Додати відповідь' })).toBeNull();
  });

  it('adds another response with ＋ once the first is cancelled', async () => {
    const posted: unknown[] = [];
    const { user, current: rows } = openCard([cancelled], admin);
    server.use(
      mock.post(RESPONSES, async ({ request }) => {
        posted.push(await request.json());
        const second = makeResponse({
          id: 'resp0000000000000000002',
          outgoingNumber: '140',
          responseDate: '2026-03-30',
        });
        rows.rows = [cancelled, second];
        return HttpResponse.json(second, { status: 201 });
      }),
    );

    await user.click(await screen.findByRole('button', { name: 'Додати відповідь' }));
    const dialog = screen.getByRole('dialog', { name: 'Нова відповідь' });
    await typeNumber(user, dialog, '140');
    await fillRemarks(user, dialog);
    await user.clear(within(dialog).getByLabelText('Дата відповіді'));
    await user.type(within(dialog).getByLabelText('Дата відповіді'), '2026-03-30');
    await user.click(within(dialog).getByRole('button', { name: 'Додати' }));

    expect(await screen.findByText('Відповідь № 140 додано')).toBeVisible();
    expect(posted).toHaveLength(1);
    // The new one is shown, the second of two.
    await waitFor(async () =>
      expect(await onlyFrame()).toHaveAccessibleName('Відповідь № 140 від 30.03.2026'),
    );
    expect(screen.getByText('2 з 2')).toBeVisible();
  });

  it('keeps a saved response when only its document fails, and sends just the file again', async () => {
    // Saved as filled in: nothing but the file is left to send.
    const saved = makeResponse({
      description: 'Надати план БТІ',
    });
    const { user } = openCard([]);
    let posts = 0;
    let uploads = 0;
    server.use(
      mock.post(RESPONSES, () => {
        posts += 1;
        return HttpResponse.json(saved, { status: 201 });
      }),
      mock.put(`${RESPONSES}/resp0000000000000000001/document`, () => {
        uploads += 1;
        return uploads === 1
          ? apiError(400, 'NOT_DOCX', 'Файл не є документом Word (.docx)')
          : HttpResponse.json(makeResponse());
      }),
    );

    await addModule(user, 'Відповідь');
    const dialog = screen.getByRole('dialog', { name: 'Нова відповідь' });
    await typeNumber(user, dialog, '125');
    await fillRemarks(user, dialog);
    await user.clear(within(dialog).getByLabelText('Дата відповіді'));
    await user.type(within(dialog).getByLabelText('Дата відповіді'), '2026-03-16');
    await user.upload(within(dialog).getByLabelText('Файл DOCX'), makeDocx());
    await user.click(within(dialog).getByRole('button', { name: 'Додати' }));

    // The response stands, the document does not: two notifications; the dialog stays for the file.
    expect(await screen.findByText('Відповідь № 125 збережено')).toBeVisible();
    expect(
      await screen.findByText('Документ не завантажено: Файл не є документом Word (.docx)'),
    ).toBeVisible();
    await user.click(within(dialog).getByRole('button', { name: 'Зберегти' }));
    expect(await screen.findByText('Відповідь № 125 додано')).toBeVisible();
    expect([posts, uploads]).toEqual([1, 2]);
  });

  it('edits only what changed; the engineer stays, with no choice', async () => {
    const patched: unknown[] = [];
    const { user } = openCard([
      makeResponse({ engineer: { id: 'e00000000000000000000003', fullName: 'Колишній Інженер' } }),
    ]);
    server.use(
      mock.patch(`${RESPONSES}/resp0000000000000000001`, async ({ request }) => {
        patched.push(await request.json());
        return HttpResponse.json(makeResponse({ outgoingNumber: '126' }));
      }),
    );

    await user.click(await within(await section()).findByRole('button', { name: 'Редагувати' }));
    const dialog = screen.getByRole('dialog', { name: 'Відповідь № 125' });
    expect(within(dialog).queryByLabelText('Інженер')).toBeNull();
    await user.clear(within(dialog).getByLabelText('№ Відповіді'));
    await user.type(within(dialog).getByLabelText('№ Відповіді'), '126');
    await user.click(within(dialog).getByRole('button', { name: 'Зберегти' }));

    expect(await screen.findByText('Відповідь № 126 збережено')).toBeVisible();
    expect(patched).toEqual([{ version: 1, outgoingNumber: '126' }]);
  });

  it('removes a wrong document and changes the remarks on «Зберегти»', async () => {
    const document = {
      name: 'помилковий.docx',
      size: 2048,
      uploadedAt: '2026-03-17T10:00:00.000Z',
      uploadedBy: { id: owner.id, fullName: 'Олена Коваль' },
    };
    const sent: unknown[] = [];
    const { user } = openCard([makeResponse({ document, description: 'Уточнити площу' })]);
    server.use(
      mock.patch(`${RESPONSES}/resp0000000000000000001`, async ({ request }) => {
        sent.push(await request.json());
        return HttpResponse.json(makeResponse({ document, version: 2 }));
      }),
      mock.delete(`${RESPONSES}/resp0000000000000000001/document`, () => {
        sent.push('document removed');
        return HttpResponse.json(makeResponse());
      }),
    );

    const card = await section();
    expect(await within(card).findByText('Уточнити площу')).toBeVisible();
    expect(within(card).getByRole('button', { name: 'Завантажити документ' })).toBeVisible();
    await user.click(within(card).getByRole('button', { name: 'Редагувати' }));
    const dialog = screen.getByRole('dialog', { name: 'Відповідь № 125' });
    const zone = within(dialog).getByRole('region', { name: 'Документ відповіді додано' });
    // As the TU's document: removed, then added; no replacing.
    expect(within(zone).queryByRole('button', { name: 'Замінити документ' })).toBeNull();
    await user.click(within(zone).getByRole('button', { name: 'Видалити документ' }));
    expect(within(zone).getByText('Документ буде видалено після збереження.')).toBeVisible();
    expect(sent).toEqual([]);
    const remarks = within(dialog).getByLabelText('Перелік зауважень');
    await user.clear(remarks);
    await user.type(remarks, 'Надати план');
    await user.click(within(dialog).getByRole('button', { name: 'Зберегти' }));

    expect(await screen.findByText('Відповідь № 125 збережено')).toBeVisible();
    expect(sent).toEqual([
      {
        version: 1,
        description: 'Надати план',
      },
      'document removed',
    ]);
  });

  it('cancels with a reason', async () => {
    const sent: unknown[] = [];
    const { user } = openCard([makeResponse()]);
    server.use(
      mock.post(`${RESPONSES}/resp0000000000000000001/cancel`, async ({ request }) => {
        sent.push(await request.json());
        return HttpResponse.json(makeResponse());
      }),
    );

    await user.click(await within(await section()).findByRole('button', { name: 'Скасувати' }));
    const dialog = screen.getByRole('dialog', { name: 'Скасувати відповідь № 125?' });
    await user.click(within(dialog).getByRole('button', { name: 'Скасувати документ' }));
    expect(within(dialog).getByText('Вкажіть причину скасування')).toBeVisible();
    await user.type(within(dialog).getByLabelText('Причина скасування'), 'Внесено помилково');
    await user.click(within(dialog).getByRole('button', { name: 'Скасувати документ' }));

    expect(screen.queryByRole('dialog')).toBeNull();
    expect(sent).toEqual([{ reason: 'Внесено помилково', version: 1 }]);
  });

  it('does not let a user restore a cancelled response', async () => {
    openCard([cancelled]);
    await onlyFrame();
    expect(screen.getByText('Скасовано')).toBeVisible();
    expect(screen.queryByRole('button', { name: 'Відновити' })).toBeNull();
    // Another response can be added in its place.
    expect(screen.getByRole('button', { name: 'Додати відповідь' })).toBeVisible();
  });

  it('lets an admin restore a cancelled response', async () => {
    const restored: unknown[] = [];
    const { user } = openCard([cancelled], admin);
    server.use(
      mock.post(`${RESPONSES}/resp0000000000000000001/restore`, async ({ request }) => {
        restored.push(await request.json());
        return HttpResponse.json(makeResponse({ version: 3 }));
      }),
    );
    await user.click(await within(await onlyFrame()).findByRole('button', { name: 'Відновити' }));
    expect(await screen.findByText('Відповідь № 125 відновлено')).toBeVisible();
    expect(restored).toEqual([{ version: 2 }]);
  });

  it('lets an admin delete a response for good, after confirming', async () => {
    const deleted: string[] = [];
    const { user, current: rows } = openCard([makeResponse()], admin);
    server.use(
      mock.delete(`${RESPONSES}/resp0000000000000000001`, ({ request }) => {
        deleted.push(new URL(request.url).search);
        rows.rows = [];
        return new HttpResponse(null, { status: 204 });
      }),
    );

    await user.click(await within(await onlyFrame()).findByRole('button', { name: 'Видалити' }));
    const dialog = screen.getByRole('dialog', { name: 'Видалити відповідь № 125?' });
    expect(dialog).toHaveTextContent('назавжди');
    await user.click(within(dialog).getByRole('button', { name: 'Видалити' }));

    expect(await screen.findByText('Відповідь № 125 видалено')).toBeVisible();
    expect(deleted).toEqual(['?version=1']);
    expect(screen.queryByRole('dialog')).toBeNull();
    // It was the only one: the module's tab is gone, the card opens «Заява».
    await waitFor(() => expect(screen.queryByRole('tab', { name: 'Відповідь' })).toBeNull());
    expect(screen.getByRole('tab', { name: 'Заява' })).toHaveAttribute('aria-selected', 'true');
  });

  it('offers deleting to admins only', async () => {
    openCard([makeResponse()]);
    expect(
      await within(await onlyFrame()).findByRole('button', { name: 'Редагувати' }),
    ).toBeVisible();
    expect(screen.queryByRole('button', { name: 'Видалити' })).toBeNull();
  });

  it('offers no changes on an annulled application, but still shows its responses', async () => {
    openCard([makeResponse()], owner, makeApplication({ status: 'ANNULLED' }));

    expect(await onlyFrame()).toBeVisible();
    const region = await section();
    expect(screen.queryByRole('button', { name: 'Додати відповідь' })).toBeNull();
    expect(within(region).queryByRole('button', { name: 'Редагувати' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Додати модуль' })).toBeNull();
    expect(within(region).queryByRole('button', { name: 'Додати статус відповіді' })).toBeNull();
  });

  it('shows how the customer got it: by email, then in person (2026-12-11)', async () => {
    openCard([
      makeResponse({
        emailSentAt: '2026-03-17',
        emailSentTo: 'office@example.ua',
        handedOverAt: '2026-03-19',
      }),
    ]);

    const status = await statusPart();
    expect(status).toHaveTextContent('Дата відправки17.03.2026office@example.ua');
    expect(status).toHaveTextContent('Отримано особисто19.03.2026');
    expect(status).not.toHaveTextContent('Уточнення');
    expect(within(status).queryByRole('button', { name: 'Додати статус відповіді' })).toBeNull();
    expect(within(status).getByRole('button', { name: 'Змінити статус' })).toBeVisible();
  });

  it('marks the response sent by email to one of the addresses, then clears it', async () => {
    const patched: unknown[] = [];
    const app = makeApplication({ extraEmails: ['second@example.ua'] });
    const { user } = openCard([makeResponse()], owner, app);
    server.use(
      mock.patch(`${RESPONSES}/resp0000000000000000001`, async ({ request }) => {
        patched.push(await request.json());
        return HttpResponse.json(
          makeResponse({ emailSentAt: '2026-03-17', emailSentTo: 'second@example.ua', version: 2 }),
        );
      }),
    );

    await user.click(
      within(await statusPart()).getByRole('button', { name: 'Додати статус відповіді' }),
    );
    const dialog = screen.getByRole('dialog', { name: 'Статус відповіді № 125' });
    expect(within(dialog).getByLabelText('Адреса')).toHaveDisplayValue('office@example.ua');
    await user.selectOptions(within(dialog).getByLabelText('Адреса'), 'second@example.ua');
    await user.type(within(dialog).getByLabelText('Дата відправки'), '2026-03-17');
    await user.click(within(dialog).getByRole('button', { name: 'Зберегти' }));

    expect(await screen.findByText('Статус відповіді № 125 збережено')).toBeVisible();
    expect(patched).toEqual([
      { version: 1, emailSentAt: '2026-03-17', emailSentTo: 'second@example.ua' },
    ]);
  });

  it('without an email offers only the date it was received in person', async () => {
    const patched: unknown[] = [];
    const app = makeApplication({ email: null, extraEmails: [] });
    const { user } = openCard([makeResponse()], owner, app);
    server.use(
      mock.patch(`${RESPONSES}/resp0000000000000000001`, async ({ request }) => {
        patched.push(await request.json());
        return HttpResponse.json(makeResponse({ handedOverAt: '2026-03-18', version: 2 }));
      }),
    );

    await user.click(
      within(await statusPart()).getByRole('button', { name: 'Додати статус відповіді' }),
    );
    const dialog = screen.getByRole('dialog', { name: 'Статус відповіді № 125' });
    expect(within(dialog).queryByLabelText('Дата відправки')).toBeNull();
    expect(dialog).toHaveTextContent('У заяві немає email');
    await user.type(within(dialog).getByLabelText('Отримано особисто'), '2026-03-18');
    await user.click(within(dialog).getByRole('button', { name: 'Зберегти' }));

    await waitFor(() => expect(patched).toEqual([{ version: 1, handedOverAt: '2026-03-18' }]));
  });

  it("shows the server's message under the field", async () => {
    const { user } = openCard([makeResponse()]);
    server.use(
      mock.patch(`${RESPONSES}/resp0000000000000000001`, () =>
        HttpResponse.json(
          {
            error: {
              code: 'VALIDATION_ERROR',
              message: 'Помилка',
              details: {
                fieldErrors: { handedOverAt: ['Відповідь не можна отримати раніше її дати'] },
              },
            },
          },
          { status: 400 },
        ),
      ),
    );

    await user.click(
      within(await statusPart()).getByRole('button', { name: 'Додати статус відповіді' }),
    );
    const dialog = screen.getByRole('dialog', { name: 'Статус відповіді № 125' });
    await user.type(within(dialog).getByLabelText('Отримано особисто'), '2026-03-10');
    await user.click(within(dialog).getByRole('button', { name: 'Зберегти' }));

    expect(
      await within(dialog).findByText('Відповідь не можна отримати раніше її дати'),
    ).toBeVisible();
  });

  /** Opens the window with PATCH and the term answered; what was sent is collected. */
  async function openClarification(response: ResponseDto, saved: ResponseDto, button: string) {
    const patched: unknown[] = [];
    const { user } = openCard([response]);
    server.use(
      mock.get(`${RESPONSES}/${response.id}/clarification-due`, () =>
        HttpResponse.json({ dueDate: '2099-01-15' }),
      ),
      mock.patch(`${RESPONSES}/${response.id}`, async ({ request }) => {
        patched.push(await request.json());
        return HttpResponse.json(saved);
      }),
    );
    await user.click(within(await statusPart()).getByRole('button', { name: button }));
    const dialog = screen.queryByRole('dialog', { name: 'Уточнення до відповіді № 125' })!;
    return { user, patched, dialog };
  }

  it('enters a clarifying letter: its number and date, with the new term (2026-12-27)', async () => {
    const { user, patched, dialog } = await openClarification(
      makeResponse(),
      makeResponse({ version: 2 }),
      'Внести уточнення',
    );
    // The remarks to check against; the number is asked for.
    expect(within(dialog).getByRole('region', { name: 'Перелік зауважень' })).toHaveTextContent(
      'Уточнити площу',
    );
    const date = within(dialog).getByLabelText('Дата надходження');
    await user.clear(date);
    await user.type(date, '2026-03-20');
    expect(await within(dialog).findByText('Строк ТУ — до 15.01.2099')).toBeVisible();
    await user.click(within(dialog).getByRole('button', { name: 'Зберегти' }));
    expect(await within(dialog).findByText('Вкажіть вхідний номер листа')).toBeVisible();
    expect(patched).toEqual([]);

    await user.type(within(dialog).getByLabelText('Вхідний №'), '123/05');
    await user.click(within(dialog).getByRole('button', { name: 'Зберегти' }));
    expect(await screen.findByText('Уточнення до відповіді № 125 збережено')).toBeVisible();
    expect(patched).toEqual([
      {
        version: 1,
        clarification: { method: 'LETTER', incomingNumber: '123/05', date: '2026-03-20' },
      },
    ]);
  });

  it('leaves the delivery to the registrar: an engineer enters the clarification only (2026-12-27)', async () => {
    const engineer = makeUser({ id: 'eng00000000000000000001', role: 'ENGINEER' });
    const { user, current } = openCard([makeResponse()], engineer);
    const status = await statusPart();
    expect(within(status).queryByRole('button', { name: 'Додати статус відповіді' })).toBeNull();
    expect(within(status).getByRole('button', { name: 'Внести уточнення' })).toBeVisible();

    // Marked by the registrar: seen, not changed.
    current.rows = [
      makeResponse({ handedOverAt: '2026-03-18', clarification: OLD_CLARIFICATION, version: 2 }),
    ];
    server.use(
      mock.patch(`${RESPONSES}/resp0000000000000000001`, () => HttpResponse.json(current.rows[0])),
    );
    await user.click(within(status).getByRole('button', { name: 'Внести уточнення' }));
    const dialog = screen.getByRole('dialog', { name: 'Уточнення до відповіді № 125' });
    await user.type(within(dialog).getByLabelText('Вхідний №'), '5');
    await user.click(within(dialog).getByRole('button', { name: 'Зберегти' }));
    await waitFor(async () =>
      expect(await statusPart()).toHaveTextContent('Отримано особисто18.03.2026'),
    );
    const marked = await statusPart();
    expect(within(marked).queryByRole('button', { name: 'Змінити статус' })).toBeNull();
    expect(within(marked).queryByRole('button', { name: 'Очистити статус' })).toBeNull();
    expect(within(marked).getByRole('button', { name: 'Змінити уточнення' })).toBeVisible();
  });

  it('enters an oral clarification: no number, what was said is required', async () => {
    const { user, patched, dialog } = await openClarification(
      makeResponse(),
      makeResponse({ version: 2 }),
      'Внести уточнення',
    );
    await user.click(within(dialog).getByRole('radio', { name: 'Усно' }));
    expect(within(dialog).queryByLabelText('Вхідний №')).toBeNull();
    const date = within(dialog).getByLabelText('Дата розмови');
    await user.clear(date);
    await user.type(date, '2026-03-20');
    await user.click(within(dialog).getByRole('button', { name: 'Зберегти' }));
    expect(await within(dialog).findByText('Вкажіть, що уточнив замовник')).toBeVisible();

    await user.type(within(dialog).getByLabelText('Зміст уточнення'), 'Огляд 29.03');
    await user.click(within(dialog).getByRole('button', { name: 'Зберегти' }));
    await waitFor(() =>
      expect(patched).toEqual([
        {
          version: 1,
          clarification: { method: 'ORAL', date: '2026-03-20', note: 'Огляд 29.03' },
        },
      ]),
    );
  });

  const LETTER = {
    method: 'LETTER',
    incomingNumber: '123/05',
    date: '2026-03-20',
    note: 'Додано план БТІ',
    enteredAt: '2026-03-23T09:00:00.000Z',
  } as const;

  it('shows the clarification row by row, its actions at the bottom; cancels it with a reason', async () => {
    const engineer = makeUser({ id: 'eng00000000000000000001', role: 'ENGINEER' });
    const { user, current } = openCard([makeResponse({ clarification: LETTER })], engineer);
    const sent: unknown[] = [];
    server.use(
      mock.post(`${RESPONSES}/:id/clarification/cancel`, async ({ request }) => {
        sent.push(await request.json());
        current.rows = [
          makeResponse({
            version: 2,
            cancelledClarifications: [
              {
                ...LETTER,
                cancellation: {
                  reason: 'Лист до іншої заяви',
                  at: '2026-03-24T09:00:00.000Z',
                  by: { id: engineer.id, fullName: 'Бойко Андрій Іванович' },
                },
              },
            ],
          }),
        ];
        return HttpResponse.json(current.rows[0]);
      }),
    );
    const status = await statusPart();
    expect(status).toHaveTextContent('Уточнення' + 'Лист № 123/05');
    expect(status).toHaveTextContent('Дата уточнення' + '20.03.2026');
    expect(status).toHaveTextContent('Зміст уточнення' + 'Додано план БТІ');
    expect(status).toHaveTextContent('Уточнення внесено' + '23.03.2026');
    expect(within(status).queryByRole('button', { name: 'Внести уточнення' })).toBeNull();
    // Deleting is for an admin.
    expect(within(status).queryByRole('button', { name: 'Видалити уточнення' })).toBeNull();

    await user.click(within(status).getByRole('button', { name: 'Скасувати уточнення' }));
    const dialog = screen.getByRole('dialog', { name: 'Скасувати уточнення до відповіді № 125?' });
    await user.type(within(dialog).getByLabelText('Причина скасування'), 'Лист до іншої заяви');
    await user.click(within(dialog).getByRole('button', { name: 'Скасувати уточнення' }));

    const cancelled = await screen.findByRole('list', { name: 'Скасовані уточнення' });
    expect(cancelled).toHaveTextContent('Лист № 123/05, 20.03.2026');
    expect(cancelled).toHaveTextContent('Бойко А.І.: Лист до іншої заяви');
    expect(sent).toEqual([{ version: 1, reason: 'Лист до іншої заяви' }]);
    // Another may be entered.
    expect(
      within(await statusPart()).getByRole('button', { name: 'Внести уточнення' }),
    ).toBeVisible();
  });

  it('lets an admin delete the clarification, after confirming', async () => {
    const patched: unknown[] = [];
    const { user } = openCard([makeResponse({ clarification: LETTER })], admin);
    server.use(
      mock.patch(`${RESPONSES}/resp0000000000000000001`, async ({ request }) => {
        patched.push(await request.json());
        return HttpResponse.json(makeResponse({ version: 2 }));
      }),
    );
    await user.click(
      within(await statusPart()).getByRole('button', { name: 'Видалити уточнення' }),
    );
    const confirm = screen.getByRole('dialog', { name: 'Видалити уточнення до відповіді № 125?' });
    await user.click(within(confirm).getByRole('button', { name: 'Видалити' }));
    await waitFor(() => expect(patched).toEqual([{ version: 1, clarification: null }]));
  });

  it('clears the status, after confirming; the clarification stays', async () => {
    const patched: unknown[] = [];
    const { user } = openCard([
      makeResponse({ handedOverAt: '2026-03-18', clarification: OLD_CLARIFICATION }),
    ]);
    server.use(
      mock.patch(`${RESPONSES}/resp0000000000000000001`, async ({ request }) => {
        patched.push(await request.json());
        return HttpResponse.json(makeResponse({ version: 2 }));
      }),
    );

    await user.click(within(await statusPart()).getByRole('button', { name: 'Очистити статус' }));
    const dialog = screen.getByRole('dialog', { name: 'Очистити статус відповіді № 125?' });
    await user.click(within(dialog).getByRole('button', { name: 'Очистити' }));

    expect(await screen.findByText('Статус відповіді № 125 очищено')).toBeVisible();
    expect(patched).toEqual([{ version: 1, handedOverAt: null }]);
  });
});
