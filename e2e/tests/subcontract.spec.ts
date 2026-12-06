import { readFileSync } from 'node:fs';
import { expect, test } from '@playwright/test';
import { ADMIN } from '../support/accounts';
import { apiLogin, createApplication, signIn, uniqueName } from '../support/api';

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
      tuNumber: '0121/ТУ',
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
    },
  });
  expect(contract.ok(), await contract.text()).toBe(true);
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
  await dialog.getByLabel('Сума договору, грн').fill('30673,42');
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
