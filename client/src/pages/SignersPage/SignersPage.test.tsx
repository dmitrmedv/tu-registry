import { screen, within } from '@testing-library/react';
import type { SignerDto } from '@tu-registry/shared';
import { http as mock, HttpResponse } from 'msw';
import { describe, expect, it } from 'vitest';
import { chooseSetting, renderApp } from '@/test/renderApp';
import { makeUser, server, signedInAs } from '@/test/server';

const ROW: SignerDto = {
  id: '5a0000000000000000000001',
  department: 'ODESA',
  person: 'технічного директора Ладиги М.В.',
  basis: 'довіреності №188 від «25» грудня 2025 року',
  position: 'Технічний директор\nАТ «Одесагаз»',
  name: 'М.В. Ладига',
  city: 'м. Одеса',
  documents: ['AGREEMENT', 'SUBCONTRACT'],
  defaultFor: ['AGREEMENT'],
  isActive: true,
};

describe('SignersPage (2026-12-01)', () => {
  it('lets a responsible user add a signer of their own department', async () => {
    const sent: unknown[] = [];
    server.use(
      signedInAs(makeUser({ role: 'USER', department: 'ODESA', canManageSigners: true })),
      mock.get('*/api/v1/signers', () => HttpResponse.json([ROW])),
      mock.post('*/api/v1/signers', async ({ request }) => {
        sent.push(await request.json());
        return HttpResponse.json({ ...ROW, id: '5a0000000000000000000002' }, { status: 201 });
      }),
    );
    const { user, router } = renderApp('/');
    await chooseSetting(user, 'Підписанти');
    expect(router.state.location.pathname).toBe('/signers');

    const table = await screen.findByRole('table', { name: 'Підписанти Генпідрядника' });
    // Their own department only: no column for it.
    expect(within(table).queryByRole('columnheader', { name: 'Управління' })).toBeNull();
    expect(table).toHaveTextContent('М.В. Ладига');

    await user.click(screen.getByRole('button', { name: 'Додати підписанта' }));
    const dialog = await screen.findByRole('dialog', { name: 'Новий підписант' });
    expect(dialog).toHaveTextContent('Управління: Одеське');
    await user.click(within(dialog).getByRole('button', { name: 'Додати' }));
    expect(await within(dialog).findByText('Вкажіть, в особі кого')).toBeVisible();

    await user.type(within(dialog).getByLabelText(/^В особі/), 'начальника Іваненка І.І.');
    await user.type(within(dialog).getByLabelText('Що діє на підставі'), 'наказу № 5');
    await user.type(within(dialog).getByLabelText('Підпис (ініціали, прізвище)'), 'І.І. Іваненко');
    const defaults = within(within(dialog).getByRole('group', { name: 'За замовчуванням для' }));
    await user.click(defaults.getByLabelText('Договори субпідряду'));
    await user.click(within(dialog).getByRole('button', { name: 'Додати' }));

    expect(await screen.findByText('Підписанта «М.В. Ладига» додано')).toBeVisible();
    expect(sent).toEqual([
      {
        department: 'ODESA',
        person: 'начальника Іваненка І.І.',
        basis: 'наказу № 5',
        position: null,
        name: 'І.І. Іваненко',
        city: null,
        documents: ['AGREEMENT', 'SUBCONTRACT'],
        defaultFor: ['SUBCONTRACT'],
      },
    ]);
  });

  it('is not offered to a user without the permission', async () => {
    server.use(signedInAs(makeUser({ role: 'USER', department: 'ODESA' })));
    const { user } = renderApp('/');
    await user.click(await screen.findByRole('button', { name: /^Налаштування/ }));
    expect(screen.queryByRole('menuitem', { name: 'Підписанти' })).toBeNull();
  });
});
