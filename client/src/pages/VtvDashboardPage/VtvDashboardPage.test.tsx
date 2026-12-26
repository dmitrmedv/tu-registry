import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import type {
  DeadlineDto,
  TablePreferences,
  TablePreferencesDto,
  VtvBoardDto,
  VtvBoardRowDto,
} from '@tu-registry/shared';
import { http as mock, HttpResponse } from 'msw';
import { describe, expect, it } from 'vitest';
import { renderApp } from '@/test/renderApp';
import { makeUser, server, signedInAs } from '@/test/server';

const head = makeUser({ id: 'head0000000000000000001', role: 'VTV_HEAD', department: 'RENI' });

const clock = (overrides: Partial<DeadlineDto> = {}): DeadlineDto => ({
  norm: 10,
  used: 4,
  remaining: 6,
  dueDate: '2026-12-28',
  overdueBy: 0,
  done: false,
  paused: false,
  ...overrides,
});

const row = (overrides: Partial<VtvBoardRowDto>): VtvBoardRowDto => ({
  id: 'a1',
  regNumber: '1т/26-8',
  regDate: '2026-12-01',
  department: 'ODESA',
  customer: 'ТОВ Перший',
  address: 'м. Одеса, вул. Прикладна, 1',
  version: 1,
  assignment: null,
  status: 'UNASSIGNED',
  tu: clock(),
  tuDate: null,
  ...overrides,
});

const ROWS: VtvBoardRowDto[] = [
  row({ id: 'a1', regNumber: '1т/26-8', customer: 'ТОВ Вільний', tu: clock({ remaining: 2 }) }),
  row({
    id: 'a2',
    regNumber: '2т/26-8',
    customer: 'ТОВ Бойків',
    status: 'OVERDUE',
    assignment: { engineerId: 'e1', engineerName: 'Бойко Андрій' },
    tu: clock({ remaining: -1, overdueBy: 1 }),
  }),
  row({
    id: 'a3',
    regNumber: '3т/26-8',
    customer: 'ТОВ Чекає',
    status: 'CLARIFICATION',
    tu: clock({ paused: true, dueDate: null, remaining: 7 }),
  }),
  row({
    id: 'a4',
    regNumber: '4т/26-8',
    customer: 'ТОВ Готовий',
    status: 'PREPARED',
    assignment: { engineerId: 'e1', engineerName: 'Бойко Андрій' },
    tu: clock({ used: 8, remaining: 2, done: true }),
    tuDate: '2026-12-10',
  }),
];

const NO_LAYOUT: TablePreferencesDto = { visible: {}, widths: {}, order: [], updatedAt: null };

function serveBoard(rows = ROWS, layout = NO_LAYOUT, viewer = head) {
  const years: (string | null)[] = [];
  const saved: TablePreferences[] = [];
  server.use(
    signedInAs(viewer),
    mock.get('*/api/v1/me/preferences/vtvBoard', () => HttpResponse.json(layout)),
    mock.put('*/api/v1/me/preferences/vtvBoard', async ({ request }) => {
      const body = (await request.json()) as TablePreferences;
      saved.push(body);
      return HttpResponse.json({ ...body, updatedAt: '2026-12-19T10:00:00.000Z' });
    }),
    mock.get('*/api/v1/applications/vtv-board', ({ request }) => {
      const year = new URL(request.url).searchParams.get('year');
      years.push(year);
      const body: VtvBoardDto = {
        year: Number(year ?? 2026),
        total: 12,
        counts: {
          inWork: 3,
          unassigned: 1,
          paused: 1,
          overdue: 1,
          dueSoon: 1,
          preparedThisMonth: 1,
        },
        rows,
      };
      return HttpResponse.json(body);
    }),
  );
  return { years, saved };
}

const customers = (table: HTMLElement) =>
  within(table)
    .getAllByRole('row')
    .slice(1)
    .map((tr) => within(tr).getAllByRole('cell')[3]!.textContent);

