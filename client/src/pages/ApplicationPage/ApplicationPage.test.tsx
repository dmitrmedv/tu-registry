import type { ApplicationDto, ContractDto } from '@tu-registry/shared';
import { screen, within } from '@testing-library/react';
import { http as mock, HttpResponse } from 'msw';
import { describe, expect, it, vi } from 'vitest';
import {
  makeApplication,
  makeChange,
  makeContract,
  makeProcessing,
  makeResponse,
  makeTechnicalConditions,
} from '@/test/fixtures';
import { renderApp } from '@/test/renderApp';
import { apiError, makeUser, server, signedInAs } from '@/test/server';

const owner = makeUser({
  id: 'owner000000000000000001',
  fullName: 'Олена Коваль',
  role: 'USER',
  canManageRegistration: false,
});
const stranger = makeUser({
  id: 'other000000000000000001',
  role: 'USER',
  canManageRegistration: false,
  department: 'RENI',
});
const colleague = makeUser({
  id: 'colleague000000000000001',
  role: 'USER',
  canManageRegistration: false,
});
const admin = makeUser({ id: 'admin000000000000000001', role: 'ADMIN' });

/** How many times the change history was fetched (it loads only when its dialog opens). */
let historyRequests = 0;

function openCard(
  user = owner,
  app: ApplicationDto = makeApplication(),
  {
    search = '',
    withDocuments = false,
    contracts = [] as ContractDto[],
  }: { search?: string; withDocuments?: boolean; contracts?: ContractDto[] } = {},
) {
  historyRequests = 0;
  server.use(
    signedInAs(user),
    mock.get(`*/api/v1/applications/${app.id}`, () => HttpResponse.json(app)),
    mock.get(`*/api/v1/applications/${app.id}/responses`, () =>
      HttpResponse.json(withDocuments ? [makeResponse()] : []),
    ),
    mock.get(`*/api/v1/applications/${app.id}/technical-conditions`, () =>
      HttpResponse.json(withDocuments ? [makeTechnicalConditions()] : []),
    ),
    mock.get(`*/api/v1/applications/${app.id}/contracts`, () => HttpResponse.json(contracts)),
    mock.get(`*/api/v1/applications/${app.id}/projects`, () => HttpResponse.json([])),
    mock.get(`*/api/v1/applications/${app.id}/invoices`, () => HttpResponse.json([])),
    mock.get(`*/api/v1/applications/${app.id}/bills`, () => HttpResponse.json([])),
    mock.get(`*/api/v1/applications/${app.id}/subcontracts`, () => HttpResponse.json([])),
    mock.get('*/api/v1/engineers', () => HttpResponse.json([])),
    mock.get(`*/api/v1/applications/${app.id}/processing`, () =>
      HttpResponse.json(makeProcessing()),
    ),
    mock.get(`*/api/v1/applications/${app.id}/history`, () => {
      historyRequests += 1;
      return HttpResponse.json([
        makeChange({
          id: 'c2',
          action: 'UPDATED',
          changedAt: '2026-03-13T10:00:00.000Z',
          changes: [
            { field: 'phone', oldValue: '+380671234567', newValue: '+380501112233' },
            { field: 'customerRepresentative', oldValue: 'Петренко Іван', newValue: null },
          ],
        }),
        makeChange(),
      ]);
    }),
  );
  return renderApp(`/applications/${app.id}${search}`);
}

