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

test('adds an additional agreement to the contract from the calculation; a Word document', async ({
  page,
}) => {
  const headers = await apiLogin(page.request, ADMIN);
  const engineer = (await (
    await page.request.post('/api/v1/engineers', {
      headers,
      data: { fullName: uniqueName('Інженер угоди'), department: 'ODESA' },
    })
  ).json()) as { id: string };
  const { id } = await createApplication(page.request, headers, { department: 'ODESA' });
  const base = `/api/v1/applications/${id}`;
  const today = new Date().toLocaleDateString('en-CA', { timeZone: 'Europe/Kyiv' });
  await page.request.post(`${base}/technical-conditions`, {
    headers,
    data: {
      tuNumber: '100',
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
  // An agreement is drawn up on the bill (2026-12-12).
  const bill = await page.request.post(`${base}/bills`, {
    headers,
    data: {
      invoiceId: ((await invoice.json()) as { id: string }).id,
      contractId: ((await contract.json()) as { id: string }).id,
      lines: [],
    },
  });
  expect(bill.ok()).toBe(true);
  await signIn(page, ADMIN, `/applications/${id}?tab=contract`);

  // № 1, the calculation's date and total (with VAT), no term (2026-11-27).
  await page.getByRole('button', { name: 'Додати додаткову угоду' }).click();
  const dialog = page.getByRole('dialog', { name: 'Нова додаткова угода' });
  // The kind first (2026-11-29).
  await dialog
    .getByRole('group', { name: 'Вид додаткової угоди' })
    .getByRole('button', { name: /^Звичайна/ })
    .click();
  await expect(dialog.getByLabel('№ додаткової угоди')).toHaveValue('1');
  await expect(dialog.getByLabel('Дата додаткової угоди')).toHaveValue(today);
  await expect(dialog.getByLabel('Вартість приєднання, грн')).toHaveValue(/^1\s280,50$/);
  await expect(dialog.getByLabel('Строк приєднання (до)')).toHaveValue('');
  await dialog.getByRole('button', { name: 'Додати', exact: true }).click();
  await expect(dialog).toBeHidden();

  const frame = page.getByRole('region', { name: 'Додаткова угода № 1' });
  await expect(frame).toContainText(/Вартість приєднання\s*1\s280,50 грн/);
  // No term yet — no row (2026-12-11).
  await expect(frame).not.toContainText('Строк приєднання');

  // The term is set when editing.
  await frame.getByRole('button', { name: 'Редагувати додаткову угоду' }).click();
  const edit = page.getByRole('dialog', { name: /Додаткова угода № 1/ });
  await edit.getByLabel('Строк приєднання (до)').fill('2027-06-30');
  await edit.getByRole('button', { name: 'Зберегти' }).click();
  await expect(edit).toBeHidden();
  await expect(frame).toContainText(/Строк приєднання\s*до 30\.06\.2027/);

  const download = page.waitForEvent('download');
  await frame.getByRole('button', { name: 'Сформувати документ Word' }).click();
  expect((await download).suggestedFilename()).toBe(
    `Додаткова угода № 1 до договору № ${draft.contractNumber}.docx`,
  );

  // The queue's estimate has gone through the whole chain: no ordinary one without a new
  // calculation, a tripartite one still (2026-12-13).
  await frame.getByRole('button', { name: 'Додати додаткову угоду' }).click();
  const kinds = page
    .getByRole('dialog', { name: 'Нова додаткова угода' })
    .getByRole('group', { name: 'Вид додаткової угоди' });
  await expect(kinds.getByRole('button', { name: /^Звичайна/ })).toBeDisabled();
  await expect(kinds.getByRole('button', { name: /^Тристороння/ })).toBeEnabled();
});
