import type {
  ApplicationListItemDto,
  TablePreferences,
  TablePreferencesDto,
} from '@tu-registry/shared';
import { screen, waitFor, within } from '@testing-library/react';
import { http as mock, HttpResponse } from 'msw';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { renderApp } from '@/test/renderApp';
import { makeUser, server, signedInAs } from '@/test/server';

const me = makeUser({ id: 'aaaaaaaaaaaaaaaaaaaaaaaa', fullName: 'Олена Коваль' });
const colleague = { id: 'bbbbbbbbbbbbbbbbbbbbbbbb', fullName: 'Іван Петренко', isActive: true };

const row = (overrides: Partial<ApplicationListItemDto> = {}): ApplicationListItemDto => ({
  id: 'a1',
  regNumber: '15т/26-8',
  regYear: 2026,
  regSeq: 15,
  regDate: '2026-03-12',
  department: 'ODESA',
  customer: 'ТОВ «Приклад»',
  customerRepresentative: null,
  settlement: 'м. Київ',
  objectAddress: 'вул. Прикладна, 1',
  areaType: 'URBAN',
  submissionMethod: 'IN_PERSON',
  gasificationType: 'NEW',
  objectType: 'DOMESTIC',
  objectCategory: 'RESIDENTIAL_HOUSE',
  objectCategoryOther: null,
  accountNumber: null,
  registrationMode: 'AUTO',
  status: 'ACTIVE',
  createdBy: { id: me.id, fullName: me.fullName },
  stage: 'UNASSIGNED',
  lastResponseDate: null,
  lastResponseNumber: null,
  tuDate: null,
  tuNumber: null,
  contractNumber: null,
  gasFlow: null,
  connectionType: null,
  engineerName: null,
  assigneeName: null,
  ...overrides,
});

const NO_PREFERENCES: TablePreferencesDto = { visible: {}, widths: {}, order: [], updatedAt: null };

/**
 * Captures every list request; answers with the given rows and page count. The column layout
 * saved on the server is `preferences`; what the page saves goes to `saved`.
 */
function serveRegistry(
  rows: ApplicationListItemDto[] = [row()],
  totalPages = 1,
  preferences: TablePreferencesDto = NO_PREFERENCES,
) {
  const requests: URLSearchParams[] = [];
  const saved: TablePreferences[] = [];
  server.use(
    signedInAs(me),
    mock.get('*/api/v1/me/preferences/registry', () => HttpResponse.json(preferences)),
    mock.put('*/api/v1/me/preferences/registry', async ({ request }) => {
      const body = (await request.json()) as TablePreferences;
      saved.push(body);
      return HttpResponse.json({ ...body, updatedAt: '2026-11-19T09:00:00.000Z' });
    }),
    mock.get('*/api/v1/applications', ({ request }) => {
      const params = new URL(request.url).searchParams;
      requests.push(params);
      return HttpResponse.json({
        data: rows,
        meta: {
          page: Number(params.get('page') ?? 1),
          limit: Number(params.get('limit') ?? 20),
          total: rows.length === 0 ? 0 : rows.length * totalPages,
          totalPages,
        },
      });
    }),
    mock.get('*/api/v1/users/options', () =>
      HttpResponse.json([{ id: me.id, fullName: me.fullName, isActive: true }, colleague]),
    ),
  );
  const last = () => requests.at(-1)!;
  return { requests, last, saved };
}

/** The columns hidden by default whose headers hold a filter, shown. */
const FILTER_COLUMNS: TablePreferencesDto = {
  ...NO_PREFERENCES,
  updatedAt: '2026-12-13T09:00:00.000Z',
  visible: {
    areaType: true,
    submissionMethod: true,
    objectCategory: true,
    gasificationType: true,
    createdBy: true,
    gasFlow: true,
    connectionType: true,
  },
};

/** Opens «Фільтри (N)», the list of what is set (2026-12-13), and returns the list. */
async function openActiveFilters(user: { click: (element: Element) => Promise<void> }) {
  await user.click(await screen.findByRole('button', { name: /^Фільтри \(\d+\)/ }));
  return screen.getByRole('list', { name: 'Активні фільтри' });
}

/** Opens a column's header filter (2026-12-13) and returns its panel. */
async function openFilter(user: { click: (element: Element) => Promise<void> }, column: string) {
  const name = new RegExp(`^Фільтр: ${column.replace(/[()]/g, '\\$&')}`);
  await user.click(await screen.findByRole('button', { name }));
  return screen.findByRole('dialog', { name: `Фільтр: ${column}` });
}

