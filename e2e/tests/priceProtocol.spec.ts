import { expect, test } from '@playwright/test';
import { ADMIN } from '../support/accounts';
import { apiLogin, chooseSetting, createApplication, signIn, uniqueName } from '../support/api';

/**
 * «Протокол цін» (agreed 2026-12-21): the admin enters the protocol, the conditions take a
 * service of it, and its price is the sum of the invoice for them. The protocol and the
 * conditions priced by it go at the end: other scenarios add conditions with no protocol.
 */
test('the price protocol prices the technical conditions and their invoice', async ({ page }) => {
  const headers = await apiLogin(page.request, ADMIN);
  const engineer = (await (
    await page.request.post('/api/v1/engineers', {
      headers,
      data: { fullName: uniqueName('Інженер ціни'), department: 'ODESA' },
    })
  ).json()) as { id: string };
  const { id } = await createApplication(page.request, headers, { department: 'ODESA' });
  const today = new Date().toLocaleDateString('en-CA', { timeZone: 'Europe/Kyiv' });
  const created = await page.request.post(`/api/v1/applications/${id}/technical-conditions`, {
    headers,
    data: {
      tuNumber: '131',
      objectName: 'Житловий будинок',
      functionalPurpose: 'Опалення',
      capacityLocation: 'Газопровід низького тиску',
      objectConnectionPoint: 'Вузол обліку на фасаді',
      meteringPoint: 'Лічильник на фасаді',
      preparedDate: today,
      engineer: engineer.id,
      gasFlow: 3,
      connectionType: 'NON_STANDARD',
      gasPressure: 'LOW',
      connectionPoint: 'ABOVE_GROUND',
    },
  });
  expect(created.ok(), await created.text()).toBe(true);
  const tu = (await created.json()) as { id: string };

  try {
    await signIn(page, ADMIN, '/');
    await chooseSetting(page, 'Протокол цін');
    await page.getByRole('button', { name: 'Додати протокол' }).click();
    const dialog = page.getByRole('dialog', { name: 'Новий протокол цін' });
    await dialog.getByLabel('Номер протоколу').fill('20');
    await dialog.getByLabel('Дата затвердження').fill(today);
    await dialog.getByLabel('№', { exact: true }).fill('1.2');
    await dialog
      .getByLabel('Найменування послуги 1')
      .fill('Приєднання житлового будинку, що не є багатоквартирним/квартири');
    await dialog.getByLabel('Ціна з ПДВ, грн').fill('2732,64');
    await dialog.getByRole('button', { name: 'Додати', exact: true }).click();
    await expect(page.getByText(/^Протокол цін № 20 від .+ додано$/)).toBeVisible();
    await expect(page.getByRole('table', { name: 'Протоколи цін' })).toContainText('Чинний');

    // «Вартість ТУ» on the TU tab: an item of the protocol, chosen in its window.
    await page.goto(`/applications/${id}?tab=tu`);
    const payment = page.getByRole('region', { name: 'Оплата за технічні умови' });
    await payment.getByRole('button', { name: 'Вартість ТУ' }).click();
    const prices = page.getByRole('dialog', { name: 'Вартість ТУ' });
    await expect(prices).toContainText('Протокол цін №20 на видачу технічних умов');
    await prices.getByText('п. 1.2', { exact: true }).click();
    await expect(prices.getByRole('radio', { name: /п\. 1\.2/ })).toBeChecked();
    await prices.getByRole('button', { name: 'Зберегти' }).click();
    await expect(prices).toBeHidden();
    const price = payment.getByRole('region', { name: 'Вартість ТУ' });
    await expect(price).toContainText(/№ 20 від \d{2}\.\d{2}\.\d{4}/);
    await expect(price).toContainText('п. 1.2');

    // The invoice's sum is the price: not typed.
    await payment.getByRole('button', { name: 'Додати рахунок' }).click();
    const invoice = page.getByRole('dialog', { name: 'Інформація про рахунок' });
    await expect(invoice.getByLabel('Сума, грн')).toHaveValue(/^2\s732,64$/);
    await expect(invoice.getByLabel('Сума, грн')).toHaveAttribute('readonly', '');
    await invoice.getByRole('button', { name: 'Зберегти' }).click();
    await expect(page.getByText(/^Рахунок № \d+ збережено$/)).toBeVisible();

    // The protocol changed: not paid yet, the price and the invoice follow.
    const [protocol] = (await (
      await page.request.get('/api/v1/price-protocols', { headers })
    ).json()) as {
      id: string;
      number: string;
      approvedDate: string;
      version: number;
      items: { id: string; code: string; name: string; price: number }[];
    }[];
    const changed = await page.request.put(`/api/v1/price-protocols/${protocol!.id}`, {
      headers,
      data: {
        version: protocol!.version,
        number: protocol!.number,
        approvedDate: protocol!.approvedDate,
        items: protocol!.items.map((item) => ({ ...item, price: 2900 })),
      },
    });
    expect(changed.ok(), await changed.text()).toBe(true);
    const [stored] = (await (
      await page.request.get(`/api/v1/applications/${id}/technical-conditions`, { headers })
    ).json()) as { price: { amount: number }; payment: { amount: number } }[];
    expect(stored!.price.amount).toBe(2900);
    expect(stored!.payment.amount).toBe(2900);
  } finally {
    const [current] = (await (
      await page.request.get(`/api/v1/applications/${id}/technical-conditions`, { headers })
    ).json()) as { version: number }[];
    await page.request.delete(`/api/v1/applications/${id}/technical-conditions/${tu.id}`, {
      headers,
      params: { version: current!.version },
    });
    const protocols = (await (
      await page.request.get('/api/v1/price-protocols', { headers })
    ).json()) as { id: string; version: number }[];
    for (const protocol of protocols) {
      await page.request.delete(`/api/v1/price-protocols/${protocol.id}`, {
        headers,
        params: { version: protocol.version },
      });
    }
  }
});
