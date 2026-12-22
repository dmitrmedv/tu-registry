import { readFile } from 'node:fs/promises';
import { expect, test } from '@playwright/test';
import { ADMIN } from '../support/accounts';
import { chooseResponsibleParties, signIn, uniqueName } from '../support/api';

test('registers an application under the next number and finds it in the registry', async ({
  page,
}) => {
  await signIn(page, ADMIN, '/applications/new');
  const customer = uniqueName('ТОВ E2E');

  await page.getByRole('textbox', { name: /^Замовник( \*)?$/ }).fill(customer);
  await page.getByLabel('Телефон', { exact: true }).fill('067 123 45 67');
  await page.getByLabel('Адреса', { exact: true }).fill('м. Київ, вул. Тестова, 1');
  await page.getByRole('radio', { name: 'Нова газифікація' }).check();
  await page.getByRole('radio', { name: 'Міська' }).check();
  await page.getByRole('radio', { name: 'Особисто' }).check();
  await page.getByRole('radio', { name: 'Побутовий', exact: true }).check();
  await page.getByLabel('Категорія обʼєкта').selectOption({ label: 'Житловий будинок' });
  await chooseResponsibleParties(page);
  await page.getByLabel('Коментар', { exact: true }).fill('Подано особисто');
  await page.getByRole('button', { name: 'Внести заяву' }).click();

  // The registry opens with a notification of the number (agreed 2026-11-18).
  const result = page.getByText('Заяву зареєстровано:');
  await expect(result).toBeVisible();
  await expect(page).toHaveURL(/\/$/);
  const regNumber = /: (\S+) від/.exec((await result.textContent()) ?? '')?.[1] ?? '';
  expect(regNumber).toMatch(/^\d+т\/\d{2}-8$/); // the admin is in Одеське (code 8)

  await page.getByRole('link', { name: 'На головну' }).click();
  await page.getByRole('searchbox', { name: 'Пошук' }).fill(customer);

  const table = page.getByRole('table', { name: 'Реєстр заяв' });
  await expect(table.getByRole('row')).toHaveCount(2); // header + the new application
  await expect(table.getByRole('link', { name: regNumber })).toBeVisible();
  await expect(table.getByRole('cell', { name: 'Побутовий' })).toBeVisible();
  await expect(table.getByRole('cell', { name: 'м. Київ' })).toBeVisible();
  await expect(table.getByRole('cell', { name: 'Не розписано' })).toBeVisible();

  // The same box finds it by number; a click anywhere on the row opens the card.
  await page.getByRole('searchbox', { name: 'Пошук' }).fill(regNumber);
  await expect(table.getByRole('row')).toHaveCount(2);
  await table.getByRole('cell', { name: customer }).click();
  await expect(page.getByRole('heading', { name: `Заява ${regNumber}` })).toBeVisible();
  // How it came in (2026-12-17).
  await expect(page.getByText('Спосіб наданняОсобисто')).toBeVisible();
});

test('enters a back-dated application under the number typed by hand', async ({ page }) => {
  await signIn(page, ADMIN, '/applications/new');

  await page.getByRole('textbox', { name: /^Замовник( \*)?$/ }).fill(uniqueName('ТОВ Архів'));
  await page.getByLabel('Телефон', { exact: true }).fill('+380 50 111 22 33');
  await page.getByLabel('Адреса', { exact: true }).fill('м. Одеса, вул. Архівна, 7');
  await page.getByRole('radio', { name: 'Нова газифікація' }).check();
  await page.getByRole('radio', { name: 'Міська' }).check();
  await page.getByRole('radio', { name: 'Особисто' }).check();
  await page.getByRole('radio', { name: 'Непобутовий' }).check();
  await page.getByLabel('Категорія обʼєкта').selectOption({ label: 'Інше' });
  await chooseResponsibleParties(page);
  await page.getByLabel('Уточніть категорію').fill('Котельня');
  await page.getByRole('switch', { name: 'Ручне встановлення дати' }).check();
  await page.getByLabel('Дата реєстрації').fill('2024-05-10');
  await page.getByLabel('Порядковий номер').fill('14');

  // Only digits are typed: «т» and the year come from the date, availability is checked live.
  await expect(page.getByText('Номер реєстрації: 14т/24-8 — вільний')).toBeVisible();
  await page.getByRole('button', { name: 'Внести заяву' }).click();

  await expect(page.getByText('Заяву внесено вручну: 14т/24-8 від 10.05.2024')).toBeVisible();
});

test('registers an application with a scan of the documents and opens it from the card', async ({
  page,
  context,
}) => {
  await signIn(page, ADMIN, '/applications/new');
  const customer = uniqueName('ТОВ Зі сканом');

  await page.getByLabel('PDF-файл скану').setInputFiles({
    name: 'Пакет документів.pdf',
    mimeType: 'application/pdf',
    buffer: Buffer.from('%PDF-1.4\n1 0 obj << /Type /Catalog >> endobj\ntrailer << >>\n%%EOF\n'),
  });
  await expect(page.getByRole('region', { name: 'Скан додано' })).toBeVisible();
  await page.getByRole('textbox', { name: /^Замовник( \*)?$/ }).fill(customer);
  await page.getByLabel('Телефон', { exact: true }).fill('067 123 45 67');
  await page.getByLabel('Адреса', { exact: true }).fill('м. Київ, вул. Сканова, 1');
  await page.getByRole('radio', { name: 'Нова газифікація' }).check();
  await page.getByRole('radio', { name: 'Міська' }).check();
  await page.getByRole('radio', { name: 'Особисто' }).check();
  await page.getByRole('radio', { name: 'Побутовий', exact: true }).check();
  await page.getByLabel('Категорія обʼєкта').selectOption({ label: 'Квартира' });
  await chooseResponsibleParties(page);
  await page.getByRole('button', { name: 'Внести заяву' }).click();

  await expect(page.getByText(/^Заяву зареєстровано: .+\. Скан додано\.$/)).toBeVisible();

  await page.goto(`/?q=${encodeURIComponent(customer)}`);
  await page
    .getByRole('table', { name: 'Реєстр заяв' })
    .getByRole('cell', { name: customer })
    .click();
  const [pdfTab] = await Promise.all([
    context.waitForEvent('page'),
    page.getByRole('button', { name: 'Відкрити скан' }).click(),
  ]);
  // A real Chrome shows the PDF in the tab; the headless shell used in tests has no PDF viewer
  // and turns it into a download. Either way, the tab must receive the PDF itself.
  const head = await Promise.race([
    pdfTab
      .waitForEvent('download')
      .then(async (download) =>
        (await readFile((await download.path())!)).subarray(0, 5).toString('latin1'),
      ),
    expect
      .poll(() => pdfTab.url())
      .toMatch(/^blob:/)
      .then(() => '%PDF-'),
  ]);
  expect(head).toBe('%PDF-');
});
