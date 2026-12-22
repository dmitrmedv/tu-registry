import { expect, test } from '@playwright/test';
import { ADMIN } from '../support/accounts';
import {
  apiLogin,
  createApplication,
  NON_STANDARD_CONTRACT_TERMS,
  signIn,
  uniqueName,
} from '../support/api';

const pdf = (text: string) => Buffer.from(`%PDF-1.4\n% ${text}\n%%EOF\n`);

test('a tie-in: the department, the scheme, then the date and the act; the stage (2026-12-06)', async ({
  page,
}) => {
  const headers = await apiLogin(page.request, ADMIN);
  // A department of the register (the short name is unique: one per run).
  const shortName = `В${Date.now().toString(36).toUpperCase()}`;
  const organizationName = uniqueName('Служба врізок');
  const organization = await page.request.post('/api/v1/installation-organizations', {
    headers,
    data: { name: organizationName, shortName },
  });
  expect(organization.ok(), await organization.text()).toBe(true);
  const organizationId = ((await organization.json()) as { id: string }).id;
  const engineer = (await (
    await page.request.post('/api/v1/engineers', {
      headers,
      data: { fullName: uniqueName('Інженер врізки'), department: 'ODESA' },
    })
  ).json()) as { id: string };
  const { id } = await createApplication(page.request, headers, { department: 'ODESA' });
  const base = `/api/v1/applications/${id}`;
  const today = new Date().toLocaleDateString('en-CA', { timeZone: 'Europe/Kyiv' });
  await page.request.post(`${base}/technical-conditions`, {
    headers,
    data: {
      tuNumber: '123',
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
  const contractDraft = (await (
    await page.request.get(`${base}/contracts/draft`, { headers })
  ).json()) as { contractNumber: string };
  const contract = await page.request.post(`${base}/contracts`, {
    headers,
    data: {
      contractNumber: contractDraft.contractNumber,
      contractDate: today,
      department: 'ODESA',
      customer: 'Франко Іван Якович',
      address: 'м. Одеса, вул. Лесі Українки, 34',
      ...NON_STANDARD_CONTRACT_TERMS,
    },
  });
  expect(contract.ok(), await contract.text()).toBe(true);

  await signIn(page, ADMIN, `/applications/${id}`);
  await page.getByRole('button', { name: 'Додати модуль' }).click();
  await page
    .getByRole('dialog', { name: 'Додати модуль' })
    .getByRole('button', { name: 'Врізка', exact: true })
    .click();

  const dialog = page.getByRole('dialog', { name: 'Нова врізка' });
  await dialog.getByLabel('Відділ, що виконує врізання').selectOption(organizationId);
  // Not a non-standard connection with more capacity: a tie-in it is.
  await expect(dialog.getByRole('option', { name: 'Без врізання' })).toHaveCount(0);
  await dialog
    .getByLabel('PDF-файл скану')
    .first()
    .setInputFiles({ name: 'Схема.pdf', mimeType: 'application/pdf', buffer: pdf('с') });
  await dialog.getByRole('button', { name: 'Додати' }).click();
  await expect(dialog).toBeHidden();

  const shownToday = today.split('-').reverse().join('.');
  const frame = page.getByRole('region', { name: `Врізка (${shortName}) від ${shownToday}` });
  await expect(frame).toContainText(organizationName);
  await expect(frame.getByRole('button', { name: 'Переглянути скан схеми' })).toBeVisible();

  // The tie-in done, in its own part (decision 91): its date, then the act.
  const done = page.getByRole('region', { name: `Виконання: Врізка (${shortName})` });
  await done.getByRole('button', { name: 'Врізання виконано' }).click();
  const edit = page.getByRole('dialog', { name: `Врізка (${shortName})` });
  await edit.getByLabel('Дата фактичного врізання (наряд на врізання)').fill(today);
  await edit
    .getByLabel('PDF-файл скану')
    .setInputFiles({ name: 'Акт.pdf', mimeType: 'application/pdf', buffer: pdf('а') });
  await edit.getByRole('button', { name: 'Зберегти' }).click();
  await expect(edit).toBeHidden();
  await expect(
    done.getByRole('button', { name: 'Переглянути скан акта надання послуги з приєднання' }),
  ).toBeVisible();

  const application = (await (await page.request.get(base, { headers })).json()) as {
    stage: string;
  };
  expect(application.stage).toBe('TIED_IN');
});
