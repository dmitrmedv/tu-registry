import { expect, test } from '@playwright/test';
import { ADMIN } from '../support/accounts';
import {
  apiLogin,
  createApplication,
  createDesignOrganization,
  NON_STANDARD_CONTRACT_TERMS,
  signIn,
  uniqueName,
} from '../support/api';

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
      tuNumber: '101',
      objectName: 'Житловий будинок',
      functionalPurpose: 'Опалення, гаряче водопостачання, приготування їжі',
      capacityLocation: 'Газопровід низького тиску по вул. Прикладній',
      objectConnectionPoint: 'Вузол обліку на фасаді будинку',
      meteringPoint: 'Лічильник на фасаді будинку',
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
      ...NON_STANDARD_CONTRACT_TERMS,
    },
  });
  expect(contract.ok()).toBe(true);
  await page.request.post(`${base}/projects`, {
    headers,
    data: {
      approvalNumber: '87',
      approvalDate: today,
      designOrganizationId: (await createDesignOrganization(page.request, headers)).id,
    },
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
  // Construction; the tie-in with the work plan; the geodesy on its own; the 20% VAT taken out of the sums.
  await expect(dialog.getByRole('region', { name: 'Врізання' })).toContainText(/250,50 грн/);
  await expect(dialog).toContainText(/Разом\s*1\s280,50 грн/);
  const construction = dialog.getByRole('region', { name: 'Будівельно-монтажні роботи' });
  await construction.getByLabel('№ рахунку').fill('12');
  await construction.getByLabel('Дата рахунку').fill(today);
  await dialog.getByRole('button', { name: 'Додати', exact: true }).click();
  await expect(dialog).toBeHidden();

  const bill = page
    .getByRole('tabpanel', { name: 'Рахунок' })
    .getByRole('region', { name: 'Рахунок до дод. угоди № 1' });
  await expect(bill).toContainText('Додаткова угода № 1');
  const work = 'Будівельно-монтажні роботи';
  const constructionRow = bill.getByRole('row', { name: /Будівельно-монтажні роботи/ });

  // The payments, a later event, from the line's row (decision 90): in two parts (2026-12-01).
  await constructionRow.getByRole('button', { name: `Внести оплату: ${work}` }).click();
  const paying = page.getByRole('dialog', { name: `Оплата: ${work}` });
  for (const [n, sum] of [
    [1, '1000'],
    [2, '200'],
  ] as const) {
    if (n > 1) await paying.getByRole('button', { name: 'Додати оплату' }).click();
    const payment = paying.getByRole('group', { name: `Оплата ${n}` });
    await payment.getByLabel('Оплачено, грн').fill(sum);
    await payment.getByLabel('Дата оплати').fill(today);
  }
  await paying.getByRole('button', { name: 'Зберегти' }).click();
  await expect(paying).toBeHidden();

  // A row per work: its sum with VAT, paid in full.
  await expect(constructionRow).toContainText('№ 12');
  await expect(constructionRow).toContainText(
    /1\s000,00 грн.*1\s000,00 грн.*200,00 грн.*разом 1\s200,00 грн/,
  );
  await expect(constructionRow).toContainText('Сплачено');
  await expect(bill).toContainText(/Загальна вартість:\s*1\s280,50 грн/);
  await expect(bill).toContainText(/Залишок:\s*80,50 грн/);

  // No scan yet: the cells are plain text. Scans chosen in the dialog are sent on «Зберегти»,
  // then the number and each payment open theirs (2026-12-01).
  const change = constructionRow.getByRole('button', { name: `Змінити оплату: ${work}` });
  // Besides it, only «Сформувати рахунок» (2026-12-20).
  await expect(constructionRow.getByRole('button')).toHaveCount(2);
  await expect(
    constructionRow.getByRole('button', { name: `Сформувати рахунок: ${work}` }),
  ).toBeVisible();
  await bill.getByRole('button', { name: 'Редагувати' }).click();
  const edit = page.getByRole('dialog', { name: 'Рахунок до дод. угоди № 1' });
  await edit
    .getByRole('region', { name: work })
    .getByLabel(`PDF-файл (скан рахунку: ${work})`)
    .setInputFiles({ name: 'Рахунок 12.pdf', mimeType: 'application/pdf', buffer: pdf('р') });
  await edit.getByRole('button', { name: 'Зберегти' }).click();
  await expect(edit).toBeHidden();
  await change.click();
  await paying
    .getByLabel(`PDF-файл (скан квитанції (оплата 2): ${work})`)
    .setInputFiles({ name: 'Квитанція.pdf', mimeType: 'application/pdf', buffer: pdf('к') });
  await paying.getByRole('button', { name: 'Зберегти' }).click();
  await expect(paying).toBeHidden();
  await expect(
    constructionRow.getByRole('button', { name: `Відкрити скан рахунку: ${work}` }),
  ).toBeVisible();
  await expect(
    constructionRow.getByRole('button', { name: `Відкрити скан квитанції: ${work}, оплата 2` }),
  ).toBeVisible();
  await expect(constructionRow.getByRole('button')).toHaveCount(4);

  // One valid bill per calculation: every one billed, ＋ is inactive and says why (2026-12-13;
  // the server's refusal of a second one is checked in bill.routes.test).
  const add = page.getByRole('button', { name: 'Додати рахунок' });
  await expect(add).toBeDisabled();
  await expect(add).toHaveAttribute('title', /Рахунок уже виставлено за кожним розрахунком/);
});
