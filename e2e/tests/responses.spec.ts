import { readFile } from 'node:fs/promises';
import { expect, test } from '@playwright/test';
import { ADMIN } from '../support/accounts';
import {
  addModule,
  apiLogin,
  assignEngineer,
  createApplication,
  kyivTodayText,
  signIn,
  uniqueName,
} from '../support/api';

const DOCX = Buffer.from('PK\x03\x04 E2E response', 'latin1');

test('responses: added with a Word document and a status, cancelled, another in its place, deleted; the journal links back', async ({
  page,
}) => {
  const headers = await apiLogin(page.request, ADMIN);
  const engineerName = uniqueName('Інженер');
  const engineer = await page.request.post('/api/v1/engineers', {
    headers,
    data: { fullName: engineerName, department: 'ODESA' },
  });
  expect(engineer.ok(), await engineer.text()).toBe(true);
  const { id, regNumber } = await createApplication(page.request, headers, { department: 'ODESA' });
  // The response is written to the application's executor (2026-12-26).
  const engineerId = ((await engineer.json()) as { id: string }).id;
  await assignEngineer(page.request, headers, id, engineerId);
  await signIn(page, ADMIN, `/applications/${id}`);

  // No response yet: no tab, the module is added through «Додати модуль».
  await expect(page.getByRole('tab', { name: 'Заява' })).toBeVisible();
  await expect(page.getByRole('tab', { name: 'Відповідь' })).toHaveCount(0);
  await addModule(page, 'Відповідь');
  const dialog = page.getByRole('dialog', { name: 'Нова відповідь' });
  // The next free number shows by itself (2026-12-26).
  const numberField = dialog.getByLabel('№ Відповіді');
  await expect(numberField).toHaveValue(/^\d+$/);
  const first = await numberField.inputValue();
  await dialog.getByLabel('Перелік зауважень').fill('Уточнити площу будинку');
  await dialog.getByLabel('Файл DOCX').setInputFiles({
    name: 'Відповідь.docx',
    mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    buffer: DOCX,
  });
  await dialog.getByRole('button', { name: 'Додати' }).click();
  await expect(page.getByText(`Відповідь № ${first} додано`)).toBeVisible();

  // Its tab opens; the engineer is shown by surname and initials, the full name on hover.
  await expect(page.getByRole('tab', { name: 'Відповідь' })).toHaveAttribute(
    'aria-selected',
    'true',
  );
  const section = page.getByRole('tabpanel', { name: 'Відповідь' });
  const item = section.getByRole('region', { name: new RegExp(`^Відповідь № ${first} `) });
  await expect(item.getByTitle(engineerName)).toBeVisible();
  await expect(item).toContainText(`Дата реєстрації${kyivTodayText()}`);
  await expect(item).toContainText('Перелік зауваженьУточнити площу будинку');
  // The Word document is downloaded as it was sent.
  const [download] = await Promise.all([
    page.waitForEvent('download'),
    section.getByRole('button', { name: 'Завантажити документ' }).click(),
  ]);
  expect(download.suggestedFilename()).toBe('Відповідь.docx');
  expect(await readFile((await download.path())!)).toEqual(DOCX);

  // Its status is added from its own part (2026-12-11): nothing in the rows until then.
  const status = section.getByRole('region', { name: /^Статус відповіді/ });
  await status.getByRole('button', { name: 'Додати статус відповіді' }).click();
  const statusDialog = page.getByRole('dialog', { name: `Статус відповіді № ${first}` });
  await statusDialog
    .getByLabel('Отримано особисто')
    .fill(kyivTodayText().split('.').reverse().join('-'));
  await statusDialog.getByRole('button', { name: 'Зберегти' }).click();
  await expect(page.getByText(`Статус відповіді № ${first} збережено`)).toBeVisible();
  await expect(status).toContainText(`Отримано особисто${kyivTodayText()}`);
  await expect(status.getByRole('button', { name: 'Змінити статус' })).toBeVisible();

  // What the customer clarified has its own button (2026-12-27): the term goes on from its date.
  const state = page.getByRole('group', { name: 'Стан заяви' });
  await expect(state).toContainText('Уточнення даних');
  await status.getByRole('button', { name: 'Внести уточнення' }).click();
  const clarification = page.getByRole('dialog', { name: `Уточнення до відповіді № ${first}` });
  await expect(clarification.getByText(/^Строк ТУ — до \d\d\.\d\d\.\d{4}$/)).toBeVisible();
  await clarification.getByRole('radio', { name: 'Усно' }).click();
  await clarification.getByLabel('Зміст уточнення').fill('Огляд домовлено');
  await clarification.getByRole('button', { name: 'Зберегти' }).click();
  await expect(page.getByText(`Уточнення до відповіді № ${first} збережено`)).toBeVisible();
  await expect(status).toContainText(`Дата уточнення${kyivTodayText()}`);
  await expect(state).toContainText('ТУ в розробці');
  // Cancelled with a reason: kept struck through, the term waits again.
  await status.getByRole('button', { name: 'Скасувати уточнення' }).click();
  const undo = page.getByRole('dialog', { name: `Скасувати уточнення до відповіді № ${first}?` });
  await undo.getByLabel('Причина скасування').fill('Інша заява');
  await undo.getByRole('button', { name: 'Скасувати уточнення' }).click();
  await expect(status.getByRole('list', { name: 'Скасовані уточнення' })).toContainText(
    'Інша заява',
  );
  await expect(state).toContainText('Уточнення даних');

  // One valid response (2026-12-26): no ＋ until it is cancelled.
  const add = page.getByRole('button', { name: 'Додати відповідь' });
  await expect(add).toHaveCount(0);
  const cancelFirst = async () => {
    await item.getByRole('button', { name: 'Скасувати' }).click();
    const cancel = page.getByRole('dialog', { name: `Скасувати відповідь № ${first}?` });
    await cancel.getByLabel('Причина скасування').fill('Внесено помилково');
    await cancel.getByRole('button', { name: 'Скасувати документ' }).click();
    // The cancelled response keeps its place, muted, with the reason.
    await expect(page.getByText('Скасовано', { exact: true })).toBeVisible();
    await expect(item).toContainText('Внесено помилково');
  };
  await cancelFirst();
  await item.getByRole('button', { name: 'Відновити' }).click();
  await expect(page.getByText('Скасовано', { exact: true })).toHaveCount(0);
  await expect(item.getByRole('button', { name: 'Редагувати' })).toBeVisible();
  await cancelFirst();

  // Another response with ＋ in the header: shown in place of the first, paged with ‹ ›.
  await add.click();
  const next = page.getByRole('dialog', { name: 'Нова відповідь' });
  await expect(next.getByLabel('№ Відповіді')).toHaveValue(/^\d+$/);
  const other = await next.getByLabel('№ Відповіді').inputValue();
  // The cancelled one keeps its number.
  expect(other).not.toBe(first);
  await next.getByLabel('Перелік зауважень').fill('Надати план БТІ');
  await next.getByRole('button', { name: 'Додати' }).click();
  await expect(page.getByText(`Відповідь № ${other} додано`)).toBeVisible();
  const second = section.getByRole('region', { name: new RegExp(`^Відповідь № ${other} `) });
  await expect(second).toBeVisible();
  await expect(item).toHaveCount(0);
  await expect(page.getByText('2 з 2')).toBeVisible();
  await expect(status.getByRole('button', { name: 'Додати статус відповіді' })).toBeVisible();
  // Its parts side by side.
  const [left, right] = [await second.boundingBox(), await status.boundingBox()];
  expect(right!.x).toBeGreaterThan(left!.x + left!.width - 1);
  expect(Math.abs(right!.y - left!.y)).toBeLessThan(1);

  // The cancelled one cannot come back beside it.
  await page.getByRole('button', { name: 'Попередня відповідь' }).click();
  await expect(item).toContainText('Внесено помилково');
  await expect(item.getByRole('button', { name: 'Відновити' })).toHaveCount(0);

  // An admin deletes the second one for good, after confirming.
  await page.getByRole('button', { name: 'Наступна відповідь' }).click();
  await second.getByRole('button', { name: 'Видалити' }).click();
  await page
    .getByRole('dialog', { name: `Видалити відповідь № ${other}?` })
    .getByRole('button', { name: 'Видалити' })
    .click();
  await expect(page.getByText(`Відповідь № ${other} видалено`)).toBeVisible();
  await expect(second).toHaveCount(0);
  await expect(item).toBeVisible();
  await expect(page.getByRole('button', { name: 'Наступна відповідь' })).toHaveCount(0);

  await page.goto('/audit');
  const link = page.getByRole('link', { name: `Відповідь ${first} до заяви ${regNumber}` }).first();
  await expect(link).toBeVisible();
  await link.click();
  await expect(page.getByRole('heading', { name: `Заява ${regNumber}` })).toBeVisible();
});
