import { screen, within } from '@testing-library/react';
import type { SubcontractorDto } from '@tu-registry/shared';
import { http as mock, HttpResponse } from 'msw';
import { describe, expect, it } from 'vitest';
import { chooseSetting, renderApp } from '@/test/renderApp';
import { makeUser, server, signedInAs } from '@/test/server';

const admin = makeUser({ role: 'ADMIN', department: 'ODESA' });

const ROW: SubcontractorDto = {
  id: 's1',
  name: 'ТОВ «Аккорд-Строй»',
  vatPayer: true,
  director: 'Хаджиоглов І.Л.',
  directorGenitive: 'Хаджиоглова І.Л.',
  address: 'вул. Болгарська, 80-А',
  iban: 'UA543281680000000026006178551',
  bank: 'ПАТ «МТБ БАНК»',
  mfo: '328168',
  edrpou: '39922054',
  isActive: true,
};

describe('SubcontractorsPage (2026-12-01)', () => {
  it('is reached from the settings menu; adds a subcontractor, a non-payer of VAT', async () => {
    const sent: unknown[] = [];
    server.use(
      signedInAs(admin),
      mock.get('*/api/v1/subcontractors', () =>
        HttpResponse.json([
          ROW,
          { ...ROW, id: 's2', name: 'ПП "Теплогазмонтаж"', vatPayer: false, isActive: false },
        ]),
      ),
      mock.post('*/api/v1/subcontractors', async ({ request }) => {
        sent.push(await request.json());
        return HttpResponse.json({ ...ROW, id: 's3' }, { status: 201 });
      }),
    );
    const { user, router } = renderApp('/');
    await chooseSetting(user, 'Субпідрядники');
    expect(router.state.location.pathname).toBe('/subcontractors');

    const table = await screen.findByRole('table', { name: 'Субпідрядники' });
    const [first, second] = within(table).getAllByRole('row').slice(1) as [
      HTMLElement,
      HTMLElement,
    ];
    expect(first).toHaveTextContent('Платник');
    expect(second).toHaveTextContent('Неплатник');
    expect(second).toHaveTextContent('Неактивний');

    await user.click(screen.getByRole('button', { name: 'Додати субпідрядника' }));
    const dialog = await screen.findByRole('dialog', { name: 'Новий субпідрядник' });
    await user.click(within(dialog).getByRole('button', { name: 'Додати' }));
    expect(await within(dialog).findByText('Вкажіть назву')).toBeVisible();

    await user.type(within(dialog).getByLabelText(/Назва/), 'ТОВ «Нова»');
    await user.click(within(dialog).getByLabelText('Платник ПДВ'));
    await user.type(within(dialog).getByLabelText(/^Директор\*?$/), 'Іваненко І.І.');
    await user.type(within(dialog).getByLabelText(/родовому/), 'Іваненка І.І.');
    await user.type(within(dialog).getByLabelText('Код ЄДРПОУ'), '12345678');
    await user.click(within(dialog).getByRole('button', { name: 'Додати' }));

    expect(await screen.findByText('Субпідрядника «ТОВ «Аккорд-Строй»» додано')).toBeVisible();
    expect(sent).toEqual([
      {
        name: 'ТОВ «Нова»',
        vatPayer: false,
        director: 'Іваненко І.І.',
        directorGenitive: 'Іваненка І.І.',
        address: null,
        iban: null,
        bank: null,
        mfo: null,
        edrpou: '12345678',
      },
    ]);
  });
});
