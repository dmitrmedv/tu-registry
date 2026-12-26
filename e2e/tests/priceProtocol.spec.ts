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
  // The bill needs the supplier's details.
  const supplier = (await (await page.request.get('/api/v1/supplier', { headers })).json()) as {
    details: unknown;
    version: number;
  };
  if (!supplier.details) {
    const put = await page.request.put('/api/v1/supplier', {
      headers,
      data: {
        name: 'АКЦІОНЕРНЕ ТОВАРИСТВО "ОДЕСАГАЗ"',
        iban: 'UA943281680000000026008121614',
        bank: 'ПАТ "МТБ БАНК"',
        edrpou: '03351208',
        taxNumber: '033512015015',
        address: 'Одеська обл., м. Одеса, вул. Одарія, будинок № 1',
        version: supplier.version,
      },
    });
    expect(put.ok(), await put.text()).toBe(true);
  }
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

    // «Вартість ТУ» on the TU tab: an item of the protocol, chosen in its dialog.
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

    // The bill is made by the button next to the price, its number and date entered on the page
    // (2026-12-22); the sum is the price: not typed.
    await price.getByRole('button', { name: 'Сформувати рахунок за ТУ' }).click();
    const invoice = page.getByRole('region', { name: 'Рахунок за ТУ' });
    await expect(invoice.getByLabel('Сума, грн')).toHaveValue(/^2\s732,64$/);
    await expect(invoice.getByLabel('Сума, грн')).toHaveAttribute('readonly', '');
    const form = async (number: string) => {
      await invoice.getByLabel('№ рахунку').fill(number);
      const popup = page.waitForEvent('popup');
      await invoice.getByRole('button', { name: 'Сформувати рахунок' }).click();
      await popup;
      await expect(invoice).toBeHidden();
      await expect(price.getByRole('button', { name: 'Відкрити рахунок за ТУ' })).toBeVisible();
    };
    await expect(invoice).toContainText('Згідно з протоколом цін №20 п. 1.2');
    await expect(invoice.getByLabel('Платник')).not.toHaveValue('');
    // A third party pays.
    await invoice.getByLabel('Платник').fill('ТОВ «Платник»');
    await form('77/Б');
    const [paidBy] = (await (
      await page.request.get(`/api/v1/applications/${id}/technical-conditions`, { headers })
    ).json()) as { payment: { issue: { buyer: string } } }[];
    expect(paidBy!.payment.issue.buyer).toBe('ТОВ «Платник»');

    // A wrong number: the unpaid bill is deleted and made anew.
    await price.getByRole('button', { name: 'Видалити рахунок за ТУ' }).click();
    await page
      .getByRole('dialog', { name: 'Видалити рахунок?' })
      .getByRole('button', { name: 'Видалити' })
      .click();
    await expect(page.getByText('Рахунок № 77/Б видалено')).toBeVisible();
    await price.getByRole('button', { name: 'Сформувати рахунок за ТУ' }).click();
    await form('');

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
    // The bill made says the old price: a hint to make it again.
    await page.reload();
    await expect(price.getByRole('status')).toContainText('Сформуйте рахунок заново');
    const again = page.waitForEvent('popup');
    await price.getByRole('button', { name: 'Сформувати рахунок за ТУ заново' }).click();
    await again;
    await expect(price.getByRole('status')).toBeHidden();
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
