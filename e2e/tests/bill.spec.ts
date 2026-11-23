import { expect, test } from '@playwright/test';
import { ADMIN } from '../support/accounts';
import { apiLogin, createApplication, signIn, uniqueName } from '../support/api';

const pdf = (text: string) => Buffer.from(`%PDF-1.4\n% ${text}\n%%EOF\n`);

test('adds a bill to the latest agreement: the lines of the calculation, VAT, payments, a scan', async ({
  page,
}) => {
  const headers = await apiLogin(page.request, ADMIN);
  const engineer = (await (
    await page.request.post('/api/v1/engineers', {
      headers,
      data: { fullName: uniqueName('Інженер рахунку'), department: 'ODESA' },
    })
  ).json()) as { id: string };
  const { id } = await createApplication(page.request, headers, { department: 'ODESA' });
  const base = `/api/v1/applications/${id}`;
  const today = new Date().toLocaleDateString('en-CA', { timeZone: 'Europe/Kyiv' });
  await page.request.post(`${base}/technical-conditions`, {
    headers,
    data: {
      tuNumber: '0100/ТУ',
      preparedDate: today,
      engineer: engineer.id,
      gasFlow: 3,
      connectionType: 'NON_STANDARD',
      gasPressure: 'LOW',
      connectionPoint: 'UNDERGROUND',
    },
  });
  // The department's next number, as the contract form offers it.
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
  expect(contract.ok()).toBe(true);
  await page.request.post(`${base}/projects`, {
    headers,
    data: { approvalNumber: '87', approvalDate: today, designOrganization: 'ТОВ «Проєктбуд»' },
  });
  const invoice = await page.request.post(`${base}/invoices`, {
    headers,
    data: {
      agreementNumber: 1,
      invoiceDate: today,
      works: [
        { group: 'CONSTRUCTION', name: 'Будівельно-монтажні роботи', amount: 1000 },
        { group: 'TIE_IN', name: 'Врізання', amount: 200 },
        { group: 'WORK_PLAN', name: 'Пуск та наладка ШРП', amount: 50.5 },
        { group: 'EARTHWORKS', name: 'Нанесення геодезії', amount: 30 },
      ],
    },
  });
  expect(invoice.ok()).toBe(true);
  await signIn(page, ADMIN, `/applications/${id}`);

  await page.getByRole('button', { name: 'Додати модуль' }).click();
  await page
    .getByRole('dialog', { name: 'Додати модуль' })
    .getByRole('button', { name: 'Рахунок', exact: true })
    .click();
  const dialog = page.getByRole('dialog', { name: 'Новий рахунок' });
  await expect(dialog.getByLabel('Рахунок до додаткової угоди №')).toContainText('1 від');
  await expect(dialog.getByLabel('договору №')).toContainText(`${draft.contractNumber} від`);
  // Construction; the tie-in with the work plan; the geodesy on its own; 20% VAT on top.
  await expect(dialog.getByRole('region', { name: 'Врізання' })).toContainText(/250,50 грн/);
  await expect(dialog).toContainText(/Разом\s*1\s536,60 грн/);
  const construction = dialog.getByRole('region', { name: 'Будівельно-монтажні роботи' });
  await construction.getByLabel('№ рахунку').fill('12');
  await construction.getByLabel('Дата рахунку').fill(today);
  await construction.getByLabel('Оплачено, грн').fill('1200');
  await construction.getByLabel('Дата оплати').fill(today);
  await dialog.getByRole('button', { name: 'Додати', exact: true }).click();
  await expect(dialog).toBeHidden();

  const bill = page
    .getByRole('tabpanel', { name: 'Рахунок' })
    .getByRole('region', { name: 'Рахунок до дод. угоди № 1' });
  await expect(bill).toContainText(`№ ${draft.contractNumber}`);
  await expect(bill.getByRole('region', { name: 'Будівельно-монтажні роботи' })).toContainText(
    /Рахунок № 12 від .+ · оплачено 1\s200,00 грн/,
  );
  await expect(bill).toContainText(/ПДВ 20%:\s*256,10 грн/);

  // A scan for the geodesy's bill, sent as soon as it is chosen.
  const geodesy = bill.getByRole('region', { name: 'Нанесення геодезії' });
  await geodesy
    .getByLabel('PDF-файл скану: Нанесення геодезії')
    .setInputFiles({ name: 'Рахунок 13.pdf', mimeType: 'application/pdf', buffer: pdf('р') });
  await expect(
    geodesy.getByRole('button', { name: 'Відкрити скан: Нанесення геодезії' }),
  ).toBeVisible();

  // One valid bill per agreement: a second one is refused.
  await page.getByRole('button', { name: 'Додати рахунок' }).click();
  const second = page.getByRole('dialog', { name: 'Новий рахунок' });
  await second.getByRole('button', { name: 'Додати', exact: true }).click();
  await expect(page.getByText(/вже є чинний рахунок/)).toBeVisible();
});
