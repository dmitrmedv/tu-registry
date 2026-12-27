import type { ApplicationDto, ProcessingDto, TimelineEventDto } from '@tu-registry/shared';
import { screen, within } from '@testing-library/react';
import { http as mock, HttpResponse } from 'msw';
import { describe, expect, it } from 'vitest';
import { makeApplication, makeProcessing, makeResponse } from '@/test/fixtures';
import { addModule, renderApp } from '@/test/renderApp';
import { makeUser, server, signedInAs } from '@/test/server';

const owner = makeUser({ id: 'owner000000000000000001', role: 'VTV_HEAD' });
const APP = makeApplication({
  assignment: {
    engineerId: 'e00000000000000000000001',
    engineerName: 'Бойко Андрій',
    assignedAt: '2026-03-12T10:00:00.000Z',
    assignedBy: { id: 'head0000000000000000001', fullName: 'Гук Олена' },
  },
});

const event = (overrides: Partial<TimelineEventDto>): TimelineEventDto => ({
  type: 'RESPONSE',
  date: '2026-03-16',
  month: null,
  overdueReason: null,
  number: null,
  person: null,
  documentId: null,
  scanName: null,
  workingDays: 0,
  norm: null,
  overdueBy: 0,
  sinceDocumentsReceived: null,
  cancelled: false,
  ...overrides,
});

/** The card; `processing` answers GET …/processing; returns how many times it was asked. */
function openCard(processing: ProcessingDto, app: ApplicationDto = APP, user = owner) {
  const asked = { count: 0 };
  server.use(
    signedInAs(user),
    mock.get('*/api/v1/engineers', () => HttpResponse.json([])),
    mock.get(`*/api/v1/applications/${app.id}`, () => HttpResponse.json(app)),
    mock.get(`*/api/v1/applications/${app.id}/processing`, () => {
      asked.count += 1;
      return HttpResponse.json(processing);
    }),
    mock.get(`*/api/v1/applications/${app.id}/history`, () => HttpResponse.json([])),
    mock.get(`*/api/v1/applications/${app.id}/responses`, () => HttpResponse.json([])),
    mock.get(`*/api/v1/applications/${app.id}/technical-conditions`, () => HttpResponse.json([])),
    mock.get(`*/api/v1/applications/${app.id}/contracts`, () => HttpResponse.json([])),
    mock.get('*/api/v1/engineers', () => HttpResponse.json([])),
  );
  return { ...renderApp(`/applications/${app.id}`), asked };
}

const section = () => screen.findByRole('region', { name: 'Історія опрацювання' });

