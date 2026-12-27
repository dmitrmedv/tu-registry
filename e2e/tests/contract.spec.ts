import { expect, test } from '@playwright/test';
import { ADMIN } from '../support/accounts';
import { addModule, apiLogin, createApplication, signIn, uniqueName } from '../support/api';

const pdf = (text: string) => Buffer.from(`%PDF-1.4\n% ${text}\n%%EOF\n`);
// A .docx is a ZIP archive; the server checks its signature.
const docx = (text: string) =>
  Buffer.concat([Buffer.from('PK\x03\x04', 'latin1'), Buffer.from(text)]);

test('a contract after the TU: numbered by the department, signed later, annulled', async ({
  page,
}) => {
  const headers = await apiLogin(page.request, ADMIN);
  const engineer = (await (
    await page.request.post('/api/v1/engineers', {
      headers,
      data: { fullName: uniqueName('Інженер договору'), department: 'ODESA' },
    })
  ).json()) as { id: string };
  const { id } = await createApplication(page.request, headers, { department: 'ODESA' });
  const today = new Date().toLocaleDateString('en-CA', { timeZone: 'Europe/Kyiv' });
  const customer = uniqueName('Франко Іван');
  await page.request.post(`/api/v1/applications/${id}/technical-conditions`, {
    headers,
    data: {
      tuNumber: '78',
      objectName: 'Житловий будинок',
      functionalPurpose: 'Опалення, гаряче водопостачання, приготування їжі',
      capacityLocation: 'Газопровід низького тиску по вул. Прикладній',
      objectConnectionPoint: 'Вузол обліку на фасаді будинку',
      meteringPoint: 'Лічильник на фасаді будинку',
      preparedDate: today,
      engineer: engineer.id,
      gasFlow: 3,
      connectionType: 'RECONSTRUCTION',
      gasPressure: 'LOW',
      connectionPoint: 'UNDERGROUND',
      customer,
      address: 'м. Одеса, вул. Лесі Українки, 34',
    },
  });
  await signIn(page, ADMIN, `/applications/${id}`);

  // The page starts from the TU and the department's next number, «Р» for a reconstruction.
  await addModule(page, 'Договір');
  await expect(page.getByRole('heading', { name: 'Договір на реконструкцію' })).toBeVisible();
  const number = page.getByLabel('№ договору');
  await expect(number).toHaveValue(/^\d+-Р$/);
  const contractNumber = await number.inputValue();
  await expect(page.getByLabel('Дата договору')).toHaveValue(today);
  await expect(page.getByLabel('Замовник', { exact: true })).toHaveValue(customer);
  await page.getByLabel('Файл DOCX').setInputFiles({
    name: 'Договір.docx',
    mimeType: 'application/octet-stream',
    buffer: docx('д'),
  });
  await page.getByRole('button', { name: 'Додати договір' }).click();

  await expect(page.getByText(`Договір № ${contractNumber} додано`)).toBeVisible();
  const frame = page.getByRole('region', { name: `Договір № ${contractNumber}` });
  await expect(frame).toBeVisible();
  await expect(frame.getByRole('button', { name: 'Завантажити документ договору' })).toBeVisible();

  // Signed later: the date, the representative and the scan.
  await frame.getByRole('link', { name: 'Редагувати' }).click();
  await page.getByLabel('Дата укладання договору').fill(today);
  await page.getByLabel('Представник замовника').fill('Франко Тарас');
  await page
    .getByLabel('PDF-файл скану')
    .setInputFiles({ name: 'Підписаний.pdf', mimeType: 'application/pdf', buffer: pdf('скан') });
  await page.getByRole('button', { name: 'Зберегти' }).click();
  await expect(page.getByText(`Договір № ${contractNumber} збережено`)).toBeVisible();
  await expect(frame).toContainText('Франко Тарас');
  await expect(frame.getByRole('button', { name: 'Відкрити скан' })).toBeVisible();

  // Annulled, it stays in the card and keeps its number: the next contract follows it.
  await frame.getByRole('button', { name: 'Анулювати' }).click();
  const dialog = page.getByRole('dialog', { name: `Анулювати договір № ${contractNumber}?` });
  await dialog.getByLabel('Причина скасування').fill('Помилка в даних');
  await dialog.getByRole('button', { name: 'Анулювати договір' }).click();
  // «Анульовано» at the right end of the tab bar (decision 91).
  await expect(page.getByText('Анульовано', { exact: true })).toBeVisible();
  await page.getByRole('link', { name: 'Додати договір' }).click();
  // «126-Р» → «127-Р»: no department code since 2026-11-26.
  const sequence = Number(contractNumber.split('-')[0]);
  await expect(page.getByLabel('№ договору')).toHaveValue(`${sequence + 1}-Р`);
});