describe('ApplicationPage', () => {
  it('shows the inventory number in the title only when given (mock-up of 2026-12-10)', async () => {
    openCard(owner, makeApplication({ inventoryNumber: '75032' }));
    const heading = await screen.findByRole('heading', { name: 'Заява 14т/26-8' });
    expect(heading.closest('header')).toHaveTextContent('інв. №75032');
  });

  it('lets the head of the ВТВ assign with a button per engineer, by name (2026-12-19)', async () => {
    const head = makeUser({ id: 'head0000000000000000001', role: 'VTV_HEAD', department: 'RENI' });
    const app = makeApplication();
    const sent: unknown[] = [];
    const { user } = openCard(head, app);
    server.use(
      mock.get('*/api/v1/engineers', () =>
        HttpResponse.json([
          {
            id: 'e2',
            fullName: 'Окс Дмитро Миколайович',
            department: 'ODESA',
            isActive: true,
            user: null,
          },
          {
            id: 'e1',
            fullName: 'Гук Олена Василівна',
            department: 'ODESA',
            isActive: true,
            user: null,
          },
          { id: 'e3', fullName: 'Архипов Ілля', department: 'ODESA', isActive: false, user: null },
        ]),
      ),
      mock.put(`*/api/v1/applications/${app.id}/assignment`, async ({ request }) => {
        const body = (await request.json()) as { engineerId: string | null };
        sent.push(body);
        return HttpResponse.json({
          ...app,
          version: app.version + 1,
          assignment: body.engineerId
            ? {
                engineerId: body.engineerId,
                engineerName: 'Гук Олена Василівна',
                assignedAt: '2026-12-19T10:00:00.000Z',
                assignedBy: { id: head.id, fullName: head.fullName },
              }
            : null,
        });
      }),
    );

    const group = await screen.findByRole('group', { name: 'Виконавець' });
    // Active ones only, by name, short.
    expect(
      within(group)
        .getAllByRole('button')
        .map((b) => b.textContent),
    ).toEqual(['Гук О.В.', 'Окс Д.М.']);
    await user.click(within(group).getByRole('button', { name: 'Гук О.В.' }));
    expect(await screen.findByText('Виконавця призначено: Гук О.В.')).toBeVisible();
    expect(sent).toEqual([{ engineerId: 'e1', version: app.version }]);
  });

  it('takes the assignment off by a click on the chosen engineer', async () => {
    const head = makeUser({ id: 'head0000000000000000001', role: 'VTV_HEAD', department: 'RENI' });
    const app = makeApplication({
      assignment: {
        engineerId: 'e1',
        engineerName: 'Гук Олена Василівна',
        assignedAt: '2026-12-19T10:00:00.000Z',
        assignedBy: { id: head.id, fullName: head.fullName },
      },
    });
    const sent: unknown[] = [];
    const { user } = openCard(head, app);
    server.use(
      mock.get('*/api/v1/engineers', () =>
        HttpResponse.json([
          {
            id: 'e1',
            fullName: 'Гук Олена Василівна',
            department: 'ODESA',
            isActive: true,
            user: null,
          },
        ]),
      ),
      mock.put(`*/api/v1/applications/${app.id}/assignment`, async ({ request }) => {
        sent.push(await request.json());
        return HttpResponse.json({ ...app, version: app.version + 1, assignment: null });
      }),
    );

    const chosen = await screen.findByRole('button', { name: 'Гук О.В.' });
    expect(chosen).toHaveAttribute('aria-pressed', 'true');
    await user.click(chosen);
    expect(await screen.findByText('Виконавця знято')).toBeVisible();
    expect(sent).toEqual([{ engineerId: null, version: app.version }]);
  });

  it('tells the head where to add engineers when the department has none (2026-12-19)', async () => {
    const head = makeUser({ id: 'head0000000000000000001', role: 'VTV_HEAD', department: 'RENI' });
    const app = makeApplication();
    openCard(head, app);
    server.use(mock.get('*/api/v1/engineers', () => HttpResponse.json([])));

    expect(
      await screen.findByText(/В управлінні заяви \(Одеське\) ще немає інженерів/),
    ).toHaveTextContent(
      'В управлінні заяви (Одеське) ще немає інженерів — додайте їх у розділі «Інженери».',
    );
    expect(screen.getByRole('link', { name: '«Інженери»' })).toHaveAttribute(
      'href',
      `/engineers?department=${app.department}`,
    );
  });

  it('offers the head of the ВТВ no editing or annulment of the application (2026-12-19)', async () => {
    const head = makeUser({ id: 'head0000000000000000001', role: 'VTV_HEAD', department: 'RENI' });
    openCard(head, makeApplication());
    server.use(mock.get('*/api/v1/engineers', () => HttpResponse.json([])));
    await screen.findByRole('heading', { name: 'Заява 14т/26-8' });
    expect(screen.queryByRole('link', { name: 'Редагувати' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Анулювати' })).toBeNull();
    // Nor «Фактично внесено» (mock-up of 2026-12-19); «Зареєстрував» stays.
    expect(screen.getByText('Зареєстрував')).toBeVisible();
    expect(screen.queryByText('Фактично внесено')).toBeNull();
  });

  it('leaves editing, annulment and «Фактично внесено» to those who register (2026-12-19)', async () => {
    const engineer = makeUser({ id: 'eng00000000000000000001', role: 'ENGINEER' });
    openCard(engineer, makeApplication());
    await screen.findByRole('heading', { name: 'Заява 14т/26-8' });
    expect(screen.queryByRole('link', { name: 'Редагувати' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Анулювати' })).toBeNull();
    expect(screen.queryByText('Фактично внесено')).toBeNull();
  });

  it('gives a registrar editing, annulment and «Фактично внесено»', async () => {
    openCard(owner, makeApplication());
    await screen.findByRole('heading', { name: 'Заява 14т/26-8' });
    expect(screen.getByRole('link', { name: 'Редагувати' })).toBeVisible();
    expect(screen.getByRole('button', { name: 'Анулювати' })).toBeVisible();
    expect(screen.getByText('Фактично внесено')).toBeVisible();
  });

  it('offers no assignment to a registrar', async () => {
    openCard(owner, makeApplication());
    expect(await screen.findByText('Не призначено')).toBeVisible();
    expect(screen.queryByRole('group', { name: 'Виконавець' })).toBeNull();
  });

  it('shows no inventory column without the number', async () => {
    openCard();
    const heading = await screen.findByRole('heading', { name: 'Заява 14т/26-8' });
    expect(heading.closest('header')).not.toHaveTextContent('інв.');
  });

  it('names the valid TU, its connection and the latest contract in force (2026-12-10)', async () => {
    openCard(owner, makeApplication(), {
      withDocuments: true,
      contracts: [
        makeContract({ id: 'ct1', contractNumber: '5994', contractDate: '2025-11-10' }),
        makeContract({
          id: 'ct2',
          contractNumber: '6001',
          contractDate: '2025-12-01',
          cancellation: {
            reason: 'Помилка',
            at: '2025-12-02T09:00:00.000Z',
            by: { id: 'owner000000000000000001', fullName: 'Олена Коваль' },
          },
        }),
      ],
    });
    // Its number only, as in the mock-up.
    const contract = await screen.findByText('Договір № 5994');
    // Then the valid TU with its date, then its connection, in the same block.
    const tu = await screen.findByText('ТУ № 32 від 20.03.2026');
    const connection = await screen.findByText('Нестандартне приєднання');
    // The TU as the title, then the connection and the contract (2026-12-10).
    expect(tu.nextElementSibling).toBe(connection);
    expect(connection.nextElementSibling).toBe(contract);
    expect(screen.queryByText(/Договір № 6001/)).not.toBeInTheDocument();
  });

  it('shows the card with formatted values and the history with readable fields', async () => {
    const { user } = openCard();

    expect(await screen.findByRole('heading', { name: 'Заява 14т/26-8' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: '+380 67 123 45 67' })).toHaveAttribute(
      'href',
      'tel:+380671234567',
    );
    expect(screen.getByText('12.03.2026')).toBeInTheDocument();
    expect(screen.getByText('Побутовий')).toBeInTheDocument();
    // The settlement and the address on one line (mock-up of 2026-12-10).
    expect(
      within(screen.getByRole('tabpanel', { name: 'Заява' })).getByText(
        'м. Київ, вул. Прикладна, 1',
      ),
    ).toBeInTheDocument();

    // Who does each part of the connection (2026-12-11), as badges under the registration.
    const parties = within(screen.getByRole('tabpanel', { name: 'Заява' }));
    expect(parties.getByText('Розробник проєкту').nextElementSibling).toHaveTextContent('Замовник');
    expect(parties.getByText('Облаштування ВОГ').nextElementSibling).toHaveTextContent(
      'Оператор ГРМ',
    );

    // In a dialog, and not loaded until asked for.
    expect(screen.queryByRole('list', { name: 'Історія змін' })).toBeNull();
    expect(historyRequests).toBe(0);
    await user.click(screen.getByRole('button', { name: 'Історія змін' }));
    const dialog = screen.getByRole('dialog', { name: 'Історія змін' });
    const history = await within(dialog).findByRole('list', { name: 'Історія змін' });
    const entries = within(history)
      .getAllByRole('listitem')
      .filter((li) => li.parentElement === history);
    expect(entries).toHaveLength(2);
    expect(entries[0]).toHaveTextContent('Змінено');
    expect(entries[0]).toHaveTextContent('Телефон: +380 67 123 45 67 → +380 50 111 22 33');
    expect(entries[0]).toHaveTextContent('Представник замовника: Петренко Іван → —');
    expect(entries[1]).toHaveTextContent('Зареєстровано');
    await user.click(within(dialog).getByRole('button', { name: 'Закрити' }));
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('shows the changes of the documents in the history too, without file names', async () => {
    const { user } = openCard();
    const doc = (kind: 'RESPONSE' | 'TECHNICAL_CONDITIONS' | 'CONTRACT', number: string) => ({
      kind,
      id: 'doc000000000000000000001',
      number,
    });
    server.use(
      mock.get('*/api/v1/applications/:id/history', () =>
        HttpResponse.json([
          makeChange({
            id: 'c5',
            action: 'UPDATED',
            document: doc('CONTRACT', '6441'),
            changes: [
              { field: 'contractDate', oldValue: '2026-07-03', newValue: '2026-07-04' },
              { field: 'document', oldValue: null, newValue: 'новий файл' },
            ],
          }),
          makeChange({
            id: 'c4',
            action: 'CANCELLED',
            document: doc('TECHNICAL_CONDITIONS', '33'),
          }),
          makeChange({
            id: 'c3',
            action: 'UPDATED',
            document: doc('TECHNICAL_CONDITIONS', '33'),
            changes: [
              { field: 'tuNumber', oldValue: '32', newValue: '33' },
              { field: 'gasPressure', oldValue: 'LOW', newValue: 'MEDIUM' },
            ],
          }),
          makeChange({
            id: 'c2',
            action: 'UPDATED',
            document: doc('RESPONSE', '126/01'),
            changes: [
              { field: 'outgoingNumber', oldValue: '125/01', newValue: '126/01' },
              { field: 'responseDate', oldValue: '2026-03-12', newValue: '2026-03-13' },
              { field: 'scan', oldValue: 'файл', newValue: null },
            ],
          }),
          makeChange({ id: 'c1', action: 'CREATED', document: doc('RESPONSE', '125/01') }),
          makeChange(),
        ]),
      ),
    );

    await user.click(await screen.findByRole('button', { name: 'Історія змін' }));
    const history = await within(screen.getByRole('dialog', { name: 'Історія змін' })).findByRole(
      'list',
      { name: 'Історія змін' },
    );
    const entries = within(history)
      .getAllByRole('listitem')
      .filter((li) => li.parentElement === history);
    expect(entries.map((entry) => entry.querySelector('strong')!.textContent)).toEqual([
      'Договір № 6441 — змінено',
      'Технічні умови № 33 — скасовано',
      'Технічні умови № 33 — змінено',
      'Відповідь № 126/01 — змінено',
      'Відповідь № 125/01 — додано',
      'Зареєстровано',
    ]);
    expect(entries[0]).toHaveTextContent('Дата договору: 03.07.2026 → 04.07.2026');
    expect(entries[0]).toHaveTextContent('Документ договору: додано');
    expect(entries[2]).toHaveTextContent('Номер: 32 → 33');
    expect(entries[2]).toHaveTextContent('Тиск: Низький → Середній');
    expect(entries[3]).toHaveTextContent('Номер: 125/01 → 126/01');
    expect(entries[3]).toHaveTextContent('Дата: 12.03.2026 → 13.03.2026');
    expect(entries[3]).toHaveTextContent('Скан: видалено');
  });

  it('puts the application in the title, and its actions in the «Заява» tab', async () => {
    openCard(
      owner,
      makeApplication({
        scan: {
          name: 'Скан.pdf',
          size: 1000,
          uploadedAt: '2026-03-12T09:00:00.000Z',
          uploadedBy: { id: owner.id, fullName: 'Олена Коваль' },
        },
      }),
    );

    const heading = await screen.findByRole('heading', { level: 1, name: 'Заява 14т/26-8' });
    const header = heading.closest('header')!;
    expect(header).toHaveTextContent('ТОВ «Приклад»');
    expect(header).toHaveTextContent('м. Київ, вул. Прикладна, 1');
    // No buttons in the title: «Додати модуль» is the last tab (2026-12-09), the application's
    // own actions are in its tab.
    expect(within(header).queryAllByRole('button')).toHaveLength(0);
    const tabs = screen.getByRole('tablist', { name: 'Модулі заяви' });
    expect(tabs.nextElementSibling).toBe(screen.getByRole('button', { name: 'Додати модуль' }));
    expect(within(header).queryAllByRole('link')).toHaveLength(0);
    // No «← До реєстру» on the card: the app header leads to the registry.
    expect(screen.queryByRole('link', { name: /До реєстру/ })).toBeNull();

    const tab = screen.getByRole('tabpanel', { name: 'Заява' });
    expect(within(tab).getByRole('button', { name: 'Відкрити скан' })).toHaveAttribute(
      'title',
      'Відкрити скан: Скан.pdf',
    );
    const annul = within(tab).getByRole('button', { name: 'Анулювати' });
    // Icon only: the name is read out and shown on hover.
    expect(annul).toHaveAttribute('title', 'Анулювати');
    expect(annul).not.toHaveTextContent('Анулювати');
    expect(within(tab).getByRole('link', { name: 'Редагувати' })).toHaveAttribute(
      'href',
      '/applications/app00000000000000000001/edit',
    );
  });

  it('keeps the tab in the address, switches tabs with the arrows', async () => {
    const { user } = openCard(owner, makeApplication(), { search: '?tab=tu', withDocuments: true });

    const tu = await screen.findByRole('tab', { name: 'ТУ' });
    expect(tu).toHaveAttribute('aria-selected', 'true');
    expect(screen.getAllByRole('tab').map((tab) => tab.textContent)).toEqual([
      'Заява',
      'Відповідь',
      'ТУ',
    ]);
    expect(await screen.findByRole('region', { name: /^Технічні умови № 32/ })).toBeVisible();

    await user.click(tu);
    await user.keyboard('{ArrowLeft}');
    const response = screen.getByRole('tab', { name: 'Відповідь' });
    expect(response).toHaveAttribute('aria-selected', 'true');
    expect(response).toHaveFocus();
    expect(screen.getByRole('tabpanel', { name: 'Відповідь' })).toBeVisible();
    await user.keyboard('{Home}');
    expect(screen.getByRole('tab', { name: 'Заява' })).toHaveFocus();
    expect(screen.getByRole('link', { name: 'Редагувати' })).toBeVisible();
    await user.keyboard('{ArrowLeft}');
    expect(screen.getByRole('tab', { name: 'ТУ' })).toHaveFocus();

    // Every module with documents is there and cannot be added again; no contract yet.
    await user.click(screen.getByRole('button', { name: 'Додати модуль' }));
    const modules = within(screen.getByRole('dialog', { name: 'Додати модуль' })).getByRole(
      'list',
      {
        name: 'Модулі',
      },
    );
    const choices = within(modules).getAllByRole('button');
    expect(choices.map((choice) => choice.textContent)).toEqual([
      'Відповідьуже додано',
      'Технічні умовиуже додано',
      'Договір',
      'Проєкт',
      'Розрахунок',
      'Рахунок',
      'Договір субпідряду',
      'Монтаж',
      'Врізка',
    ]);
    expect(choices[2]).toBeEnabled();
    for (const choice of choices.slice(0, 2)) {
      expect(choice).toBeDisabled();
      expect(choice).toHaveAccessibleDescription('уже додано');
    }
  });

  it('opens «Заява» for an unknown tab in the address', async () => {
    openCard(owner, makeApplication(), { search: '?tab=tu' });
    expect(await screen.findByRole('tab', { name: 'Заява' })).toHaveAttribute(
      'aria-selected',
      'true',
    );
    expect(screen.queryByRole('tab', { name: 'ТУ' })).toBeNull();
  });

  it('offers editing and annulment to the owner, but not restoring', async () => {
    openCard(owner);

    await screen.findByRole('heading', { name: 'Заява 14т/26-8' });
    expect(screen.getByRole('link', { name: 'Редагувати' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Анулювати' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Відновити' })).not.toBeInTheDocument();
  });

  it('offers editing and annulment to a colleague of the same department', async () => {
    openCard(colleague);

    const heading = await screen.findByRole('heading', { name: 'Заява 14т/26-8' });
    expect(screen.getByRole('link', { name: 'Редагувати' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Анулювати' })).toBeInTheDocument();
    expect(heading.closest('header')).toHaveTextContent('ТОВ «Приклад»');
  });

  it("offers no actions on another department's application", async () => {
    openCard(stranger);

    await screen.findByRole('heading', { name: 'Заява 14т/26-8' });
    expect(screen.queryByRole('link', { name: 'Редагувати' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Анулювати' })).not.toBeInTheDocument();
  });

  it('annuls with a required reason and the current version', async () => {
    const annul = vi.fn();
    const { user } = openCard(owner);
    server.use(
      mock.post('*/api/v1/applications/:id/annul', async ({ request }) => {
        annul(await request.json());
        return HttpResponse.json(makeApplication({ status: 'ANNULLED', version: 4 }));
      }),
    );

    await user.click(await screen.findByRole('button', { name: 'Анулювати' }));
    const dialog = screen.getByRole('dialog', { name: 'Анулювати заяву 14т/26-8?' });
    await user.click(within(dialog).getByRole('button', { name: 'Анулювати' }));
    expect(within(dialog).getByText('Вкажіть причину анулювання')).toBeInTheDocument();
    expect(annul).not.toHaveBeenCalled();

    await user.type(within(dialog).getByLabelText('Причина анулювання'), 'Подано помилково');
    await user.click(within(dialog).getByRole('button', { name: 'Анулювати' }));

    await vi.waitFor(() =>
      expect(annul).toHaveBeenCalledWith({ reason: 'Подано помилково', version: 3 }),
    );
  });

  it('shows the annulment and lets an administrator restore it', async () => {
    const restore = vi.fn();
    const annulled = makeApplication({
      status: 'ANNULLED',
      annulment: {
        reason: 'Дубль',
        at: '2026-03-14T08:00:00.000Z',
        by: { id: admin.id, fullName: admin.fullName },
      },
    });
    const { user } = openCard(admin, annulled);
    server.use(
      mock.post('*/api/v1/applications/:id/restore', async ({ request }) => {
        restore(await request.json());
        return HttpResponse.json(makeApplication({ version: 4 }));
      }),
    );

    expect(await screen.findByText('Анульовано', { selector: 'span' })).toBeInTheDocument();
    expect(screen.getByText('Дубль')).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Редагувати' })).not.toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Відновити' }));
    await user.click(
      within(screen.getByRole('dialog', { name: 'Відновити заяву 14т/26-8?' })).getByRole(
        'button',
        {
          name: 'Відновити',
        },
      ),
    );

    await vi.waitFor(() => expect(restore).toHaveBeenCalledWith({ version: 3 }));
  });

  it('says so when the application does not exist', async () => {
    server.use(
      signedInAs(owner),
      mock.get('*/api/v1/applications/:id', () =>
        HttpResponse.json(
          { error: { code: 'NOT_FOUND', message: 'Заяву не знайдено' } },
          { status: 404 },
        ),
      ),
    );

    renderApp('/applications/missing000000000000000001');

    expect(await screen.findByRole('heading', { name: 'Заяву не знайдено' })).toBeInTheDocument();
  });

  it('shows the category with its wording and the comment', async () => {
    openCard(
      owner,
      makeApplication({
        objectCategory: 'OTHER',
        objectCategoryOther: 'Котельня',
        comment: 'Перший рядок\nДругий рядок',
      }),
    );

    // In the «Заява» tab only: the title has no category (mock-up of 2026-12-10).
    const heading = await screen.findByRole('heading', { level: 1, name: 'Заява 14т/26-8' });
    expect(await screen.findByText('Інше: Котельня')).toBeInTheDocument();
    expect(heading.closest('header')).not.toHaveTextContent('Котельня');
    // Its own titled block beside the object (mock-up of 2026-11-20).
    expect(screen.getByRole('region', { name: 'Коментар' })).toHaveTextContent(
      'Перший рядок Другий рядок',
    );
  });

  it('shows no comment block when there is no comment', async () => {
    openCard(owner, makeApplication({ comment: null }));
    await screen.findByRole('heading', { name: 'Заява 14т/26-8' });
    expect(screen.queryByRole('region', { name: 'Коментар' })).toBeNull();
    expect(screen.queryByText('Коментар')).toBeNull();
  });

  it('offers deleting to administrators only', async () => {
    openCard(owner);
    await screen.findByRole('heading', { name: 'Заява 14т/26-8' });
    expect(screen.queryByRole('button', { name: 'Видалити' })).not.toBeInTheDocument();
  });

  it('deletes after the number is typed, then returns to the registry with a notice', async () => {
    const deleted = vi.fn();
    const cardRequests = vi.fn();
    const { user, router } = openCard(admin);
    server.use(
      // The card's own address: «Трекери» in the header asks …/applications/workload (2026-12-19).
      mock.get(`*/api/v1/applications/${makeApplication().id}`, () => {
        cardRequests();
        return HttpResponse.json(makeApplication());
      }),
      mock.delete('*/api/v1/applications/:id', ({ request, params }) => {
        deleted(params.id, new URL(request.url).searchParams.get('version'));
        return new HttpResponse(null, { status: 204 });
      }),
      mock.get('*/api/v1/applications', () =>
        HttpResponse.json({ data: [], meta: { page: 1, limit: 20, total: 0, totalPages: 1 } }),
      ),
      mock.get('*/api/v1/users/options', () => HttpResponse.json([])),
    );

    await user.click(await screen.findByRole('button', { name: 'Видалити' }));
    const dialog = screen.getByRole('dialog', { name: 'Видалити заяву 14т/26-8?' });
    const confirm = within(dialog).getByRole('button', { name: 'Видалити назавжди' });
    expect(confirm).toBeDisabled();

    await user.type(
      within(dialog).getByLabelText('Введіть номер 14т/26-8 для підтвердження'),
      '14т/26-8',
    );
    await user.click(confirm);

    expect(await screen.findByText('Заяву 14т/26-8 видалено')).toBeInTheDocument();
    expect(deleted).toHaveBeenCalledWith('app00000000000000000001', '3');
    expect(router.state.location.pathname).toBe('/');
    // The deleted record is not requested again (no "not found" flash before navigating).
    expect(cardRequests).toHaveBeenCalledTimes(1);
  });
});

describe('ApplicationPage — scan', () => {
  const withScan = makeApplication({
    scan: {
      name: 'Скан заяви.pdf',
      size: 3 * 1024 * 1024,
      uploadedAt: '2026-03-12T09:00:00.000Z',
      uploadedBy: { id: owner.id, fullName: owner.fullName },
    },
  });

  it('opens the scan in a new tab from the button before «Редагувати»', async () => {
    const tab = { location: { href: '' }, close: vi.fn() };
    const open = vi.spyOn(window, 'open').mockReturnValue(tab as unknown as Window);
    const createUrl = vi.fn(() => 'blob:scan');
    URL.createObjectURL = createUrl;
    URL.revokeObjectURL = vi.fn();
    const { user } = openCard(owner, withScan);
    server.use(
      mock.get('*/api/v1/applications/:id/scan', () =>
        HttpResponse.arrayBuffer(new TextEncoder().encode('%PDF-1.4').buffer, {
          headers: { 'Content-Type': 'application/pdf' },
        }),
      ),
    );

    const view = await screen.findByRole('button', { name: 'Відкрити скан' });
    const edit = screen.getByRole('link', { name: 'Редагувати' });
    expect(view.compareDocumentPosition(edit) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    // Changes to the scan are on the edit page only.
    expect(
      screen.queryByRole('region', { name: 'Скан пакета документів' }),
    ).not.toBeInTheDocument();

    await user.click(view);

    await vi.waitFor(() => expect(tab.location.href).toBe('blob:scan'));
    expect(open).toHaveBeenCalledWith('', '_blank');
    open.mockRestore();
  });

  it('has no view button when there is no scan', async () => {
    openCard(owner);

    await screen.findByRole('link', { name: 'Редагувати' });
    expect(screen.queryByRole('button', { name: 'Відкрити скан' })).not.toBeInTheDocument();
  });

  it('says when the scan cannot be opened', async () => {
    const tab = { location: { href: '' }, close: vi.fn() };
    const open = vi.spyOn(window, 'open').mockReturnValue(tab as unknown as Window);
    const { user } = openCard(owner, withScan);
    server.use(
      mock.get('*/api/v1/applications/:id/scan', () =>
        apiError(404, 'SCAN_NOT_FOUND', 'Скан не знайдено'),
      ),
    );

    await user.click(await screen.findByRole('button', { name: 'Відкрити скан' }));

    expect(
      await screen.findByText('Не вдалося відкрити скан: Скан не знайдено'),
    ).toBeInTheDocument();
    expect(tab.close).toHaveBeenCalled();
    open.mockRestore();
  });
});
