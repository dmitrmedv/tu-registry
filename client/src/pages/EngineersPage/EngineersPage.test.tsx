import { screen, within } from '@testing-library/react';
import type { EngineerDto } from '@tu-registry/shared';
import { http as mock, HttpResponse } from 'msw';
import { describe, expect, it, vi } from 'vitest';
import { chooseSetting, renderApp } from '@/test/renderApp';
import { apiError, makeUser, server, signedInAs } from '@/test/server';

const admin = makeUser({ role: 'ADMIN', department: 'ODESA' });

const engineer = (overrides: Partial<EngineerDto> = {}): EngineerDto => ({
  id: 'e1',
  fullName: 'Бойко Андрій',
  department: 'ODESA',
  isActive: true,
  user: null,
  ...overrides,
});

/** Answers GET /engineers with `rows`, filtered like the server does; records the queries. */
function engineersApi(rows: EngineerDto[]) {
  const queries: string[] = [];
  server.use(
    mock.get('*/api/v1/engineers', ({ request }) => {
      const department = new URL(request.url).searchParams.get('department');
      queries.push(department ?? '');
      return HttpResponse.json(rows.filter((row) => !department || row.department === department));
    }),
  );
  return queries;
}

describe('EngineersPage', () => {
  it('is reached from the settings menu and lists engineers of every department', async () => {
    server.use(signedInAs(admin));
    engineersApi([
      engineer(),
      engineer({ id: 'e2', fullName: 'Ткач Ярослав', department: 'RENI', isActive: false }),
    ]);
    const { user, router } = renderApp('/');
    await chooseSetting(user, 'Інженери');
    expect(router.state.location.pathname).toBe('/engineers');

    const table = await screen.findByRole('table', { name: 'Інженери' });
    const [odesa, reni] = within(table).getAllByRole('row').slice(1) as [HTMLElement, HTMLElement];
    expect(odesa).toHaveTextContent('Одеське');
    expect(reni).toHaveTextContent('Ренійське');
    expect(reni).toHaveTextContent('Неактивний');
    expect(within(reni).getByRole('button', { name: 'Активувати: Ткач Ярослав' })).toBeVisible();
  });

  it('lets the head of the ВТВ add, link and deactivate engineers (2026-12-19)', async () => {
    server.use(signedInAs(makeUser({ role: 'VTV_HEAD', department: 'RENI' })));
    engineersApi([engineer()]);
    let usersAsked = false;
    const patched: unknown[] = [];
    server.use(
      // The users' list stays the admin's: the dialog asks the narrow one.
      mock.get('*/api/v1/users', () => {
        usersAsked = true;
        return HttpResponse.json([]);
      }),
      mock.get('*/api/v1/engineers/linkable-users', () =>
        HttpResponse.json([
          makeUser({ id: 'u-boiko', fullName: 'Бойко Андрій', login: 'boiko', role: 'ENGINEER' }),
        ]),
      ),
      mock.post('*/api/v1/engineers', async ({ request }) => {
        const body = (await request.json()) as { fullName: string; department: string };
        return HttpResponse.json(engineer({ id: 'e2', ...body }), { status: 201 });
      }),
      mock.patch('*/api/v1/engineers/:id', async ({ request }) => {
        patched.push(await request.json());
        return HttpResponse.json(engineer({ isActive: false }));
      }),
    );
    const { user, router } = renderApp('/');
    await chooseSetting(user, 'Інженери');
    expect(router.state.location.pathname).toBe('/engineers');

    await user.click(await screen.findByRole('button', { name: 'Додати інженера' }));
    const dialog = screen.getByRole('dialog', { name: 'Новий інженер' });
    await user.type(within(dialog).getByLabelText('ПІБ'), 'Ткач Ярослав');
    await user.click(within(dialog).getByRole('button', { name: 'Додати' }));
    expect(await screen.findByText('Інженера «Ткач Ярослав» додано')).toBeVisible();

    await user.click(screen.getByRole('button', { name: 'Редагувати: Бойко Андрій' }));
    const edit = screen.getByRole('dialog', { name: 'Редагування: Бойко Андрій' });
    await within(edit).findByRole('option', { name: 'Бойко А. (boiko)' });
    await user.click(within(edit).getByRole('button', { name: 'Закрити' }));

    await user.click(screen.getByRole('button', { name: 'Деактивувати: Бойко Андрій' }));
    await user.click(
      within(screen.getByRole('dialog')).getByRole('button', { name: 'Деактивувати' }),
    );
    await vi.waitFor(() => expect(patched).toEqual([{ isActive: false }]));
    expect(usersAsked).toBe(false);
  });

  it('filters by department through the URL', async () => {
    server.use(signedInAs(admin));
    const queries = engineersApi([engineer(), engineer({ id: 'e2', department: 'RENI' })]);
    const { user, router } = renderApp('/engineers');

    await screen.findByRole('table', { name: 'Інженери' });
    await user.selectOptions(screen.getByLabelText('Управління'), 'Ренійське');

    expect(router.state.location.search).toBe('?department=RENI');
    expect(await screen.findAllByRole('row')).toHaveLength(2);
    expect(queries).toContain('RENI');
  });

  it('adds an engineer to the filtered department and shows a taken name by the field', async () => {
    server.use(signedInAs(admin));
    engineersApi([]);
    const sent: unknown[] = [];
    server.use(
      mock.post('*/api/v1/engineers', async ({ request }) => {
        const body = (await request.json()) as { fullName: string };
        sent.push(body);
        if (sent.length === 1) {
          return HttpResponse.json(
            {
              error: {
                code: 'CONFLICT',
                message: 'Інженер з таким ПІБ в управлінні вже є',
                details: { fieldErrors: { fullName: ['Інженер з таким ПІБ в управлінні вже є'] } },
              },
            },
            { status: 409 },
          );
        }
        return HttpResponse.json(engineer({ fullName: body.fullName, department: 'RENI' }), {
          status: 201,
        });
      }),
    );
    const { user } = renderApp('/engineers?department=RENI');

    expect(await screen.findByText('Інженерів ще не додано.')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Додати інженера' }));
    const dialog = screen.getByRole('dialog', { name: 'Новий інженер' });
    expect(await within(dialog).findByLabelText('Управління')).toHaveValue('RENI');
    await user.type(within(dialog).getByLabelText('ПІБ'), 'Бойко Андрій');
    await user.click(within(dialog).getByRole('button', { name: 'Додати' }));

    expect(await within(dialog).findByText('Інженер з таким ПІБ в управлінні вже є')).toBeVisible();
    await user.type(within(dialog).getByLabelText('ПІБ'), ' Петрович');
    await user.click(within(dialog).getByRole('button', { name: 'Додати' }));

    expect(await screen.findByText('Інженера «Бойко Андрій Петрович» додано')).toBeVisible();
    expect(sent).toEqual([
      { fullName: 'Бойко Андрій', department: 'RENI' },
      { fullName: 'Бойко Андрій Петрович', department: 'RENI' },
    ]);
  });

  it('renames without offering to change the department', async () => {
    server.use(signedInAs(admin));
    engineersApi([engineer()]);
    const sent: unknown[] = [];
    server.use(
      mock.patch('*/api/v1/engineers/e1', async ({ request }) => {
        sent.push(await request.json());
        return HttpResponse.json(engineer({ fullName: 'Бойко Андрій Петрович' }));
      }),
    );
    const { user } = renderApp('/engineers');

    await user.click(await screen.findByRole('button', { name: 'Редагувати: Бойко Андрій' }));
    const dialog = screen.getByRole('dialog', { name: 'Редагування: Бойко Андрій' });
    expect(within(dialog).queryByLabelText('Управління')).toBeNull();
    expect(dialog).toHaveTextContent('Управління: Одеське');
    await user.type(within(dialog).getByLabelText('ПІБ'), ' Петрович');
    await user.click(within(dialog).getByRole('button', { name: 'Зберегти' }));

    expect(await screen.findByText('Інженера «Бойко Андрій Петрович» збережено')).toBeVisible();
    expect(sent).toEqual([{ fullName: 'Бойко Андрій Петрович' }]);
  });

  it('links the user who signs in as the engineer (2026-12-19)', async () => {
    server.use(signedInAs(admin));
    engineersApi([engineer()]);
    const boiko = makeUser({
      id: 'u-boiko',
      fullName: 'Бойко А.',
      login: 'boiko',
      role: 'ENGINEER',
    });
    const reni = makeUser({ id: 'u-reni', login: 'reni', role: 'ENGINEER', department: 'RENI' });
    const head = makeUser({ id: 'u-head', fullName: 'Шеф ВТВ', login: 'head', role: 'VTV_HEAD' });
    const sent: unknown[] = [];
    server.use(
      // ВТВ engineers and heads only, as the server lists them (2026-12-19).
      mock.get('*/api/v1/engineers/linkable-users', () => HttpResponse.json([boiko, reni, head])),
      mock.patch('*/api/v1/engineers/e1', async ({ request }) => {
        sent.push(await request.json());
        return HttpResponse.json(engineer({ user: { id: 'u-boiko', fullName: 'Бойко А.' } }));
      }),
    );
    const { user } = renderApp('/engineers');

    await user.click(await screen.findByRole('button', { name: 'Редагувати: Бойко Андрій' }));
    const dialog = screen.getByRole('dialog', { name: 'Редагування: Бойко Андрій' });
    const select = await within(dialog).findByLabelText('Користувач');
    await within(dialog).findByRole('option', { name: 'Бойко А. (boiko)' });
    // Engineers of this department and VTV heads only.
    expect(
      within(select)
        .getAllByRole('option')
        .map((option) => option.textContent),
    ).toEqual(['Не привʼязано', 'Бойко А. (boiko)', 'Шеф В. (head)']);
    await user.selectOptions(select, 'Бойко А. (boiko)');
    await user.click(within(dialog).getByRole('button', { name: 'Зберегти' }));

    expect(await screen.findByText('Інженера «Бойко Андрій» збережено')).toBeVisible();
    expect(sent).toEqual([{ fullName: 'Бойко Андрій', userId: 'u-boiko' }]);
  });

  it('deactivates after a confirmation and shows a refusal in the dialog', async () => {
    server.use(signedInAs(admin));
    engineersApi([engineer()]);
    const sent: unknown[] = [];
    server.use(
      mock.patch('*/api/v1/engineers/e1', async ({ request }) => {
        sent.push(await request.json());
        return sent.length === 1
          ? apiError(500, 'INTERNAL', 'Сервер недоступний')
          : HttpResponse.json(engineer({ isActive: false }));
      }),
    );
    const { user } = renderApp('/engineers');

    await user.click(await screen.findByRole('button', { name: 'Деактивувати: Бойко Андрій' }));
    const dialog = screen.getByRole('dialog', { name: 'Деактивувати інженера «Бойко Андрій»?' });
    await user.click(within(dialog).getByRole('button', { name: 'Деактивувати' }));
    // A notification; the dialog stays open for another try.
    expect(await screen.findByText('Сервер недоступний')).toBeVisible();
    expect(dialog).toBeVisible();
    await user.click(within(dialog).getByRole('button', { name: 'Деактивувати' }));

    expect(await screen.findByText('Інженера «Бойко Андрій» деактивовано')).toBeVisible();
    expect(sent).toEqual([{ isActive: false }, { isActive: false }]);
  });
});
