import { expect, test } from '@playwright/test';
import { ADMIN } from '../support/accounts';
import { apiLogin, createApplication, signIn, uniqueName } from '../support/api';

const pdf = (text: string) => Buffer.from(`%PDF-1.4\n% ${text}\n%%EOF\n`);

test('a standard connection: contract, the calculation, its paid bill, the term of the works', async ({
  page,
}) => {
  const headers = await apiLogin(page.request, ADMIN);
  const engineer = (await (
    await page.request.post('/api/v1/engineers', {
      headers,
      data: { fullName: uniqueName('Інженер стандарту'), department: 'ODESA' },
    })
  ).json()) as { id: string };
  const { id } = await createApplication(page.request, headers, { department: 'ODESA' });
  const base = `/api/v1/applications/${id}`;
  const today = new Date().toLocaleDateString('en-CA', { timeZone: 'Europe/Kyiv' });
  await page.request.post(`${base}/technical-conditions`, {
    headers,
    data: {
      tuNumber: '120',
      objectName: 'Житловий будинок',
      functionalPurpose: 'Опалення, гаряче водопостачання, приготування їжі',
      capacityLocation: 'Газопровід низького тиску по вул. Прикладній',
      objectConnectionPoint: 'Вузол обліку на фасаді будинку',
      meteringPoint: 'Лічильник на фасаді будинку',
      preparedDate: today,
      engineer: engineer.id,
      gasFlow: 3,
      connectionType: 'STANDARD',
      gasPressure: 'LOW',
      connectionPoint: 'UNDERGROUND',
    },
  });
  const draft = (await (await page.request.get(`${base}/contracts/draft`, { headers })).json()) as {
    contractNumber: string;
  };
  const contract = await page.request.post(`${base}/contracts`, {
    headers,
    data: {
      contractNumber: draft.contractNumber,
      contractDate: today,
      department: 'ODESA',
      customer: 'Франко Іван Якович',
      address: 'м. Одеса, вул. Лесі Українки, 34',
    },
  });
  expect(contract.ok(), await contract.text()).toBe(true);
  await signIn(page, ADMIN, `/applications/${id}`);
  const addModule = async (name: string) => {
    await page.getByRole('button', { name: 'Додати модуль' }).click();
    await page
      .getByRole('dialog', { name: 'Додати модуль' })
      .getByRole('button', { name, exact: true })
      .click();
  };

  // The calculation: one sum, with the certificate of the cost.
  await addModule('Розрахунок');
  const calculation = page.getByRole('dialog', { name: 'Розрахунок стандартного приєднання' });
  await expect(calculation.getByLabel('Дата розрахунку')).toHaveCount(0);
  await calculation.getByLabel('Вартість приєднання з ПДВ, грн').fill('24000');
  await calculation
    .getByLabel('PDF-файл скану')
    .setInputFiles({ name: 'Довідка.pdf', mimeType: 'application/pdf', buffer: pdf('д') });
  await calculation.getByRole('button', { name: 'Додати' }).click();
  await expect(calculation).toBeHidden();
  await expect(
    page.getByRole('button', { name: 'Відкрити скан довідки про вартість' }),
  ).toBeVisible();

  // The bill takes the calculation's sum; paid in two parts, each with its receipt (2026-12-01).
  await addModule('Рахунок');
  const bill = page.getByRole('dialog', { name: 'Новий рахунок' });
  await expect(bill.getByLabel('Рахунок до договору №')).toContainText(
    `${draft.contractNumber} від`,
  );
  await expect(bill).toContainText(/Разом\s*24\s000,00 грн/);
  const line = bill.getByRole('region', { name: 'Стандартне приєднання' });
  await line.getByLabel('№ рахунку').fill('31');
  await line.getByLabel('Дата рахунку').fill(today);
  await line
    .getByLabel('PDF-файл (скан рахунку: Стандартне приєднання)')
    .setInputFiles({ name: 'Рахунок.pdf', mimeType: 'application/pdf', buffer: pdf('р') });
  await bill.getByRole('button', { name: 'Додати', exact: true }).click();
  await expect(bill).toBeHidden();
  const row = page.getByRole('row', { name: 'Стандартне приєднання' });
  // The payments, from the row (decision 90).
  await row.getByRole('button', { name: 'Внести оплату: Стандартне приєднання' }).click();
  const paying = page.getByRole('dialog', { name: 'Оплата: Стандартне приєднання' });
  for (const [n, sum] of [
    [1, '10000'],
    [2, '14000'],
  ] as const) {
    if (n > 1) await paying.getByRole('button', { name: 'Додати оплату' }).click();
    const payment = paying.getByRole('group', { name: `Оплата ${n}` });
    const receipt = payment.getByRole('button', {
      name: `Додати скан квитанції (оплата ${n}): Стандартне приєднання`,
    });
    await expect(receipt).toBeDisabled();
    await payment.getByLabel('Оплачено, грн').fill(sum);
    await payment.getByLabel('Дата оплати').fill(today);
    await expect(receipt).toBeEnabled();
    await payment
      .getByLabel(`PDF-файл (скан квитанції (оплата ${n}): Стандартне приєднання)`)
      .setInputFiles({ name: `Квитанція ${n}.pdf`, mimeType: 'application/pdf', buffer: pdf('к') });
  }
  await paying.getByRole('button', { name: 'Зберегти' }).click();
  await expect(paying).toBeHidden();
  await expect(row).toContainText(/10\s000,00 грн.*14\s000,00 грн.*разом 24\s000,00 грн/);
  // The bill's scan, «Сформувати рахунок» (2026-12-20), the two receipts and ✏️ of the payments.
  await expect(row.getByRole('button')).toHaveCount(5);
  await expect(
    row.getByRole('button', { name: 'Сформувати рахунок: Стандартне приєднання' }),
  ).toBeVisible();

  // The contract shows the term of the works: 90 days from the next day.
  await page.getByRole('tab', { name: 'Договір' }).click();
  const tab = page.getByRole('tabpanel', { name: 'Договір' });
  await expect(tab).toContainText(/Строк виконання робіт\s*до .*залишилось 90 дн\./);
  await expect(tab.getByText('Додаткова угода')).toHaveCount(0);
  // The project comes after the bill.
  await expect(page.getByRole('tab')).toHaveText([
    'Заява',
    'ТУ',
    'Договір',
    'Розрахунок',
    'Рахунок',
  ]);
});
