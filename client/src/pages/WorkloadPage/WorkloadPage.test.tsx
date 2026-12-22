import type { DeadlineDto, WorkloadDto } from '@tu-registry/shared';
import { cleanup, screen, within } from '@testing-library/react';
import { http as mock, HttpResponse } from 'msw';
import { describe, expect, it } from 'vitest';
import { renderApp } from '@/test/renderApp';
import { makeUser, server, signedInAs } from '@/test/server';

const clock = (overrides: Partial<DeadlineDto>): DeadlineDto => ({
  norm: 10,
  used: 0,
  remaining: 10,
  dueDate: '2026-11-16',
  overdueBy: 0,
  done: false,
  paused: false,
  ...overrides,
});
const counts = {
  inWork: 3,
  unassigned: 2,
  paused: 1,
  overdue: 1,
  dueSoon: 1,
  preparedThisMonth: 4,
};
const WORKLOAD: WorkloadDto = {
  counts,
  byEngineer: [
    {
      engineerId: 'e00000000000000000000001',
      engineerName: 'Бойко Андрій',
      ...counts,
      inWork: 1,
      unassigned: 0,
    },
  ],
  items: [
    {
      id: 'a00000000000000000000001',
      regNumber: '1т/26-8',
      regDate: '2026-11-02',
      department: 'ODESA',
      customer: 'ТОВ Прострочена',
      stage: 'REGISTERED',
      assigneeName: 'Бойко Андрій',
      tu: clock({ used: 11, remaining: -1, overdueBy: 1 }),
      warning: null,
    },
    {
      id: 'a00000000000000000000002',
      regNumber: '2т/26-8',
      regDate: '2026-11-02',
      department: 'ODESA',
      customer: 'ТОВ Чекає',
      stage: 'RESPONDED',
      assigneeName: null,
      tu: clock({ used: 2, remaining: 8, dueDate: null, paused: true }),
      warning: null,
    },
    {
      id: 'a00000000000000000000003',
      regNumber: '3т/26-8',
      regDate: '2026-11-02',
      department: 'ODESA',
      customer: 'ТОВ Останній',
      stage: 'REGISTERED',
      assigneeName: null,
      tu: clock({ used: 10, remaining: 0 }),
      warning: 1,
    },
  ],
};

function open(role: 'ADMIN' | 'VTV_HEAD' | 'ENGINEER') {
  server.use(
    signedInAs(makeUser({ id: 'u00000000000000000000001', role })),
    mock.get('*/api/v1/applications/workload', () => HttpResponse.json(WORKLOAD)),
  );
  return renderApp('/workload');
}

describe('the ВТВ trackers (2026-12-19)', () => {
  it('shows an admin the figures, the engineers and the deadlines', async () => {
    open('ADMIN');
    expect(await screen.findByRole('heading', { name: 'Трекери' })).toBeVisible();
    // Stage 5: the number of warnings by the link (1 due soon + 1 overdue).
    expect(screen.getByRole('link', { name: 'Трекери, попереджень: 2' })).toHaveAttribute(
      'href',
      '/workload',
    );
    const warnings = screen.getByRole('heading', { name: 'Попередження' }).parentElement!;
    expect(warnings).toHaveTextContent(
      '1т/26-8 ТОВ Прострочена, Бойко Андрій: строк видачі ТУ минув, прострочено на 1 роб. дн.',
    );
    expect(warnings).toHaveTextContent(
      '3т/26-8 ТОВ Останній, виконавця не призначено: Сьогодні останній день строку видачі ТУ (до 16.11.2026)',
    );
    expect(warnings).not.toHaveTextContent('ТОВ Чекає');
    const tiles = screen.getByRole('list', { name: 'Показники' });
    expect(within(tiles).getByRole('listitem', { name: 'В роботі: 3' })).toBeVisible();
    expect(within(tiles).getByRole('link', { name: /Не розподілено/ })).toHaveAttribute(
      'href',
      '/registry?assignee=none',
    );
    expect(within(tiles).getByRole('listitem', { name: 'Прострочено: 1' })).toBeVisible();

    const engineers = screen.getByRole('table', { name: 'За виконавцями' });
    expect(within(engineers).getByRole('rowheader', { name: 'Бойко Андрій' })).toBeVisible();

    const rows = within(screen.getByRole('table', { name: 'Строки ТУ' })).getAllByRole('row');
    expect(rows[1]).toHaveTextContent('1т/26-8ТОВ ПростроченаБойко Андрій');
    expect(rows[1]).toHaveTextContent('16.11.2026прострочено на 1 роб. дн.');
    expect(rows[2]).toHaveTextContent('Не призначено');
    expect(rows[2]).toHaveTextContent('—призупинено');
  });

  it('is not for the ВТВ’s head or engineers: they have their dashboard (2026-12-19)', async () => {
    for (const role of ['VTV_HEAD', 'ENGINEER'] as const) {
      open(role);
      expect(await screen.findByRole('heading', { name: 'Недостатньо прав' })).toBeVisible();
      expect(screen.queryByRole('link', { name: /Трекери/ })).toBeNull();
      cleanup();
    }
  });

  it('offers no trackers link to a registrar', async () => {
    server.use(
      signedInAs(makeUser({ role: 'USER' })),
      mock.get('*/api/v1/applications/workload', () => HttpResponse.json(WORKLOAD)),
    );
    renderApp('/workload');
    expect(await screen.findByRole('link', { name: 'На головну' })).toBeVisible();
    expect(screen.queryByRole('link', { name: /Трекери/ })).toBeNull();
  });
});