describe('RegistryPage', () => {
  it("shows everyone's applications by default, newest first", async () => {
    const { last } = serveRegistry([
      row(),
      row({
        id: 'a2',
        regNumber: '14т/24-8',
        registrationMode: 'MANUAL',
        customerRepresentative: 'Петренко Іван',
        objectCategory: 'OTHER',
        objectCategoryOther: 'Котельня',
        areaType: 'RURAL',
        submissionMethod: 'IN_PERSON',
      }),
    ]);

    renderApp('/');

    const table = await screen.findByRole('table', { name: 'Реєстр заяв' });
    const rows = within(table).getAllByRole('row');
    expect(rows).toHaveLength(3); // header + 2
    expect(within(rows[1]!).getByText('15т/26-8')).toBeInTheDocument();
    expect(within(rows[1]!).getByText('12.03.2026')).toBeInTheDocument();
    // No documents yet: registered, empty document columns; no engineer assigned.
    expect(within(rows[1]!).getByText('Не розписано')).toBeInTheDocument();
    expect(within(rows[1]!).getAllByText('—')).toHaveLength(5);
    // How it was registered is on the card, not in the table.
    expect(within(rows[2]!).queryByText('вручну')).not.toBeInTheDocument();
    expect(within(rows[2]!).queryByText('Інше: Котельня')).not.toBeInTheDocument(); // hidden column
    expect(last().get('createdBy')).toBeNull();
    expect(last().get('sort')).toBe('-regDate');
    expect(screen.getByRole('status')).toHaveTextContent('Знайдено: 2');
    expect(
      within(table)
        .getAllByRole('columnheader')
        .map((th) => th.textContent),
    ).toEqual([
      '№↕',
      'Дата реєстрації▼',
      'Управління↕', // the signed-in user is an admin
      'Замовник↕',
      'Адреса↕',
      'Тип обʼєкта↕',
      'Стан↕',
      'Дата відповіді↕',
      'Дата ТУ↕',
      'Номер ТУ↕',
      'Інженер↕',
      'Виконавець↕',
    ]);
    // Area, category, representative and author are hidden until chosen in «Колонки».
    expect(within(rows[1]!).queryByText('Міська')).not.toBeInTheDocument();
    // One way back to the registry («На головну» in the header) and one "Нова заява" (on the page).
    expect(screen.getAllByRole('link', { name: 'На головну' })).toHaveLength(1);
    expect(screen.getAllByRole('link', { name: 'Нова заява' })).toHaveLength(1);
  });

  it('searches from one box after typing pauses and starts from page 1', async () => {
    const { last } = serveRegistry();
    const { user, router } = renderApp('/?page=3');
    await screen.findByRole('table');

    await user.type(screen.getByRole('searchbox', { name: 'Пошук' }), 'Приклад');

    await waitFor(() => expect(last().get('q')).toBe('Приклад'));
    expect(last().get('page')).toBe('1');
    expect(router.state.location.search).toBe(`?q=${encodeURIComponent('Приклад')}`);
  });

  it('sends a number or anything else as is: the server reads it either way', async () => {
    const { last } = serveRegistry();
    const { user } = renderApp('/');
    await screen.findByRole('table');

    await user.type(screen.getByRole('searchbox', { name: 'Пошук' }), '15т/26-8');

    await waitFor(() => expect(last().get('q')).toBe('15т/26-8'));
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('restores filters from the URL', async () => {
    const { last } = serveRegistry();

    renderApp('/?q=ТОВ&type=NON_DOMESTIC&user=all&from=2026-01-01&to=2026-03-31');

    await screen.findByRole('table');
    expect(screen.getByRole('searchbox', { name: 'Пошук' })).toHaveValue('ТОВ');
    expect(screen.getByLabelText('Період')).toHaveValue('custom');
    expect(screen.getByLabelText('Дата з')).toHaveValue('2026-01-01');
    expect(
      screen.getByRole('button', { name: 'Фільтр: Тип обʼєкта (задано)' }),
    ).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Фільтр: Стан' })).toBeInTheDocument();
    expect(last().get('objectType')).toBe('NON_DOMESTIC');
    expect(last().get('createdBy')).toBeNull();
    expect(last().get('dateFrom')).toBe('2026-01-01');
    expect(last().get('dateTo')).toBe('2026-03-31');
  });

  it('does not list my own name next to «Мої заяви»; an old link with my id shows «Мої заяви»', async () => {
    const { last } = serveRegistry([row()], 1, FILTER_COLUMNS);
    const { user } = renderApp(`/?user=${me.id}`);
    const panel = await openFilter(user, 'Зареєстрував');
    await within(panel).findByRole('radio', { name: 'Іван П.' });

    expect(
      within(panel)
        .getAllByRole('radio')
        .map((radio) => radio.closest('label')!.textContent),
    ).toEqual(['Усі користувачі', 'Мої заяви', 'Іван П.']);
    expect(within(panel).getByRole('radio', { name: 'Мої заяви' })).toBeChecked();
    expect(last().get('createdBy')).toBe(me.id);
  });

  it('filters by a colleague and by all users from the «Зареєстрував» header', async () => {
    const { last } = serveRegistry([row()], 1, FILTER_COLUMNS);
    const { user } = renderApp('/');
    let panel = await openFilter(user, 'Зареєстрував');

    await user.click(await within(panel).findByRole('radio', { name: 'Іван П.' }));
    await waitFor(() => expect(last().get('createdBy')).toBe(colleague.id));
    // A click closes the panel and marks the header's button.
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: 'Фільтр: Зареєстрував (задано)' }),
    ).toBeInTheDocument();

    panel = await openFilter(user, 'Зареєстрував');
    await user.click(within(panel).getByRole('radio', { name: 'Усі користувачі' }));
    await waitFor(() => expect(last().get('createdBy')).toBeNull());
  });

  it('toggles sorting by number and announces it', async () => {
    const { last } = serveRegistry();
    const { user } = renderApp('/');
    await screen.findByRole('table');

    await user.click(screen.getByRole('button', { name: /№/ }));
    await waitFor(() => expect(last().get('sort')).toBe('-regNumber'));
    expect(screen.getByRole('columnheader', { name: /№/ })).toHaveAttribute(
      'aria-sort',
      'descending',
    );

    await user.click(screen.getByRole('button', { name: /№/ }));
    await waitFor(() => expect(last().get('sort')).toBe('regNumber'));
  });

  it('pages through results and changes the page size', async () => {
    const { last } = serveRegistry([row()], 3);
    const { user } = renderApp('/');
    await screen.findByText('Сторінка 1 з 3');

    expect(screen.getByRole('button', { name: 'Попередня сторінка' })).toBeDisabled();
    await user.click(screen.getByRole('button', { name: 'Наступна сторінка' }));
    await waitFor(() => expect(last().get('page')).toBe('2'));

    await user.selectOptions(screen.getByLabelText('Рядків на сторінці'), 'по 50');
    await waitFor(() => expect(last().get('limit')).toBe('50'));
    expect(last().get('page')).toBe('1');
    // Each change of page or page size starts from the top of the list.
    expect(window.scrollTo).toHaveBeenCalledTimes(2);
    expect(window.scrollTo).toHaveBeenLastCalledWith({ top: 0 });
  });

  it('invites to register when I have no applications yet', async () => {
    const { last } = serveRegistry([]);
    const { user } = renderApp('/?user=mine');

    expect(await screen.findByText('Ви ще не зареєстрували жодної заяви.')).toBeInTheDocument();
    expect(last().get('createdBy')).toBe(me.id);
    await user.click(screen.getByRole('button', { name: 'Показати всі заяви' }));
    await waitFor(() => expect(last().get('createdBy')).toBeNull());
  });

  it('offers to reset filters when nothing matches, keeping the sort order', async () => {
    const { last } = serveRegistry([]);
    const { user, router } = renderApp('/?q=Немає&sort=regNumber');

    expect(await screen.findByText('Нічого не знайдено за вказаними умовами.')).toBeInTheDocument();
    await user.click(
      within(screen.getByText('Нічого не знайдено за вказаними умовами.').parentElement!).getByRole(
        'button',
        { name: 'Скинути фільтри' },
      ),
    );

    await waitFor(() => expect(last().get('q')).toBeNull());
    expect(router.state.location.search).toBe('?sort=regNumber');
    expect(screen.getByRole('searchbox', { name: 'Пошук' })).toHaveValue('');
  });
});