describe('the head of the ВТВ dashboard (2026-12-19)', () => {
  it('is the head’s home: the figures by status and the table, most urgent first', async () => {
    serveBoard();
    renderApp('/');

    const tiles = await screen.findByRole('list', { name: 'Стан заяв' });
    for (const name of [
      'Не розписано: 1',
      'В роботі: 0',
      'На узгодженні: 0',
      'Прострочено: 1',
      'Уточнення даних: 1',
      'Підготовлені за 2026 рік: 1',
      `Строк спливає (≤ 5 роб. дн.): 1`,
      `Строк спливає (≤ 2 роб. дн.): 1`,
    ]) {
      expect(within(tiles).getByRole('button', { name })).toBeVisible();
    }
    // As the mock-up words and orders them (2026-12-20), coloured as the rows, none for a zero.
    // «всього заяв» first: the applications of the year, clearing the filters (2026-12-20).
    expect(
      within(tiles)
        .getAllByRole('button')
        .map((tile) => tile.textContent),
    ).toEqual([
      '12всього заяв',
      '1без виконавця',
      '0в роботі',
      '0на узгодженні',
      '1уточнення даних',
      '1<= 5 роб. дн.',
      '1<= 2 роб. дн.',
      '1прострочено',
      '1підготовлені',
    ]);
    expect(within(tiles).getByRole('button', { name: 'Прострочено: 1' }).className).toMatch(
      /danger/,
    );
    expect(within(tiles).getByRole('button', { name: 'В роботі: 0' }).className).not.toMatch(
      /info/,
    );
    const table = screen.getByRole('table', { name: 'Заяви ВТВ' });
    expect(
      within(table)
        .getAllByRole('columnheader')
        .map((th) => th.textContent?.replace(/[▲▼↕]/, '')),
    ).toEqual([
      '№',
      'Дата реєстрації',
      'Адреса',
      'Замовник',
      'Виконавець',
      'До кінця строку',
      'Статус',
    ]);
    // Overdue, then by days left, paused, prepared.
    expect(customers(table)).toEqual(['ТОВ Бойків', 'ТОВ Вільний', 'ТОВ Чекає', 'ТОВ Готовий']);
    const [overdue, free, paused, prepared] = within(table).getAllByRole('row').slice(1) as [
      HTMLElement,
      HTMLElement,
      HTMLElement,
      HTMLElement,
    ];
    // Past the term: «-1 роб. дн.», the status «Прострочено» (2026-12-19).
    expect(overdue).toHaveTextContent('-1 роб. дн.');
    expect(overdue).toHaveTextContent('Прострочено');
    // The status in bold (2026-12-19).
    expect(within(overdue).getByText('Прострочено', { selector: 'strong' })).toBeVisible();
    // The executor as «Бойко А.», plain text (2026-12-19).
    expect(overdue).toHaveTextContent('Бойко А.');
    expect(free).toHaveTextContent('Не призначено');
    expect(prepared).toHaveTextContent('Бойко А.');
    // Coloured by the term: overdue, ≤ 5 days (orange), paused, prepared.
    expect(overdue.className).toMatch(/overdue/);
    expect(free.className).toMatch(/urgent/);
    expect(paused.className).toMatch(/paused/);
    expect(prepared.className).toMatch(/prepared/);
    expect(free).toHaveTextContent('2 роб. дн.');
    expect(free).toHaveTextContent('Не розписано');
    expect(paused).toHaveTextContent('на паузі');
    expect(paused).not.toHaveTextContent('роб. дн.');
    expect(paused).toHaveTextContent('Уточнення даних');
    // Prepared: in how many working days of the term (2026-12-19).
    expect(prepared).toHaveTextContent('за 8 з 10 роб. дн.');
    // The registry is a link of its own.
    expect(screen.getByRole('link', { name: 'Реєстр' })).toHaveAttribute('href', '/registry');
  });

  it('clears every filter by a click on «всього заяв» (2026-12-20)', async () => {
    serveBoard();
    const { user, router } = renderApp('/?status=OVERDUE&deadline=soon&assignee=none&q=1т');
    const tiles = await screen.findByRole('list', { name: 'Стан заяв' });
    await user.click(
      within(tiles).getByRole('button', { name: 'Всього заяв за 2026 рік: 12. Скинути фільтри' }),
    );
    expect(router.state.location.search).toBe('');
    expect(screen.getByLabelText('Пошук')).toHaveValue('');
    // No «Статус» list: the figures filter by status (2026-12-20).
    expect(screen.queryByRole('combobox', { name: 'Статус' })).toBeNull();
  });

  it('shows «без виконавця» red even at zero (2026-12-20)', async () => {
    serveBoard([ROWS[1]!]);
    renderApp('/');
    const tiles = await screen.findByRole('list', { name: 'Стан заяв' });
    expect(within(tiles).getByRole('button', { name: 'Не розписано: 0' }).className).toMatch(
      /danger/,
    );
  });

  it('filters by a tile, the executor and the search; sorts by a header; keeps it in the address', async () => {
    serveBoard();
    const { user, router } = renderApp('/');
    const tiles = await screen.findByRole('list', { name: 'Стан заяв' });
    const table = screen.getByRole('table', { name: 'Заяви ВТВ' });

    const unassigned = within(tiles).getByRole('button', { name: 'Не розписано: 1' });
    await user.click(unassigned);
    expect(unassigned).toHaveAttribute('aria-pressed', 'true');
    expect(customers(table)).toEqual(['ТОВ Вільний']);
    expect(router.state.location.search).toBe('?status=UNASSIGNED');
    await user.click(unassigned);
    expect(customers(table)).toHaveLength(4);

    await user.selectOptions(screen.getByLabelText('Виконавець'), 'Бойко А.');
    expect(customers(table)).toEqual(['ТОВ Бойків', 'ТОВ Готовий']);
    await user.type(screen.getByLabelText('Пошук'), 'готов');
    expect(customers(table)).toEqual(['ТОВ Готовий']);
    // Told to screen readers only (2026-12-20).
    expect(screen.getByRole('status')).toHaveTextContent('Знайдено: 1');
    expect(screen.getByRole('status')).toHaveClass('visually-hidden');
    // No «Скинути» (2026-12-20): «всього заяв» clears the filters.
    expect(screen.queryByRole('button', { name: 'Скинути' })).toBeNull();
    await user.click(within(tiles).getByRole('button', { name: /^Всього заяв за 2026 рік/ }));
    expect(customers(table)).toHaveLength(4);

    await user.click(within(table).getByRole('button', { name: /Замовник/ }));
    expect(customers(table)).toEqual(['ТОВ Бойків', 'ТОВ Вільний', 'ТОВ Готовий', 'ТОВ Чекає']);
    await user.click(within(table).getByRole('button', { name: /Замовник/ }));
    expect(customers(table)).toEqual(['ТОВ Чекає', 'ТОВ Готовий', 'ТОВ Вільний', 'ТОВ Бойків']);
    expect(router.state.location.search).toBe('?sort=-customer');
  });

  it('colours a row in work blue, while the term is far', async () => {
    serveBoard([
      row({
        status: 'IN_WORK',
        assignment: { engineerId: 'e1', engineerName: 'Гук Олена Василівна' },
        tu: clock({ remaining: 6 }),
      }),
    ]);
    renderApp('/');
    const table = await screen.findByRole('table', { name: 'Заяви ВТВ' });
    const [tr] = within(table).getAllByRole('row').slice(1) as [HTMLElement];
    expect(tr.className).toMatch(/inWork/);
    expect(tr).toHaveTextContent('Гук О.В.');
  });

  it('colours a row orange from 5 working days left, as the card does (2026-12-26)', async () => {
    serveBoard([row({ status: 'IN_WORK', tu: clock({ remaining: 5 }) })]);
    renderApp('/');
    const table = await screen.findByRole('table', { name: 'Заяви ВТВ' });
    const [tr] = within(table).getAllByRole('row').slice(1) as [HTMLElement];
    expect(tr.className).toMatch(/urgent/);
  });

  it('shows TU without a number «На узгодженні», the row blue (2026-12-20)', async () => {
    serveBoard([
      row({
        status: 'AGREEMENT',
        assignment: { engineerId: 'e1', engineerName: 'Гук Олена Василівна' },
        tu: clock({ remaining: 6 }),
      }),
    ]);
    renderApp('/');
    const table = await screen.findByRole('table', { name: 'Заяви ВТВ' });
    const [tr] = within(table).getAllByRole('row').slice(1) as [HTMLElement];
    expect(tr).toHaveTextContent('На узгодженні');
    expect(tr.className).toMatch(/inWork/);
    const tiles = screen.getByRole('list', { name: 'Стан заяв' });
    expect(within(tiles).getByRole('button', { name: 'На узгодженні: 1' })).toBeVisible();
  });

  it('moves a column by dragging its header and keeps the order on the server', async () => {
    const { saved } = serveBoard(ROWS, {
      ...NO_LAYOUT,
      order: ['customer', 'address'],
      updatedAt: '2026-12-18T10:00:00.000Z',
    });
    renderApp('/');
    const table = await screen.findByRole('table', { name: 'Заяви ВТВ' });
    const headers = () =>
      within(table)
        .getAllByRole('columnheader')
        .map((th) => th.textContent?.replace(/[▲▼↕]/, ''));
    // The saved order applies: «№» always first.
    await waitFor(() => expect(headers().slice(0, 3)).toEqual(['№', 'Замовник', 'Адреса']));

    const header = (name: string) =>
      within(table)
        .getAllByRole('columnheader')
        .find((th) => th.textContent?.startsWith(name))!;
    const dataTransfer = {
      setData: () => {},
      getData: () => '',
      effectAllowed: '',
      dropEffect: '',
    };
    fireEvent.dragStart(header('Статус'), { dataTransfer });
    fireEvent.dragOver(header('Адреса'), { dataTransfer });
    fireEvent.drop(header('Адреса'), { dataTransfer });

    expect(headers().slice(0, 4)).toEqual(['№', 'Замовник', 'Статус', 'Адреса']);
    await waitFor(() =>
      expect(saved.at(-1)?.order.slice(0, 4)).toEqual([
        'regNumber',
        'customer',
        'status',
        'address',
      ]),
    );
  });

  it('asks for another year’s prepared TU', async () => {
    const { years } = serveBoard();
    const { user } = renderApp('/');
    await screen.findByRole('table', { name: 'Заяви ВТВ' });
    await user.selectOptions(screen.getByLabelText('Рік'), '2025');
    expect(
      await screen.findByRole('button', { name: 'Підготовлені за 2025 рік: 1' }),
    ).toBeVisible();
    expect(years).toContain('2025');
  });

  it('opens the card by a click anywhere in the row, or Enter on it (2026-12-19)', async () => {
    serveBoard();
    const { user, router } = renderApp('/');
    const table = await screen.findByRole('table', { name: 'Заяви ВТВ' });
    // The executor is plain text: chosen in the card.
    expect(within(table).queryByRole('button', { name: /Виконавець заяви/ })).toBeNull();
    expect(within(table).queryByRole('link')).toBeNull();

    await user.click(within(table).getByRole('cell', { name: 'ТОВ Чекає' }));
    expect(router.state.location.pathname).toBe('/applications/a3');

    await router.navigate('/');
    const row = (await screen.findAllByRole('row')).find((tr) =>
      tr.textContent?.includes('ТОВ Вільний'),
    )!;
    row.focus();
    await user.keyboard('{Enter}');
    expect(router.state.location.pathname).toBe('/applications/a1');
  });

  it('shows a late TU in red: in more days than the term (2026-12-19)', async () => {
    serveBoard([
      row({
        id: 'a9',
        regNumber: '9т/26-8',
        customer: 'ТОВ Пізній',
        status: 'PREPARED',
        tu: clock({ used: 13, remaining: 0, overdueBy: 3, done: true }),
        tuDate: '2026-12-15',
      }),
    ]);
    renderApp('/');
    const table = await screen.findByRole('table', { name: 'Заяви ВТВ' });
    const late = within(table).getByText('за 13 з 10 роб. дн.');
    expect(late).toHaveAttribute('title', 'ТУ від 15.12.2026');
    expect(late.className).toMatch(/overdueDays/);
  });

  it('is an engineer’s home too: their own applications, no executor (2026-12-19)', async () => {
    const engineer = makeUser({ id: 'eng00000000000000000001', role: 'ENGINEER' });
    serveBoard(
      ROWS.filter((r) => r.assignment),
      NO_LAYOUT,
      engineer,
    );
    renderApp('/');
    // No title shown (2026-12-20), for screen readers only.
    expect(await screen.findByRole('heading', { name: 'Мої заяви' })).toHaveClass(
      'visually-hidden',
    );
    const tiles = screen.getByRole('list', { name: 'Стан заяв' });
    // No «без виконавця»: an engineer assigns nobody (2026-12-20).
    expect(within(tiles).queryByRole('button', { name: /Не розписано/ })).toBeNull();
    expect(within(tiles).getByRole('button', { name: 'Прострочено: 1' })).toBeVisible();
    const table = screen.getByRole('table', { name: 'Заяви ВТВ' });
    expect(
      within(table)
        .getAllByRole('columnheader')
        .map((th) => th.textContent?.replace(/[▲▼↕]/, '')),
    ).not.toContain('Виконавець');
    expect(screen.queryByLabelText('Виконавець')).toBeNull();
    expect(customers(table)).toEqual(['ТОВ Бойків', 'ТОВ Готовий']);
    expect(screen.getByRole('link', { name: 'Реєстр' })).toHaveAttribute('href', '/registry');
  });

  it('leaves the registry at home for everyone else', async () => {
    server.use(signedInAs(makeUser({ role: 'ADMIN' })));
    renderApp('/');
    expect(await screen.findByRole('heading', { name: 'Реєстр заяв' })).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'Дашборд ВТВ' })).toBeNull();
    expect(screen.queryByRole('link', { name: 'Реєстр' })).toBeNull();
  });
});
