import { screen, within } from '@testing-library/react';
import { http as mock, HttpResponse } from 'msw';
import { describe, expect, it } from 'vitest';
import { chooseSetting, renderApp } from '@/test/renderApp';
import { makeUser, server, signedInAs } from '@/test/server';

const admin = makeUser({ role: 'ADMIN', department: 'ODESA' });

describe('SupervisorsPage (2026-12-02)', () => {
  it('is reached from the settings menu; an organization, then its people', async () => {
    const sent: unknown[] = [];
    const organizations = [
      {
        id: '5d0000000000000000000001',
        name: 'Служба врізок та підключень',
        shortName: 'СВП',
        isActive: true,
      },
    ];
    server.use(
      signedInAs(admin),
      mock.get('*/api/v1/installation-organizations', () => HttpResponse.json(organizations)),
      mock.post('*/api/v1/installation-organizations', async ({ request }) => {
        const body = (await request.json()) as { name: string; shortName: string };
        sent.push(body);
        const created = { id: '5d0000000000000000000002', ...body, isActive: true };
        organizations.push(created);
        return HttpResponse.json(created, { status: 201 });
      }),
      mock.get('*/api/v1/supervisors', () =>
        HttpResponse.json([
          {
            id: 'p1',
            organizationId: '5d0000000000000000000001',
            fullName: 'Людковський В.О.',
            isActive: true,
          },
          {
            id: 'p2',
            organizationId: '5d0000000000000000000001',
            fullName: 'Тімофєєв С.О.',
            isActive: false,
          },
        ]),
      ),
      mock.post('*/api/v1/supervisors', async ({ request }) => {
        sent.push(await request.json());
        return HttpResponse.json(
          {
            id: 'p3',
            organizationId: '5d0000000000000000000002',
            fullName: 'Іваненко І.І.',
            isActive: true,
          },
          { status: 201 },
        );
      }),
    );
    const { user, router } = renderApp('/');
    await chooseSetting(user, 'Відповідальні за монтаж');
    expect(router.state.location.pathname).toBe('/supervisors');

    const table = await screen.findByRole('table', { name: 'Відповідальні особи: СВП' });
    const rows = within(table).getAllByRole('row').slice(1);
    expect(rows[1]).toHaveTextContent('Неактивна');

    await user.click(screen.getByRole('button', { name: 'Додати монтажну організацію' }));
    const organizationDialog = await screen.findByRole('dialog', {
      name: 'Нова монтажна організація',
    });
    await user.type(within(organizationDialog).getByLabelText(/^Назва/), 'Монтажна дільниця');
    await user.type(within(organizationDialog).getByLabelText(/Скорочена назва/), 'МД');
    await user.click(within(organizationDialog).getByRole('button', { name: 'Додати' }));
    expect(await screen.findByText('МД: додано')).toBeVisible();

    const md = await screen.findByRole('region', { name: 'МД — Монтажна дільниця' });
    expect(md).toHaveTextContent('Відповідальних осіб ще не додано.');
    await user.click(within(md).getByRole('button', { name: 'Додати відповідальну особу' }));
    const dialog = await screen.findByRole('dialog', { name: 'Нова відповідальна особа: МД' });
    await user.click(within(dialog).getByRole('button', { name: 'Додати' }));
    expect(await within(dialog).findByText('Вкажіть ПІБ')).toBeVisible();
    await user.type(within(dialog).getByLabelText(/ПІБ/), 'Іваненко І.І.');
    await user.click(within(dialog).getByRole('button', { name: 'Додати' }));
    expect(await screen.findByText('Іваненко І.І.: додано')).toBeVisible();
    expect(sent).toEqual([
      { name: 'Монтажна дільниця', shortName: 'МД' },
      { organizationId: '5d0000000000000000000002', fullName: 'Іваненко І.І.' },
    ]);
  });
});