describe('RegistryPage — what was found is marked (2026-12-12)', () => {
  it('marks the searched text in the cells, case ignored', async () => {
    serveRegistry([row()]);
    renderApp('/?q=приклад');
    const table = await screen.findByRole('table', { name: 'Реєстр заяв' });
    const marked = await within(table).findAllByText('Приклад', { selector: 'mark' });
    expect(marked[0]!.closest('td')).toHaveTextContent('ТОВ «Приклад»');
    expect(within(table).queryByText('15т/26-8', { selector: 'mark' })).toBeNull();
  });

  it('says under the number where a row was found when no shown cell holds it', async () => {
    serveRegistry([
      row({ customerRepresentative: 'Іваненко Петро' }),
      row({ id: 'a2', regNumber: '16т/26-8' }),
    ]);
    renderApp('/?q=іваненко');
    const table = await screen.findByRole('table', { name: 'Реєстр заяв' });
    const first = (await within(table).findByRole('link', { name: '15т/26-8' })).closest('td')!;
    expect(first).toHaveTextContent('Збіг: Представник');
    // Found by the server in data the registry has no column for (the comment, the TU…).
    const second = within(table).getByRole('link', { name: '16т/26-8' }).closest('td')!;
    expect(second).toHaveTextContent('Збіг в інших даних заяви');
  });

  it('gives no hint when a shown cell is marked', async () => {
    serveRegistry([row()]);
    renderApp('/?q=приклад');
    const table = await screen.findByRole('table', { name: 'Реєстр заяв' });
    await within(table).findAllByText('Приклад', { selector: 'mark' });
    expect(within(table).queryByText(/^Збіг/)).toBeNull();
  });

  it('marks the number whole when the row was found by it', async () => {
    serveRegistry([row()]);
    renderApp('/?q=15т/26');
    const table = await screen.findByRole('table', { name: 'Реєстр заяв' });
    expect(await within(table).findByText('15т/26-8', { selector: 'mark' })).toBeVisible();
  });
});