describe('processing in the application card', () => {
  it('shows no stage next to the number: the timeline and the tabs tell it', async () => {
    openCard(makeProcessing(), makeApplication({ stage: 'RESPONDED' }));
    const heading = await screen.findByRole('heading', { name: 'Заява 14т/26-8' });
    expect(heading.parentElement).not.toHaveTextContent('Відповідь надана');
  });

  it('marks an annulled application next to its number', async () => {
    openCard(makeProcessing(), makeApplication({ status: 'ANNULLED', stage: 'RESPONDED' }));
    const heading = await screen.findByRole('heading', { name: 'Заява 14т/26-8' });
    expect(heading.parentElement).toHaveTextContent('Анульовано');
    expect(heading.parentElement).not.toHaveTextContent('Відповідь надана');
  });

  it('shows no deadline figures: the timeline only', async () => {
    openCard(makeProcessing());
    await within(await section()).findByRole('listitem', { name: /^Заява/ });
    expect(screen.queryByRole('list', { name: 'Строки опрацювання' })).toBeNull();
    expect(await section()).not.toHaveTextContent('робоч');
  });

  const withTu = (overrides: Partial<ProcessingDto['deadlines']['tu']>) =>
    makeProcessing({
      deadlines: {
        ...makeProcessing().deadlines,
        tu: { ...makeProcessing().deadlines.tu, ...overrides },
      },
    });

  // In the card's title, on its right (mock-up of 2026-12-19).
  const header = async () =>
    (await screen.findByRole('heading', { level: 1 })).closest('header') as HTMLElement;

  const state = async () => within(await header()).findByRole('group', { name: 'Стан заяви' });

  it('always tells the state and the TU term in the title (2026-12-26)', async () => {
    openCard({ ...withTu({}), status: 'IN_WORK' });
    expect(await state()).toHaveTextContent(
      'ТУ в розробціСтрок до 26.03.2026Залишилось 10 роб. дн.',
    );
  });

  it('names the last day of the term', async () => {
    openCard({ ...withTu({ used: 10, remaining: 0 }), status: 'AGREEMENT' });
    expect(await state()).toHaveTextContent(
      'ТУ на узгодженніСтрок до 26.03.2026Сьогодні останній день',
    );
  });

  it('tells that the TU term has passed', async () => {
    openCard({ ...withTu({ used: 11, remaining: -1, overdueBy: 1 }), status: 'OVERDUE' });
    expect(await state()).toHaveTextContent(
      'ТУ простроченоСтрок був до 26.03.2026Прострочено на 1 роб. дн.',
    );
  });

  it('tells that the term is paused while the customer’s documents are awaited', async () => {
    openCard({
      ...withTu({ used: 4, remaining: 6, paused: true, dueDate: null }),
      status: 'CLARIFICATION',
    });
    expect((await state()).textContent).toBe('Уточнення данихРозробка ТУ призупинена');
    expect(await state()).toHaveAttribute(
      'title',
      'Видачу ТУ призупинено, доки замовник не надасть уточнюючі дані',
    );
  });

  it('tells the days lost before the pause as such (2026-12-26)', async () => {
    openCard({
      ...withTu({ used: 253, remaining: -243, overdueBy: 243, paused: true, dueDate: null }),
      status: 'CLARIFICATION',
    });
    expect((await state()).textContent).toBe(
      'Уточнення данихРозробка ТУ призупиненаПрострочено до паузи: 243 дн.',
    );
  });

  it.each([
    ['nobody has it', 'UNASSIGNED', { remaining: 10 }, null],
    ['in work', 'IN_WORK', { remaining: 6 }, 'inWork'],
    ['the term is near', 'IN_WORK', { remaining: 5 }, 'urgent'],
    ['the term is near, unassigned', 'UNASSIGNED', { remaining: 5 }, 'urgent'],
    ['paused, however little is left', 'CLARIFICATION', { remaining: 2, paused: true }, 'paused'],
    ['overdue', 'OVERDUE', { remaining: -1, overdueBy: 1 }, 'overdue'],
    ['the TU prepared', 'TU_PREPARED', { done: true }, 'prepared'],
  ] as const)('colours the state: %s', async (_name, status, tu, tone) => {
    openCard({ ...withTu(tu), status });
    const { className } = await state();
    const tones = ['inWork', 'urgent', 'paused', 'overdue', 'prepared'];
    expect(tones.filter((item) => className.includes(item))).toEqual(tone ? [tone] : []);
  });

  it('names only the stage once the TU are prepared', async () => {
    openCard({ ...withTu({ done: true }), status: 'BILL_ISSUED' });
    expect((await state()).textContent).toBe('Рахунок виставлено');
  });

  const READY = {
    contractId: 'contract0000000000000001',
    contractVersion: 3,
    withInvoice: true,
    earliest: '2026-03-10',
    date: null,
    email: null,
  };
  const prepared = (handover: ProcessingDto['handover']) => ({
    ...withTu({ done: true }),
    status: 'TU_PREPARED' as const,
    handover,
  });

  it('lets the registrar mark the contract and the invoice as handed over (2026-12-27)', async () => {
    const app = makeApplication({ email: 'main@example.com' });
    const registrar = makeUser({ role: 'USER' });
    const { user } = openCard(prepared(READY), app, registrar);
    const sent: unknown[] = [];
    server.use(
      mock.put(
        `*/api/v1/applications/${app.id}/contracts/${READY.contractId}/handover`,
        async ({ request }) => {
          sent.push(await request.json());
          server.use(
            mock.get(`*/api/v1/applications/${app.id}/processing`, () =>
              HttpResponse.json(prepared({ ...READY, date: '2026-03-12' })),
            ),
          );
          return HttpResponse.json({});
        },
      ),
    );
    expect(await state()).toHaveTextContent('Договір і рахунок готові до передачі');
    await user.click(within(await state()).getByRole('button', { name: 'Передано замовнику' }));
    const dialog = screen.getByRole('dialog', { name: 'Передано замовнику на ознайомлення' });
    expect(within(dialog).getByLabelText('Адреса')).toHaveValue('main@example.com');
    await user.clear(within(dialog).getByLabelText('Дата передачі'));
    await user.type(within(dialog).getByLabelText('Дата передачі'), '2026-03-12');
    await user.click(within(dialog).getByRole('radio', { name: 'Отримано особисто' }));
    await user.click(within(dialog).getByRole('button', { name: 'Зберегти' }));

    expect(
      await within(await state()).findByRole('button', { name: 'Змінити відмітку про передачу' }),
    ).toBeVisible();
    expect(await state()).toHaveTextContent('Передано замовнику на ознайомлення 12.03.2026');
    expect(sent).toEqual([{ version: 3, handover: { date: '2026-03-12', email: null } }]);
  });

  it('only tells an engineer about the handover', async () => {
    const engineer = makeUser({ role: 'ENGINEER' });
    openCard(prepared({ ...READY, withInvoice: false }), APP, engineer);
    expect((await state()).textContent).toBe('ТУ підготовленіДоговір готовий до передачі');
    expect(within(await state()).queryByRole('button')).toBeNull();
  });

  it('shows no term for an application from before the terms were tracked', async () => {
    const processing = makeProcessing({ status: 'IN_WORK' });
    openCard({ ...processing, deadlines: { ...processing.deadlines, tracked: false } });
    expect((await state()).textContent).toBe('ТУ в розробці');
  });

  it('lays out the timeline as the server orders it, cancelled documents struck', async () => {
    openCard(
      makeProcessing({
        events: [
          ...makeProcessing().events,
          event({
            number: '125',
            date: '2026-03-16',
            person: 'Бойко Андрій',
            documentId: 'resp0000000000000000001',
            workingDays: 2,
            norm: 5,
          }),
          event({ number: 'помилкова', cancelled: true, workingDays: 2, norm: 5, overdueBy: 0 }),
          event({ type: 'DOCUMENTS_RECEIVED', date: '2026-03-18', workingDays: 4 }),
          event({
            type: 'TECHNICAL_CONDITIONS',
            number: '32',
            date: '2026-03-27',
            person: 'Бойко Андрій',
            workingDays: 11,
            norm: 10,
            overdueBy: 1,
            sinceDocumentsReceived: 7,
          }),
          event({ type: 'CONTRACT', number: '125-8', date: '2026-03-30', workingDays: 12 }),
          event({ type: 'CONTRACT_SIGNED', number: '125-8', date: '2026-04-02', workingDays: 15 }),
        ],
      }),
    );

    const items = await within(await section()).findAllByRole('listitem', {
      name: /, \d\d\.\d\d\.\d{4}$/,
    });
    expect(items.map((item) => item.getAttribute('aria-label'))).toEqual([
      'Заява № 14т/26-8, 12.03.2026',
      'Відповідь № 125, 16.03.2026',
      'Відповідь № помилкова, 16.03.2026',
      'Уточнення, 18.03.2026',
      'Технічні умови № 32, 27.03.2026',
      'Договір № 125-8, 30.03.2026',
      'Договір укладено № 125-8, 02.04.2026',
    ]);
    // A document and its date per line, nothing else.
    expect(items[0]).toHaveTextContent(/^Заява № 14т\/26-8 від 12\.03\.2026$/);
    expect(items[1]).toHaveTextContent(/^Відповідь № 125 від 16\.03\.2026$/);
    expect(items[2]).toHaveTextContent('скасовано');
    expect(items[4]).toHaveTextContent(/^Технічні умови № 32 від 27\.03\.2026$/);
  });

  it('refreshes the stage and the timeline after a document is added', async () => {
    const { user, asked } = openCard(makeProcessing());
    server.use(
      mock.post(`*/api/v1/applications/${APP.id}/responses`, () =>
        HttpResponse.json(makeResponse(), { status: 201 }),
      ),
    );
    await section();
    const before = asked.count;

    await addModule(user, 'Відповідь');
    const dialog = screen.getByRole('dialog', { name: 'Нова відповідь' });
    await user.type(within(dialog).getByLabelText('Перелік зауважень'), 'Уточнити площу');
    await user.click(within(dialog).getByRole('button', { name: 'Додати' }));

    expect(await screen.findByText('Відповідь № 125 додано')).toBeVisible();
    await expect.poll(() => asked.count).toBeGreaterThan(before);
  });

  it('opens the tab of an event from its title', async () => {
    const { user } = openCard(
      makeProcessing({
        events: [
          ...makeProcessing().events,
          event({ number: '125', documentId: 'resp0000000000000000001' }),
        ],
      }),
    );
    server.use(
      mock.get(`*/api/v1/applications/${APP.id}/responses`, () =>
        HttpResponse.json([makeResponse()]),
      ),
    );

    const timeline = await section();
    await user.click(
      await within(timeline).findByRole('button', { name: 'Відповідь № 125 від 16.03.2026' }),
    );
    expect(await screen.findByRole('tab', { name: 'Відповідь' })).toHaveAttribute(
      'aria-selected',
      'true',
    );
    expect(screen.getByRole('tabpanel', { name: 'Відповідь' })).toBeVisible();

    await user.click(within(timeline).getByRole('button', { name: /^Заява № 14т\/26-8/ }));
    expect(screen.getByRole('tab', { name: 'Заява' })).toHaveAttribute('aria-selected', 'true');
  });
});