test('a non-standard connection’s contract: the mock-up’s fields, its Word document on saving', async ({
  page,
}) => {
  const headers = await apiLogin(page.request, ADMIN);
  const engineer = (await (
    await page.request.post('/api/v1/engineers', {
      headers,
      data: { fullName: uniqueName('Інженер договору'), department: 'ODESA' },
    })
  ).json()) as { id: string };
  const { id } = await createApplication(page.request, headers, { department: 'ODESA' });
  const today = new Date().toLocaleDateString('en-CA', { timeZone: 'Europe/Kyiv' });
  const customer = uniqueName('Козлова Тетяна');
  const tu = (await (
    await page.request.post(`/api/v1/applications/${id}/technical-conditions`, {
      headers,
      data: {
        tuNumber: '1342',
        objectName: 'Житловий будинок',
        functionalPurpose: 'Опалення, гаряче водопостачання, приготування їжі',
        capacityLocation: 'Газопровід низького тиску по вул. Прикладній',
        objectConnectionPoint: 'Вузол обліку на фасаді будинку',
        meteringPoint: 'Лічильник на фасаді будинку',
        preparedDate: today,
        engineer: engineer.id,
        gasFlow: '5,2',
        connectionType: 'NON_STANDARD',
        gasPressure: 'LOW',
        connectionPoint: 'UNDERGROUND',
        customer,
        address: 'м. Одеса, вул. Докова, 14, кв. 1',
        projectDeveloper: 'CUSTOMER',
        meterInstaller: 'GRM_OPERATOR',
      },
    })
  ).json()) as { id: string };
  await signIn(page, ADMIN, `/applications/${id}`);

  await addModule(page, 'Договір');
  await expect(
    page.getByRole('heading', { name: 'Договір на нестандартне приєднання' }),
  ).toBeVisible();
  const contractNumber = await page.getByLabel('№ договору').inputValue();
  await expect(page.getByLabel('Адреса', { exact: true })).toHaveValue(
    'м. Одеса, вул. Докова, 14, кв. 1',
  );
  // The document is made, not chosen; who does what comes from the TU.
  await expect(page.getByLabel('Файл DOCX')).toHaveCount(0);
  const developer = page.getByRole('group', { name: 'Розробник проєкту' });
  await expect(developer.getByRole('radio', { name: 'Замовник' })).toBeChecked();

  // Its own fields are required.
  await page.getByRole('button', { name: 'Додати договір' }).click();
  await expect(page.getByText('Вкажіть, в особі кого діє замовник')).toBeVisible();

  await page.getByLabel('в особі', { exact: true }).fill('Козлової Тетяни Володимирівни');
  await page.getByLabel('підстава для підписання').fill('права власності');
  await page
    .getByLabel('Місце забезпечення потужності')
    .fill('діючому сталевому розподільчому газопроводі низького тиску');
  await page.getByLabel('Точка приєднання обʼєкта').fill('діючому газопроводі-вводі');
  await page
    .getByLabel('Прогнозована точка вимірювання')
    .fill('встановити на межі балансової належності');
  const download = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Додати договір' }).click();

  await expect(page.getByText(`Договір № ${contractNumber} додано`)).toBeVisible();
  const file = await download;
  expect(file.suggestedFilename()).toBe(`Договір № ${contractNumber}.docx`);
  const frame = page.getByRole('region', { name: `Договір № ${contractNumber}` });
  await expect(frame.getByRole('button', { name: 'Завантажити документ договору' })).toBeVisible();

  // The invoice for the TU formed too, the customer gets both to read (2026-12-27).
  const state = page.getByRole('group', { name: 'Стан заяви' });
  await expect(state).toHaveText('ТУ підготовлені');
  const payment = `/api/v1/applications/${id}/technical-conditions/${tu.id}/payment`;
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
  const invoice = { invoiceNumber: '', invoiceDate: today, amount: 1200 };
  expect((await page.request.put(payment, { headers, data: invoice })).ok()).toBe(true);
  expect((await page.request.post(`${payment}/issue`, { headers })).ok()).toBe(true);
  await page.reload();
  await expect(state).toContainText('Договір і рахунок готові до передачі');
  await state.getByRole('button', { name: 'Передано замовнику' }).click();
  const handover = page.getByRole('dialog', { name: 'Передано замовнику на ознайомлення' });
  await handover.getByRole('button', { name: 'Зберегти' }).click();
  await expect(state).toContainText(
    `Передано замовнику на ознайомлення ${today.split('-').reverse().join('.')}`,
  );

  // The server keeps the fields and the document it was given.
  const [saved] = (await (
    await page.request.get(`/api/v1/applications/${id}/contracts`, { headers })
  ).json()) as { customerPerson: string; projectDeveloper: string; document: { name: string } }[];
  expect(saved).toMatchObject({
    customerPerson: 'Козлової Тетяни Володимирівни',
    projectDeveloper: 'CUSTOMER',
    document: { name: `Договір № ${contractNumber}.docx` },
  });
});