describe('RegistryPage — card links and status', () => {
  it('links numbers to the card, keeping the filters, and marks annulled rows', async () => {
    serveRegistry([row(), row({ id: 'a2', regNumber: '16т/26-8', status: 'ANNULLED' })]);
    renderApp('/?q=ТОВ');

    const link = await screen.findByRole('link', { name: '15т/26-8' });
    expect(link).toHaveAttribute('href', '/applications/a1');
    const annulledRow = screen.getByRole('link', { name: '16т/26-8' }).closest('tr')!;
    expect(within(annulledRow).getByText('Анульовано')).toBeInTheDocument();
  });

  it('hides «№» from «Колонки»: the first column then links to the card (2026-11-22)', async () => {
    serveRegistry([row(), row({ id: 'a2', regNumber: '16т/26-8', status: 'ANNULLED' })]);
    const { user } = renderApp('/');
    const table = await screen.findByRole('table', { name: 'Реєстр заяв' });

    await user.click(screen.getByRole('button', { name: /^Колонки/ }));
    await user.click(screen.getByRole('checkbox', { name: '№ реєстрації' }));

    expect(within(table).queryByRole('columnheader', { name: /^№/ })).toBeNull();
    expect(screen.getByRole('link', { name: 'Заява 15т/26-8' })).toHaveAttribute(
      'href',
      '/applications/a1',
    );
    const annulledRow = screen.getByRole('link', { name: 'Заява 16т/26-8' }).closest('tr')!;
    expect(within(annulledRow).getByText('Анульовано')).toBeInTheDocument();
    expect(
      JSON.parse(window.localStorage.getItem(`tu-registry:registry-columns:${me.id}`) ?? '{}'),
    ).toEqual({ regNumber: false });

    await user.click(screen.getByRole('checkbox', { name: '№ реєстрації' }));
    expect(screen.getByRole('link', { name: '15т/26-8' })).toBeInTheDocument();
  });

  it('opens the card from anywhere in the row; Ctrl+click opens a new tab', async () => {
    serveRegistry();
    const open = vi.spyOn(window, 'open').mockReturnValue(null);
    const { user, router } = renderApp('/?customer=ТОВ');
    const customerCell = await screen.findByRole('cell', { name: 'ТОВ «Приклад»' });

    await user.keyboard('{Control>}');
    await user.click(customerCell);
    await user.keyboard('{/Control}');
    expect(open).toHaveBeenCalledWith('/applications/a1', '_blank', 'noopener');
    expect(router.state.location.pathname).toBe('/');

    await user.click(customerCell);
    expect(router.state.location.pathname).toBe('/applications/a1');
    expect(router.state.location.state).toEqual({
      registrySearch: '?customer=ТОВ',
      registryPath: '/',
    });
    open.mockRestore();
  });

  it('does not open the card when the click ends a text selection', async () => {
    serveRegistry();
    const { user, router } = renderApp('/');
    const customerCell = await screen.findByRole('cell', { name: 'ТОВ «Приклад»' });
    const selection = vi.spyOn(window, 'getSelection').mockReturnValue({
      toString: () => 'Приклад',
    } as Selection);

    await user.click(customerCell);

    expect(router.state.location.pathname).toBe('/');
    selection.mockRestore();
  });

  it('filters by area and «Стан» and shows them as removable chips', async () => {
    const { last } = serveRegistry([row()], 1, FILTER_COLUMNS);
    const { user, router } = renderApp('/');
    await screen.findByRole('table');

    await user.click(
      within(await openFilter(user, 'Місцевість')).getByRole('radio', { name: 'Сільська' }),
    );
    // The ВТВ's statuses before the TU, then the stages (2026-12-20).
    const stages = await openFilter(user, 'Стан');
    expect(
      within(stages)
        .getAllByRole('radio')
        .map((radio) => radio.getAttribute('aria-label') ?? radio.closest('label')?.textContent),
    ).toEqual([
      'Усі',
      'Не розписано',
      'В роботі',
      'На узгодженні',
      'Прострочено',
      'Уточнення даних',
      'ТУ підготовлені',
      'Договір укладено',
      'Проєкт узгоджено',
      'Рахунок виставлено',
      'Сплачено',
      'Передано на монтаж',
      'Врізку виконано',
      'Анульована',
    ]);
    await user.click(within(stages).getByRole('radio', { name: 'В роботі' }));

    await waitFor(() =>
      expect(Object.fromEntries(last())).toMatchObject({ areaType: 'RURAL', stage: 'IN_WORK' }),
    );
    expect(router.state.location.search).toContain('area=RURAL');
    // «Фільтри (2)» in the row of «Знайдено» and «Колонки», not over it: the table does not
    // move down, however many are set. The list opens from it.
    const toggle = screen.getByRole('button', { name: /^Фільтри \(2\)/ });
    expect(screen.getByRole('status').parentElement).toContainElement(toggle);
    expect(screen.queryByRole('list', { name: 'Активні фільтри' })).not.toBeInTheDocument();
    const chips = await openActiveFilters(user);
    expect(
      within(chips)
        .getAllByRole('listitem')
        .map((chip) => chip.textContent),
    ).toEqual(['Місцевість: Сільська×', 'Стан: В роботі×']);

    await user.click(
      screen.getByRole('button', { name: 'Прибрати фільтр «Місцевість: Сільська»' }),
    );

    await waitFor(() => expect(last().get('areaType')).toBeNull());
    // The list stays open for the next one.
    expect(within(chips).getAllByRole('listitem')).toHaveLength(1);
    expect(screen.getByRole('button', { name: /^Фільтри \(1\)/ })).toBeInTheDocument();
    await user.keyboard('{Escape}');
    expect(screen.queryByRole('list', { name: 'Активні фільтри' })).not.toBeInTheDocument();
    expect(
      within(await openFilter(user, 'Місцевість')).getByRole('radio', { name: 'Усі' }),
    ).toBeChecked();
    expect(last().get('stage')).toBe('IN_WORK');
  });

  it('shows and filters by the submission method (2026-12-17)', async () => {
    const { last } = serveRegistry([row({ submissionMethod: 'SERVICE' })], 1, FILTER_COLUMNS);
    const { user, router } = renderApp('/');
    expect(await screen.findByRole('cell', { name: 'Через сервіс' })).toBeVisible();

    await user.click(
      within(await openFilter(user, 'Спосіб надання')).getByRole('radio', { name: 'Особисто' }),
    );
    await waitFor(() => expect(last().get('submissionMethod')).toBe('IN_PERSON'));
    expect(router.state.location.search).toContain('submission=IN_PERSON');
    const chips = await openActiveFilters(user);
    expect(within(chips).getByRole('listitem')).toHaveTextContent('Спосіб надання: Особисто');
  });

  it('shows the assigned engineer; the head of the ВТВ opens the unassigned (2026-12-19)', async () => {
    const head = makeUser({ id: 'head0000000000000000001', role: 'VTV_HEAD' });
    const { last } = serveRegistry([row({ assigneeName: 'Бойко Андрій' })]);
    server.use(signedInAs(head));
    // The head's «/» is the dashboard: the registry is «/registry» (2026-12-19).
    const { user, router } = renderApp('/registry');
    expect(await screen.findByRole('cell', { name: 'Бойко Андрій' })).toBeVisible();

    const queue = screen.getByRole('button', { name: 'Нерозподілені' });
    expect(queue).toHaveAttribute('aria-pressed', 'false');
    await user.click(queue);
    await waitFor(() => expect(last().get('assignee')).toBe('none'));
    expect(router.state.location.search).toContain('assignee=none');
    expect(queue).toHaveAttribute('aria-pressed', 'true');
    // The head sees every department.
    expect(last().get('department')).toBe('ODESA');
  });

  it('offers «Нова заява» to registrars and admins only (2026-12-19)', async () => {
    serveRegistry([row()]);
    server.use(signedInAs(makeUser({ id: 'head0000000000000000001', role: 'VTV_HEAD' })));
    renderApp('/registry');
    await screen.findByRole('table', { name: 'Реєстр заяв' });
    expect(screen.queryByRole('link', { name: 'Нова заява' })).toBeNull();
  });

  it('titles a ВТВ engineer’s registry «Мої заяви», without the queue', async () => {
    serveRegistry([row()]);
    server.use(signedInAs(makeUser({ id: 'eng00000000000000000001', role: 'ENGINEER' })));
    renderApp('/registry');
    expect(await screen.findByRole('heading', { name: 'Мої заяви' })).toBeVisible();
    expect(screen.queryByRole('button', { name: 'Нерозподілені' })).toBeNull();
  });

  it('filters by connection type, gas flow and the TU and response dates', async () => {
    const { last } = serveRegistry([row()], 1, FILTER_COLUMNS);
    const { user } = renderApp('/');
    await screen.findByRole('table');

    await user.click(
      within(await openFilter(user, 'Тип приєднання')).getByRole('radio', {
        name: 'Нестандартне',
      }),
    );
    await waitFor(() => expect(last().get('connectionType')).toBe('NON_STANDARD'));

    // Gas flow: checked before it is sent; Enter applies it.
    let panel = await openFilter(user, 'Потужність (Q), м³/год');
    await user.type(within(panel).getByLabelText('Від'), '10');
    await user.type(within(panel).getByLabelText('До'), '2,5{Enter}');
    expect(within(panel).getByText('«До» менше за «від»')).toBeInTheDocument();
    await user.clear(within(panel).getByLabelText('До'));
    await user.type(within(panel).getByLabelText('До'), '16,5{Enter}');
    await waitFor(() =>
      expect(Object.fromEntries(last())).toMatchObject({ gasFlowFrom: '10', gasFlowTo: '16,5' }),
    );
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();

    panel = await openFilter(user, 'Дата ТУ');
    await user.type(within(panel).getByLabelText('З'), '2026-03-01');
    await user.click(within(panel).getByRole('button', { name: 'Застосувати' }));
    await waitFor(() => expect(last().get('tuDateFrom')).toBe('2026-03-01'));
    expect(last().get('tuDateTo')).toBeNull();

    panel = await openFilter(user, 'Дата відповіді');
    await user.type(within(panel).getByLabelText('По'), '2026-03-31');
    await user.click(within(panel).getByRole('button', { name: 'Застосувати' }));
    await waitFor(() => expect(last().get('responseDateTo')).toBe('2026-03-31'));

    expect(
      within(await openActiveFilters(user))
        .getAllByRole('listitem')
        .map((chip) => chip.textContent),
    ).toEqual([
      'Приєднання: Нестандартне×',
      'Потужність: від 10 до 16,5 м³/год×',
      'Дата ТУ: з 01.03.2026×',
      'Дата відповіді: по 31.03.2026×',
    ]);

    // «Скинути» in the panel clears that column's filter.
    panel = await openFilter(user, 'Потужність (Q), м³/год');
    await user.click(within(panel).getByRole('button', { name: 'Скинути' }));
    await waitFor(() => expect(last().get('gasFlowFrom')).toBeNull());
    expect(last().get('connectionType')).toBe('NON_STANDARD');
  });

  it('chooses a ready period in Kyiv time, or any dates by hand', async () => {
    // 23:30 UTC on Sunday 15 March is already Monday 16 March in Kyiv.
    vi.useFakeTimers({ now: new Date('2026-03-15T23:30:00Z'), toFake: ['Date'] });
    const { last } = serveRegistry();
    const { user } = renderApp('/');
    await screen.findByRole('table');
    const period = screen.getByLabelText('Період');

    await user.selectOptions(period, 'Сьогодні');
    await waitFor(() => expect(last().get('dateFrom')).toBe('2026-03-16'));
    expect(last().get('dateTo')).toBe('2026-03-16');

    await user.selectOptions(period, 'Цей тиждень');
    await waitFor(() => expect(last().get('dateFrom')).toBe('2026-03-16'));
    expect(last().get('dateTo')).toBeNull();
    expect(period).toHaveValue('week');

    await user.selectOptions(period, 'Цей рік');
    await waitFor(() => expect(last().get('dateFrom')).toBe('2026-01-01'));

    await user.selectOptions(period, 'Довільний…');
    // The dates stay open while being filled in, even if they match a ready period.
    await user.clear(screen.getByLabelText('Дата з'));
    await user.type(screen.getByLabelText('Дата з'), '2026-03-16');
    await user.type(screen.getByLabelText('Дата по'), '2026-03-16');
    await waitFor(() => expect(last().get('dateTo')).toBe('2026-03-16'));
    expect(screen.getByLabelText('Дата по')).toBeInTheDocument();

    // Clearing a date by hand keeps the inputs; «Будь-коли» or a reset closes them.
    await user.clear(screen.getByLabelText('Дата з'));
    await user.clear(screen.getByLabelText('Дата по'));
    expect(screen.getByLabelText('Дата з')).toBeInTheDocument();
    await user.selectOptions(period, 'Будь-коли');
    await waitFor(() => expect(last().get('dateFrom')).toBeNull());
    expect(screen.queryByLabelText('Дата з')).not.toBeInTheDocument();
  });

  it('sorts every column: names from А first, a second click reverses', async () => {
    const { last } = serveRegistry();
    const { user } = renderApp('/');
    await screen.findByRole('table');

    await user.click(screen.getByRole('button', { name: /^Замовник/ }));
    await waitFor(() => expect(last().get('sort')).toBe('customer'));
    expect(screen.getByRole('columnheader', { name: /^Замовник/ })).toHaveAttribute(
      'aria-sort',
      'ascending',
    );
    await user.click(screen.getByRole('button', { name: /^Замовник/ }));
    await waitFor(() => expect(last().get('sort')).toBe('-customer'));

    await user.click(screen.getByRole('button', { name: /^Інженер/ }));
    await waitFor(() => expect(last().get('sort')).toBe('engineer'));
    // Dates of documents, like the registration date, start from the newest.
    await user.click(screen.getByRole('button', { name: /^Дата ТУ/ }));
    await waitFor(() => expect(last().get('sort')).toBe('-tuDate'));
    await user.click(screen.getByRole('button', { name: /^Дата відповіді/ }));
    await waitFor(() => expect(last().get('sort')).toBe('-lastResponseDate'));
  });

  it('filters the registration date from its header, the same period as «Період»', async () => {
    const { last } = serveRegistry();
    const { user } = renderApp('/?from=2026-03-01');
    await screen.findByRole('table');

    const panel = await openFilter(user, 'Дата реєстрації');
    expect(within(panel).getByLabelText('З')).toHaveValue('2026-03-01');
    await user.type(within(panel).getByLabelText('По'), '2026-03-31');
    await user.click(within(panel).getByRole('button', { name: 'Застосувати' }));

    await waitFor(() =>
      expect(Object.fromEntries(last())).toMatchObject({
        dateFrom: '2026-03-01',
        dateTo: '2026-03-31',
      }),
    );
    expect(screen.getByLabelText('Дата по')).toHaveValue('2026-03-31');
    expect(
      screen.getByRole('button', { name: 'Фільтр: Дата реєстрації (задано)' }),
    ).toBeInTheDocument();
  });

  it('writes the gas flow with thousands apart; it and the dates are centred', async () => {
    serveRegistry(
      [row({ gasFlow: 7900 }), row({ id: 'a2', regNumber: '16т/26-8', gasFlow: 2.5 })],
      1,
      FILTER_COLUMNS,
    );
    renderApp('/');
    const table = await screen.findByRole('table');

    const cell = await within(table).findByText(/^7\s900,0$/);
    // A short header (the values are short), the full name on hover.
    expect(within(table).getByRole('button', { name: /^Q, м³\/год/ })).toHaveAttribute(
      'title',
      'Потужність (Q), м³/год',
    );
    // A no-break space: the number never splits over two lines.
    expect(cell.textContent).toBe('7\u00a0900,0');
    expect(cell).toHaveClass(/alignCenter/);
    expect(within(table).getByText('2,5')).toBeInTheDocument();
    for (const date of within(table).getAllByText('12.03.2026', { selector: 'td' })) {
      expect(date).toHaveClass(/alignCenter/);
    }
  });

  it('closes a header filter with Escape, back on its button; the panel is gone', async () => {
    serveRegistry();
    const { user } = renderApp('/');
    await screen.findByRole('table');
    expect(screen.queryByRole('button', { name: /^Ще фільтри/ })).not.toBeInTheDocument();
    expect(screen.queryByRole('group', { name: 'Швидкий вибір' })).not.toBeInTheDocument();

    const panel = await openFilter(user, 'Тип обʼєкта');
    const button = screen.getByRole('button', { name: 'Фільтр: Тип обʼєкта' });
    expect(button).toHaveAttribute('aria-expanded', 'true');
    expect(within(panel).getByRole('radio', { name: 'Усі типи' })).toHaveFocus();

    await user.keyboard('{Escape}');
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(button).toHaveFocus();
    expect(button).toHaveAttribute('aria-expanded', 'false');
  });

  it('shows an admin Одеське by default and lets them pick all departments', async () => {
    const { last } = serveRegistry();
    const { user } = renderApp('/');
    await screen.findByRole('table');

    expect(last().get('department')).toBe('ODESA');
    expect(screen.getByLabelText('Управління')).toHaveValue('ODESA');

    await user.selectOptions(screen.getByLabelText('Управління'), 'Усі управління');
    await waitFor(() => expect(last().get('department')).toBeNull());
  });

  it('gives a regular user neither the department filter nor the column', async () => {
    const { last } = serveRegistry();
    server.use(signedInAs({ ...me, role: 'USER' }));
    renderApp('/');

    const table = await screen.findByRole('table');
    expect(screen.queryByLabelText('Управління')).not.toBeInTheDocument();
    expect(within(table).queryByRole('columnheader', { name: /^Управління/ })).toBeNull();
    expect(last().get('department')).toBeNull();
  });

  it('filters by category', async () => {
    const { last } = serveRegistry([row()], 1, FILTER_COLUMNS);
    const { user } = renderApp('/');
    await screen.findByRole('table');

    await user.click(
      within(await openFilter(user, 'Категорія')).getByRole('radio', { name: 'Виробник біогазу' }),
    );

    await waitFor(() => expect(last().get('objectCategory')).toBe('BIOGAS_PRODUCER'));
  });

  it('filters by «Стан», reading old ?status=ANNULLED links as annulled', async () => {
    const { last } = serveRegistry();
    const { user } = renderApp('/?status=ANNULLED');
    await screen.findByRole('table');
    await waitFor(() => expect(last().get('stage')).toBe('ANNULLED'));
    const panel = await openFilter(user, 'Стан');
    expect(within(panel).getByRole('radio', { name: 'Анульована' })).toBeChecked();

    await user.click(within(panel).getByRole('radio', { name: 'ТУ підготовлені' }));
    await waitFor(() => expect(last().get('stage')).toBe('TU_PREPARED'));
    expect(last().get('status')).toBeNull();
  });

  it('filters by an engineer of the documents', async () => {
    const { last } = serveRegistry();
    server.use(
      mock.get('*/api/v1/engineers', () =>
        HttpResponse.json([
          {
            id: 'cccccccccccccccccccccccc',
            fullName: 'Бойко Андрій',
            department: 'ODESA',
            isActive: true,
          },
          {
            id: 'dddddddddddddddddddddddd',
            fullName: 'Колишній Інженер',
            department: 'ODESA',
            isActive: false,
          },
        ]),
      ),
    );
    const { user } = renderApp('/');
    await screen.findByRole('table');

    const panel = await openFilter(user, 'Інженер');
    expect(
      await within(panel).findByRole('radio', { name: 'Колишній Інженер (неактивний)' }),
    ).toBeInTheDocument();
    await user.click(within(panel).getByRole('radio', { name: 'Бойко Андрій' }));

    await waitFor(() => expect(last().get('engineer')).toBe('cccccccccccccccccccccccc'));
    await openActiveFilters(user);
    expect(
      screen.getByRole('button', { name: 'Прибрати фільтр «Інженер: Бойко Андрій»' }),
    ).toBeInTheDocument();
  });

  it('shows the documents of a row in their columns', async () => {
    serveRegistry([
      row({
        stage: 'TU_PREPARED',
        lastResponseDate: '2026-03-16',
        tuDate: '2026-03-20',
        tuNumber: '32',
        engineerName: 'Бойко Андрій',
        gasFlow: 2.5,
      }),
      row({ id: 'a2', status: 'ANNULLED', stage: 'ANNULLED' }),
    ]);
    renderApp('/');
    const table = await screen.findByRole('table', { name: 'Реєстр заяв' });
    const header = within(table)
      .getAllByRole('columnheader')
      .map((th) => th.textContent?.replace(/[▲▼↕]/, ''));
    expect(header).toEqual([
      '№',
      'Дата реєстрації',
      'Управління',
      'Замовник',
      'Адреса',
      'Тип обʼєкта',
      'Стан',
      'Дата відповіді',
      'Дата ТУ',
      'Номер ТУ',
      'Інженер',
      'Виконавець',
    ]);
    const [, prepared, annulled] = within(table).getAllByRole('row');
    for (const text of ['ТУ підготовлені', '16.03.2026', '20.03.2026', '32', 'Бойко Андрій']) {
      expect(prepared).toHaveTextContent(text);
    }
    // Annulled, whatever its documents.
    expect(annulled).toHaveTextContent('Анульована');
  });

  it('lets each user choose the columns, saved for them on the server', async () => {
    const { saved } = serveRegistry([row({ gasFlow: 2.5, tuNumber: '32' })]);
    const first = renderApp('/');
    const table = await screen.findByRole('table', { name: 'Реєстр заяв' });
    const picker = screen.getByRole('button', { name: /^Колонки/ });

    await first.user.click(picker);
    expect(picker).toHaveAttribute('aria-expanded', 'true');
    expect(screen.getByRole('button', { name: 'Колонки як за замовчуванням' })).toBeDisabled();
    await first.user.click(screen.getByRole('checkbox', { name: 'Потужність (Q), м³/год' }));
    await first.user.click(screen.getByRole('checkbox', { name: 'Номер ТУ' }));
    expect(within(table).getByRole('columnheader', { name: /^Q, м³\/год/ })).toBeInTheDocument();
    expect(within(table).queryByRole('columnheader', { name: /^Номер ТУ/ })).toBeNull();
    expect(within(table).getByText('2,5')).toBeInTheDocument();
    await first.user.keyboard('{Escape}');
    expect(picker).toHaveAttribute('aria-expanded', 'false');
    expect(picker).toHaveFocus();

    expect(
      JSON.parse(window.localStorage.getItem(`tu-registry:registry-columns:${me.id}`) ?? '{}'),
    ).toEqual({ gasFlow: true, tuNumber: false });
    // Both clicks go up together, once the changes settle.
    await waitFor(() =>
      expect(saved).toEqual([
        { visible: { gasFlow: true, tuNumber: false }, widths: {}, order: [] },
      ]),
    );

    await first.user.click(picker);
    await first.user.click(screen.getByRole('button', { name: 'Колонки як за замовчуванням' }));
    expect(within(table).queryByRole('columnheader', { name: /^Q, м³\/год/ })).toBeNull();
    expect(window.localStorage.getItem(`tu-registry:registry-columns:${me.id}`)).toBe('{}');
    await waitFor(() => expect(saved.at(-1)).toEqual({ visible: {}, widths: {}, order: [] }));
  });

  it('shows the layout saved on the server, from another computer, over this browser’s copy', async () => {
    window.localStorage.setItem(
      `tu-registry:registry-widths:${me.id}`,
      JSON.stringify({ customer: 300 }),
    );
    const { saved } = serveRegistry([row({ gasFlow: 2.5 })], 1, {
      visible: { gasFlow: true },
      widths: { objectAddress: 420, removedLongAgo: 50 },
      order: ['customer', 'removedLongAgo'],
      updatedAt: '2026-11-18T09:00:00.000Z',
    });
    renderApp('/');
    const table = await screen.findByRole('table', { name: 'Реєстр заяв' });

    expect(
      await within(table).findByRole('columnheader', { name: /^Q, м³\/год/ }),
    ).toBeInTheDocument();
    const titles = within(table)
      .getAllByRole('columnheader')
      .map((th) => th.querySelector('button')?.firstChild?.textContent);
    expect(titles.slice(0, 2)).toEqual(['№', 'Замовник']);
    expect(
      within(table).getByRole('separator', { name: 'Ширина колонки «Адреса»' }),
    ).toHaveAttribute('aria-valuenow', '420');
    expect(
      within(table).getByRole('separator', { name: 'Ширина колонки «Замовник»' }),
    ).not.toHaveAttribute('aria-valuenow', '300');
    // This browser now keeps the server's layout; nothing goes back up.
    expect(
      JSON.parse(window.localStorage.getItem(`tu-registry:registry-widths:${me.id}`) ?? '{}'),
    ).toEqual({ objectAddress: 420 });
    expect(saved).toEqual([]);
  });

  it('sends the layout kept only in this browser to the server once', async () => {
    window.localStorage.setItem(
      `tu-registry:registry-columns:${me.id}`,
      JSON.stringify({ gasFlow: true }),
    );
    const { saved } = serveRegistry();
    renderApp('/');
    await screen.findByRole('table', { name: 'Реєстр заяв' });

    await waitFor(() =>
      expect(saved).toEqual([{ visible: { gasFlow: true }, widths: {}, order: [] }]),
    );
  });

  it('lets each user change column widths with the keyboard, remembered with the columns', async () => {
    serveRegistry();
    const { user } = renderApp('/');
    const table = await screen.findByRole('table', { name: 'Реєстр заяв' });
    const handle = within(table).getByRole('separator', { name: 'Ширина колонки «Адреса»' });
    const headers = within(table).getAllByRole('columnheader');
    const addressIndex = headers.findIndex((th) => th.contains(handle));
    const addressCol = () => table.querySelectorAll('col')[addressIndex]!;
    const widthsKey = `tu-registry:registry-widths:${me.id}`;

    // 370 px until changed.
    expect(handle).toHaveAttribute('aria-valuenow', '370');
    expect(addressCol().style.width).toBe('370px');

    handle.focus();
    await user.keyboard('{ArrowRight}{ArrowRight}{ArrowLeft}');
    expect(handle).toHaveAttribute('aria-valuenow', '386');
    expect(addressCol().style.width).toBe('386px');
    expect(JSON.parse(window.localStorage.getItem(widthsKey) ?? '{}')).toEqual({
      objectAddress: 386,
    });

    // Not narrower than the column's own minimum, however many times (2026-12-13).
    expect(handle).toHaveAttribute('aria-valuemin', '160');
    await user.keyboard('{ArrowLeft>40/}');
    expect(handle).toHaveAttribute('aria-valuenow', '160');
    const dateHandle = within(table).getByRole('separator', {
      name: 'Ширина колонки «Дата реєстрації»',
    });
    expect(dateHandle).toHaveAttribute('aria-valuemin', '140');

    await user.dblClick(handle);
    expect(handle).toHaveAttribute('aria-valuenow', '370');

    await user.keyboard('{ArrowLeft}');
    await user.click(screen.getByRole('button', { name: /^Колонки/ }));
    await user.click(screen.getByRole('button', { name: 'Колонки як за замовчуванням' }));
    expect(handle).toHaveAttribute('aria-valuenow', '370');
    expect(window.localStorage.getItem(widthsKey)).toBe('{}');
  });

  it('moves columns from «Колонки», remembered until reset; «№» stays first', async () => {
    serveRegistry();
    const { user } = renderApp('/');
    const table = await screen.findByRole('table', { name: 'Реєстр заяв' });
    const orderKey = `tu-registry:registry-order:${me.id}`;
    const titles = () =>
      within(table)
        .getAllByRole('columnheader')
        .map((th) => th.querySelector('button')?.firstChild?.textContent);

    expect(titles().slice(0, 3)).toEqual(['№', 'Дата реєстрації', 'Управління']);
    await user.click(screen.getByRole('button', { name: /^Колонки/ }));
    expect(screen.getByRole('button', { name: 'Вище: Дата реєстрації' })).toBeDisabled();
    await user.click(screen.getByRole('button', { name: 'Вище: Управління' }));
    expect(titles().slice(0, 3)).toEqual(['№', 'Управління', 'Дата реєстрації']);
    expect(JSON.parse(window.localStorage.getItem(orderKey) ?? '[]').slice(0, 2)).toEqual([
      'department',
      'regDate',
    ]);

    await user.click(screen.getByRole('button', { name: 'Нижче: Управління' }));
    await user.click(screen.getByRole('button', { name: 'Нижче: Управління' }));
    expect(titles().slice(0, 4)).toEqual(['№', 'Дата реєстрації', 'Замовник', 'Управління']);

    await user.click(screen.getByRole('button', { name: 'Колонки як за замовчуванням' }));
    expect(titles().slice(0, 3)).toEqual(['№', 'Дата реєстрації', 'Управління']);
    expect(window.localStorage.getItem(orderKey)).toBe('[]');
  });

  it('restores the saved column order, ignoring unknown columns', async () => {
    window.localStorage.setItem(
      `tu-registry:registry-order:${me.id}`,
      JSON.stringify(['objectAddress', 'nonsense', 'customer']),
    );
    serveRegistry();
    renderApp('/');
    const table = await screen.findByRole('table', { name: 'Реєстр заяв' });

    const titles = within(table)
      .getAllByRole('columnheader')
      .map((th) => th.querySelector('button')?.firstChild?.textContent);
    expect(titles.slice(0, 4)).toEqual(['№', 'Адреса', 'Замовник', 'Дата реєстрації']);
  });

  it('restores the saved widths of this user', async () => {
    window.localStorage.setItem(
      `tu-registry:registry-widths:${me.id}`,
      JSON.stringify({ customer: 300, objectAddress: 'wide', unknown: 50 }),
    );
    serveRegistry();
    renderApp('/');
    const table = await screen.findByRole('table', { name: 'Реєстр заяв' });

    expect(
      within(table).getByRole('separator', { name: 'Ширина колонки «Замовник»' }),
    ).toHaveAttribute('aria-valuenow', '300');
    expect(
      within(table).getByRole('separator', { name: 'Ширина колонки «Адреса»' }),
    ).toHaveAttribute('aria-valuenow', '370');
  });
});

afterEach(() => {
  vi.useRealTimers();
});
