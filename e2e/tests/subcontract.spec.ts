import { readFileSync } from 'node:fs';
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

test('a subcontract: the next number, the term, the files and its Word document (2026-12-01)', async ({
  page,
}) => {
  const headers = await apiLogin(page.request, ADMIN);
  const subcontractorName = uniqueName('ТОВ «Субпідрядник»');
  const subcontractor = await page.request.post('/api/v1/subcontractors', {
    headers,
    data: {
      name: subcontractorName,
      vatPayer: false,
      director: 'Хаджиоглов І.Л.',
      directorGenitive: 'Хаджиоглова І.Л.',
    },
  });
  expect(subcontractor.ok(), await subcontractor.text()).toBe(true);
  const engineer = (await (
    await page.request.post('/api/v1/engineers', {
      headers,
      data: { fullName: uniqueName('Інженер субпідряду'), department: 'ODESA' },
    })
  ).json()) as { id: string };
  // The department's default signer of subcontracts signs it (2026-12-02).
  const signerName = uniqueName('Підписант');
  const signer = await page.request.post('/api/v1/signers', {
    headers,
    data: {
      department: 'ODESA',
      person: 'технічного директора Ладиги М.В.',
      basis: 'довіреності №188 від «25» грудня 2025 року',
      name: signerName,
      documents: ['SUBCONTRACT'],
      defaultFor: ['SUBCONTRACT'],
    },
  });
  expect(signer.ok(), await signer.text()).toBe(true);
  const { id } = await createApplication(page.request, headers, { department: 'ODESA' });
  const base = `/api/v1/applications/${id}`;
  const today = new Date().toLocaleDateString('en-CA', { timeZone: 'Europe/Kyiv' });
  await page.request.post(`${base}/technical-conditions`, {
    headers,
    data: {
      tuNumber: '121',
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
  // Queues of construction (2026-12-13): the subcontract is made to an additional agreement —
  // the project, the queue's estimate with its subcontract sum, the calculation, its bill and
  // agreement.
  await page.request.post(`${base}/projects`, {
    headers,
    data: {
      approvalNumber: '88',
      approvalDate: today,
      designOrganizationId: (await createDesignOrganization(page.request, headers)).id,
    },
  });
  const estimate = await page.request.post(`${base}/estimates`, {
    headers,
    data: { queue: 1, amount: '40 000', subcontractAmount: '30 673,42' },
  });
  expect(estimate.ok(), await estimate.text()).toBe(true);
  const invoice = await page.request.post(`${base}/invoices`, {
    headers,
    data: {
      agreementNumber: 1,
      estimateQueue: 1,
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
  const draft = (await (
    await page.request.get(`${base}/subcontracts/draft`, { headers })
  ).json()) as { contractNumber: string };

  await signIn(page, ADMIN, `/applications/${id}`);
  await page.getByRole('button', { name: 'Додати модуль' }).click();
  await page
    .getByRole('dialog', { name: 'Додати модуль' })
    .getByRole('button', { name: 'Договір субпідряду', exact: true })
    .click();

  const dialog = page.getByRole('dialog', { name: 'Новий договір субпідряду' });
  await expect(dialog.getByLabel('№ договору')).toHaveValue(draft.contractNumber);
  await expect(dialog.getByLabel('Дата договору')).toHaveValue(today);
  // The only agreement, the sum from its queue's estimate.
  await expect(dialog.getByLabel('До додаткової угоди')).toHaveValue(invoiceId);
  await expect(dialog.getByLabel('Сума договору, грн')).toHaveValue(/^30\s673,42$/);
  await dialog.getByLabel('Кількість днів на виконання робіт').fill('60');
  await dialog.getByLabel('Субпідрядник').selectOption({ label: subcontractorName });
  await dialog
    .getByLabel('PDF-файл скану')
    .first()
    .setInputFiles({ name: 'Договір.pdf', mimeType: 'application/pdf', buffer: pdf('д') });
  await dialog.getByRole('button', { name: 'Додати' }).click();
  await expect(dialog).toBeHidden();

  const frame = page.getByRole('region', { name: /^Договір субпідряду № / });
  await expect(frame).toContainText(subcontractorName);
  await expect(frame).toContainText('єдиний податок');
  await expect(frame).toContainText(signerName);
  await expect(frame).toContainText('Дод. угода № 1 від');
  // Its one agreement taken: ＋ is inactive.
  await expect(page.getByRole('button', { name: 'Додати договір субпідряду' })).toBeDisabled();
  await expect(
    frame.getByRole('button', { name: 'Переглянути скан договору субпідряду' }),
  ).toBeVisible();

  const download = page.waitForEvent('download');
  await frame.getByRole('button', { name: 'Завантажити договір', exact: true }).click();
  expect((await download).suggestedFilename()).toBe(
    `Договір субпідряду № ${draft.contractNumber}.docx`,
  );
  // Filled in from the Word template (a .docx is a zip: «PK»).
  const word = readFileSync((await (await download).path())!);
  expect(word.subarray(0, 2).toString()).toBe('PK');
  expect(word.length).toBeGreaterThan(15_000);
});
