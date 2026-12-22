import { screen, within } from '@testing-library/react';
import type { PriceProtocolDto } from '@tu-registry/shared';
import { http as mock, HttpResponse } from 'msw';
import { describe, expect, it } from 'vitest';
import { chooseSetting, renderApp } from '@/test/renderApp';
import { makeUser, server, signedInAs } from '@/test/server';

const admin = makeUser({ role: 'ADMIN', department: 'ODESA' });

const LATEST: PriceProtocolDto = {
  id: 'p1',
  number: '20',
  approvedDate: '2025-05-26',
  usedBy: 3,
  version: 1,
  items: [
    { id: 'i1', code: '1.2', name: 'Приєднання житлового будинку', price: 2732.64 },
    { id: 'i2', code: '1.7', name: 'Реконструкція мереж', price: 1418.21 },
  ],
};

describe('PriceProtocolsPage (2026-12-21)', () => {
  it('is reached from the settings menu; a recount starts as a copy of the latest', async () => {
    const created: unknown[] = [];
    server.use(
      signedInAs(admin),
      mock.get('*/api/v1/price-protocols', () =>
        HttpResponse.json([
          { ...LATEST, id: 'p2', approvedDate: '2099-01-01', usedBy: 0 },
          LATEST,
          { ...LATEST, id: 'p0', approvedDate: '2024-01-10' },
        ]),
      ),
      mock.post('*/api/v1/price-protocols', async ({ request }) => {
        created.push(await request.json());
        return HttpResponse.json(
          { ...LATEST, id: 'p3', approvedDate: '2026-12-01' },
          { status: 201 },
        );
      }),
    );
    const { user, router } = renderApp('/');
    await chooseSetting(user, 'Протокол цін');
    expect(router.state.location.pathname).toBe('/price-protocols');

    const table = await screen.findByRole('table', { name: 'Протоколи цін' });
    const [ahead, inForce, past] = within(table).getAllByRole('row').slice(1) as HTMLElement[];
    expect(ahead).toHaveTextContent('Ще не діє');
    expect(inForce).toHaveTextContent('№ 20 від 26.05.2025');
    expect(inForce).toHaveTextContent('Чинний');
    expect(past).not.toHaveTextContent('Чинний');
    // A protocol that priced conditions is not deleted.
    expect(within(inForce!).queryByRole('button', { name: /Видалити/ })).toBeNull();
    expect(within(ahead!).getByRole('button', { name: /Видалити/ })).toBeVisible();

    await user.click(screen.getByRole('button', { name: 'Додати протокол' }));
    const dialog = await screen.findByRole('dialog', { name: 'Новий протокол цін' });
    expect(within(dialog).getByLabelText(/Номер протоколу/)).toHaveValue('20');
    expect(within(dialog).getByLabelText('Найменування послуги 1')).toHaveValue(
      'Приєднання житлового будинку',
    );
    await user.click(within(dialog).getByRole('button', { name: 'Додати' }));
    expect(await within(dialog).findByText('Вкажіть дату затвердження')).toBeVisible();
    await user.type(within(dialog).getByLabelText(/Дата затвердження/), '2026-12-01');
    await user.click(within(dialog).getByRole('button', { name: 'Прибрати послугу 2' }));
    const price = within(dialog).getAllByLabelText('Ціна з ПДВ, грн')[0]!;
    await user.clear(price);
    await user.type(price, '3000');
    await user.click(within(dialog).getByRole('button', { name: 'Додати' }));
    expect(await screen.findByText('Протокол цін № 20 від 01.12.2026 додано')).toBeVisible();
    expect(created).toEqual([
      {
        number: '20',
        approvedDate: '2026-12-01',
        items: [{ code: '1.2', name: 'Приєднання житлового будинку', price: 3000 }],
      },
    ]);
  });
});
