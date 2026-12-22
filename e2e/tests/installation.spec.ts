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

test('an installation: the kind, an organization of the register and its person, the term and the stage (2026-12-02)', async ({
  page,
}) => {
  const headers = await apiLogin(page.request, ADMIN);
  // An organization of the register, then its person (the short name is unique: one per run).
  const shortName = `О${Date.now().toString(36).toUpperCase()}`;
  const organizationName = uniqueName('Монтажна служба');
  const organization = await page.request.post('/api/v1/installation-organizations', {
    headers,
    data: { name: organizationName, shortName },
  });
  expect(organization.ok(), await organization.text()).toBe(true);
  const organizationId = ((await organization.json()) as { id: string }).id;
  const supervisorName = uniqueName('Відповідальний');
  const supervisor = await page.request.post('/api/v1/supervisors', {
    headers,
    data: { organizationId, fullName: supervisorName },
  });
  expect(supervisor.ok(), await supervisor.text()).toBe(true);
  const engineer = (await (
    await page.request.post('/api/v1/engineers', {
      headers,
      data: { fullName: uniqueName('Інженер монтажу'), department: 'ODESA' },
    })
  ).json()) as { id: string };
  const { id } = await createApplication(page.request, headers, { department: 'ODESA' });
  const base = `/api/v1/applications/${id}`;
  const today = new Date().toLocaleDateString('en-CA', { timeZone: 'Europe/Kyiv' });
  await page.request.post(`${base}/technical-conditions`, {
    headers,
    data: {
      tuNumber: '122',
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
  // Queues of construction (2026-12-13): the external networks go to an additional agreement —
  // the project, the calculation, its bill and agreement.
  await page.request.post(`${base}/projects`, {
    headers,
    data: {
      approvalNumber: '89',
      approvalDate: today,
      designOrganizationId: (await createDesignOrganization(page.request, headers)).id,
    },
  });
  const invoice = await page.request.post(`${base}/invoices`, {
    headers,
    data: {
      agreementNumber: 1,
      invoiceDate: today,
      works: [{ group: 'CONSTRUCTION', name: 'Будівельно-монтажні роботи', amount: 1000 }],
    },
  });
  expect(invoice.ok(), await invoice.text()).toBe(true);
  const invoiceId = ((await invoice.json()) as { id: string }).id;
  const contractId = ((await contract.json()) as { id: string }).id;
  const bill = await page.request.post(`${base}/bills`, {
    headers,
    data: { invoiceId, contractId, lines: [] },
  });
  expect(bill.ok(), await bill.text()).toBe(true);
  const agreement = await page.request.post(`${base}/agreements`, {
    headers,
    data: {
      kind: 'REGULAR',
      contractId,
      invoiceId,
      agreementNumber: 1,
      agreementDate: today,
      amount: 1000,
    },
  });
  expect(agreement.ok(), await agreement.text()).toBe(true);

  await signIn(page, ADMIN, `/applications/${id}`);
  await page.getByRole('button', { name: 'Додати модуль' }).click();
  await page
    .getByRole('dialog', { name: 'Додати модуль' })
    .getByRole('button', { name: 'Монтаж', exact: true })
    .click();

  const dialog = page.getByRole('dialog', { name: 'Новий монтаж' });
  await expect(dialog.getByLabel('Дата передачі проєктної документації')).toHaveValue(today);
  await expect(dialog.getByLabel('Кількість днів на виконання робіт')).toHaveValue('30');
  await dialog.getByLabel('Вид монтажу').selectOption({ label: 'Зовнішні мережі' });
  // The only agreement, chosen at once.
  await expect(dialog.getByLabel('До додаткової угоди')).toHaveValue(invoiceId);
  await dialog.getByLabel('Монтажна організація').selectOption(organizationId);
  // The organization's only person is chosen at once.
  await expect(dialog.getByLabel('Відповідальна особа')).toHaveValue(
    ((await supervisor.json()) as { id: string }).id,
  );
  await dialog.getByRole('button', { name: 'Додати' }).click();
  await expect(dialog).toBeHidden();

  const shownToday = today.split('-').reverse().join('.');
  const frame = page.getByRole('region', {
    name: `Монтаж (зовнішні мережі, ${shortName}) від ${shownToday}`,
  });
  await expect(frame.getByRole('heading', { name: 'Зовнішні мережі' })).toBeVisible();
  await expect(frame).toContainText(organizationName);
  await expect(frame).toContainText(supervisorName);
  await expect(frame).toContainText('Дод. угода № 1 від');
  // The application's stage, as the registry shows it: «Передано на монтаж».
  const application = (await (await page.request.get(base, { headers })).json()) as {
    stage: string;
  };
  expect(application.stage).toBe('INSTALLATION');

  // Later the customer asks for the internal networks too: a second frame, on the right.
  await frame.getByRole('button', { name: 'Додати монтаж' }).click();
  const second = page.getByRole('dialog', { name: 'Новий монтаж' });
  await expect(second.getByLabel('Вид монтажу')).toHaveValue('INTERNAL');
  // The internal networks take no agreement.
  await expect(second.getByLabel('До додаткової угоди')).toHaveCount(0);
  await second.getByLabel('Монтажна організація').selectOption(organizationId);
  await second.getByRole('button', { name: 'Додати' }).click();
  await expect(second).toBeHidden();
  const frames = page.getByRole('region', { name: /^Монтаж \(/ });
  await expect(frames).toHaveCount(2);
  await expect(frames.nth(0)).toHaveAccessibleName(
    `Монтаж (зовнішні мережі, ${shortName}) від ${shownToday}`,
  );
  await expect(frames.nth(1)).toHaveAccessibleName(
    `Монтаж (внутрішні мережі, ${shortName}) від ${shownToday}`,
  );
});
