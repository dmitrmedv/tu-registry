import { screen } from '@testing-library/react';
import type { SupplierDto } from '@tu-registry/shared';
import { http as mock, HttpResponse } from 'msw';
import { describe, expect, it } from 'vitest';
import { chooseSetting, renderApp } from '@/test/renderApp';
import { makeUser, server, signedInAs } from '@/test/server';

const admin = makeUser({ role: 'ADMIN', department: 'ODESA' });

const SAVED: SupplierDto = {
  details: {
    name: 'АКЦІОНЕРНЕ ТОВАРИСТВО "ОДЕСАГАЗ"',
    iban: 'UA943281680000000026008121614',
    bank: 'ПАТ "МТБ БАНК"',
    edrpou: '03351208',
    taxNumber: '033512015015',
    address: 'м. Одеса, вул. Одарія, 1',
  },
  version: 1,
  updatedAt: '2026-12-20T10:00:00.000Z',
};

describe('SupplierPage (2026-12-20)', () => {
  it('is reached from the settings menu; the admin enters the details the first time', async () => {
    const sent: unknown[] = [];
    server.use(
      signedInAs(admin),
      mock.get('*/api/v1/supplier', () =>
        HttpResponse.json({ details: null, version: 0, updatedAt: null }),
      ),
      mock.put('*/api/v1/supplier', async ({ request }) => {
        sent.push(await request.json());
        return HttpResponse.json(SAVED);
      }),
    );
    const { user, router } = renderApp('/');
    await chooseSetting(user, 'Реквізити');
    expect(router.state.location.pathname).toBe('/supplier');
    expect(await screen.findByText(/Реквізити ще не внесено/)).toBeVisible();

    await user.type(screen.getByLabelText(/Назва отримувача/), SAVED.details!.name);
    await user.type(screen.getByLabelText(/^IBAN/), 'UA94 3281 6800 0000 0026 0081 2161 5');
    await user.type(screen.getByLabelText(/^Банк/), SAVED.details!.bank);
    await user.type(screen.getByLabelText(/Код ЄДРПОУ/), '03351208');
    await user.type(screen.getByLabelText(/^ІПН/), '033512015015');
    await user.type(screen.getByLabelText(/Юридична адреса/), SAVED.details!.address);
    await user.click(screen.getByRole('button', { name: 'Зберегти' }));
    // A wrong check digit is caught before it is sent.
    expect(await screen.findByText(/контрольною сумою/)).toBeVisible();
    expect(sent).toEqual([]);

    await user.clear(screen.getByLabelText(/^IBAN/));
    await user.type(screen.getByLabelText(/^IBAN/), 'UA94 3281 6800 0000 0026 0081 2161 4');
    await user.click(screen.getByRole('button', { name: 'Зберегти' }));
    expect(await screen.findByText('Реквізити збережено')).toBeVisible();
    expect(sent).toEqual([{ ...SAVED.details, version: 0 }]);
  });
});
