import { expect, test } from '@playwright/test';
import { ADMIN } from '../support/accounts';
import {
  addModule,
  apiLogin,
  assignEngineer,
  createApplication,
  fillTuPointsAndDocument,
  kyivTodayText,
  signIn,
  uniqueName,
} from '../support/api';

test('technical conditions after a response: one valid set, replaced only after cancelling', async ({
  page,
}) => {
  const headers = await apiLogin(page.request, ADMIN);
  const engineerName = uniqueName('Інженер ТУ');
  const engineer = (await (
    await page.request.post('/api/v1/engineers', {
      headers,
      data: { fullName: engineerName, department: 'ODESA' },
    })
  ).json()) as { id: string };
  const { id, regNumber } = await createApplication(page.request, headers, {
    department: 'ODESA',
  });
  // A response first, and the documents it asked for came the same day.
  const today = new Date().toLocaleDateString('en-CA', { timeZone: 'Europe/Kyiv' });
  const response = (await (
    await page.request.post(`/api/v1/applications/${id}/responses`, {
      headers,
      data: {
        responseDate: today,
        engineer: engineer.id,
        description: 'Уточнити площу',
      },
    })
  ).json()) as { id: string; outgoingNumber: string };
  await page.request.patch(`/api/v1/applications/${id}/responses/${response.id}`, {
    headers,
    data: { version: 1, clarification: { method: 'ORAL', date: today, note: 'Уточнено' } },
  });
  // The conditions are written to the executor (2026-12-19).
  await assignEngineer(page.request, headers, id, engineer.id);
  await signIn(page, ADMIN, `/applications/${id}`);
  const title = page.getByRole('heading', { level: 1 }).locator('..');
  /** The stage as the server derives it (the card's title no longer shows it). */
  const stage = async () =>
    (
      (await (
        await page.request.get(`/api/v1/applications/${id}`, {
          headers: await apiLogin(page.request, ADMIN),
        })
      ).json()) as { stage: string }
    ).stage;
  // Answered, and the documents asked for came: processing goes on.
  expect(await stage()).toBe('IN_PROGRESS');

  await expect(page.getByRole('tab', { name: 'ТУ' })).toHaveCount(0);
  const section = page.getByRole('tabpanel', { name: 'ТУ' });
  /**
   * `open` opens the form: «Додати модуль» for the first set, ＋ in the tab after that. Without
   * `tuNumber` «Реєстрація ТУ» gives it (2026-12-19); the number is returned.
   */
  const addTu = async (tuNumber: string | null, gasFlow: string, open: () => Promise<void>) => {
    await open();
    // Today by default (2026-12-19); a page like the application's (2026-12-12).
    await expect(page.getByLabel('Дата ТУ')).toHaveValue(today);
    const register = page.getByRole('button', { name: 'Реєстрація ТУ' });
    await expect(register).toBeDisabled();
    // As tall as the number field and on its line (2026-12-19).
    const [button, field] = await Promise.all([
      register.boundingBox(),
      page.getByLabel('Номер ТУ').boundingBox(),
    ]);
    expect(Math.round(button!.height)).toBe(Math.round(field!.height));
    expect(Math.round(button!.y)).toBe(Math.round(field!.y));
    // Still on the line with a message under the date (a Sunday, 2026-12-20).
    await page.getByLabel('Дата ТУ').fill('2026-11-15');
    await expect(page.getByText('Неробочий день!')).toBeVisible();
    const moved = await register.boundingBox();
    expect(Math.round(moved!.y)).toBe(Math.round(field!.y));
    await page.getByLabel('Дата ТУ').fill(today);
    await page.getByLabel('Назва', { exact: true }).fill('Житловий будинок');
    await page.getByLabel('Функціональне призначення').fill('Опалення, гаряче водопостачання');
    await page.getByLabel('Q, м³/год').fill(gasFlow);
    await page.getByRole('radio', { name: 'Нестандартне (збільшення потужності)' }).check();
    await page.getByRole('radio', { name: 'Середній' }).check();
    await page.getByRole('radio', { name: 'Надземний' }).check();
    await fillTuPointsAndDocument(page);
    if (tuNumber) {
      await page.getByLabel('Номер ТУ').fill(tuNumber);
    } else {
      // The smallest free number of the year in the department.
      await register.click();
      await expect(page.getByLabel('Номер ТУ')).toHaveValue(/^\d+$/);
      // Number and date there: nothing left to register.
      await expect(register).toBeDisabled();
    }
    const number = await page.getByLabel('Номер ТУ').inputValue();
    await page.getByRole('button', { name: 'Внести ТУ' }).click();
    await expect(page.getByText(`Технічні умови № ${number} додано`)).toBeVisible();
    return number;
  };

  await addTu('32', '12,5', () => addModule(page, 'Технічні умови'));
  // The card's title shows no stage (the registry does).
  await expect(title).not.toContainText('ТУ підготовлені');
  await expect.poll(stage).toBe('TU_PREPARED');
  const first = section.getByRole('region', { name: /^Технічні умови № 32/ });
  await expect(first).toContainText('Нестандартне (збільшення потужності)');
  await expect(first).toContainText('Потужність12,5 м³/год');
  // The customer and address of the conditions: from the application unless changed.
  await expect(first).toContainText('Адресам. Київ, вул. Тестова, 1');
  await expect(first).toContainText('ОбʼєктОпалення, гаряче водопостачання');
  await expect(first).not.toContainText('Назва');
  // One valid set: no second «Додати ТУ» until this one is cancelled; no module left to add.
  await expect(page.getByRole('link', { name: 'Додати ТУ' })).toHaveCount(0);
  // Both modules with documents are there and cannot be added again; «Договір», «Проєкт», «Рахунок», «Договір субпідряду», «Монтаж» and «Врізка» are still empty.
  await page.getByRole('button', { name: 'Додати модуль' }).click();
  const modules = page.getByRole('dialog', { name: 'Додати модуль' }).getByRole('list');
  await expect(modules.getByRole('button')).toHaveCount(9);
  await expect(modules.getByRole('button', { name: 'Відповідь' })).toBeDisabled();
  await expect(modules.getByRole('button', { name: 'Технічні умови' })).toBeDisabled();
  await expect(modules.getByRole('button', { name: 'Договір', exact: true })).toBeEnabled();
  await expect(modules.getByRole('button', { name: 'Проєкт' })).toBeEnabled();
  await expect(modules.getByRole('button', { name: 'Розрахунок', exact: true })).toBeEnabled();
  await expect(modules.getByRole('button', { name: 'Рахунок', exact: true })).toBeEnabled();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog')).toHaveCount(0);
  // The response stays in its tab, with its documents.
  await page.getByRole('tab', { name: 'Відповідь' }).click();
  await expect(page.getByRole('tabpanel', { name: 'Відповідь' })).toContainText(
    `УточненняУсноДата уточнення${kyivTodayText()}`,
  );
  await page.getByRole('tab', { name: 'ТУ' }).click();

  await section.getByRole('button', { name: 'Скасувати' }).click();
  const cancel = page.getByRole('dialog', { name: 'Скасувати технічні умови № 32?' });
  await cancel.getByLabel('Причина скасування').fill('Помилка в розрахунку');
  await cancel.getByRole('button', { name: 'Скасувати документ' }).click();
  await expect(section.getByRole('region', { name: /^Технічні умови № 32/ })).toContainText(
    'Скасовано',
  );
  await expect.poll(stage).toBe('IN_PROGRESS');

  // Registered with the button; numbers are not used twice in a year, a cancelled set's kept.
  const second = await addTu(null, '13', () =>
    page.getByRole('link', { name: 'Додати ТУ' }).click(),
  );
  await expect(
    section.getByRole('region', { name: new RegExp(`^Технічні умови № ${second}(\\D|$)`) }),
  ).toBeVisible();
  // The cancelled set is a page back in the same frame.
  await page.getByRole('button', { name: 'Попередні ТУ' }).click();
  await expect(section.getByRole('region', { name: /^Технічні умови № 32/ })).toContainText(
    'Скасовано',
  );
  await page.getByRole('button', { name: 'Наступні ТУ' }).click();

  // Saved conditions are edited on their own page (no scan there since 2026-12-19).
  await section.getByRole('link', { name: 'Редагувати' }).click();
  await expect(
    page.getByRole('heading', { name: new RegExp(`Редагування ТУ № ${second}(\\D|$)`) }),
  ).toBeVisible();
  await expect(page.getByLabel('PDF-файл скану')).toHaveCount(0);
  await page.getByLabel('Q, м³/год').fill('14,5');
  await page.getByRole('button', { name: 'Зберегти' }).click();
  await expect(page.getByText(`Технічні умови № ${second} збережено`)).toBeVisible();
  const valid = section.getByRole('region', {
    name: new RegExp(`^Технічні умови № ${second}(\\D|$)`),
  });
  await expect(valid).toContainText('Потужність14,5 м³/год');
  // The Word document chosen with the conditions: looked at from their frame (2026-12-21).
  const view = section.getByRole('link', { name: 'Перегляд ТУ: ТУ.docx' });
  await expect(view).toHaveAttribute('target', '_blank');
  await expect(view).toHaveAttribute('href', /\/technical-conditions\/[a-f\d]{24}\/document$/);

  // The timeline: registration, response, documents, the cancelled TU and the valid one.
  const history = page.getByRole('region', { name: 'Історія опрацювання' });
  const events = history.getByRole('listitem', { name: /, \d\d\.\d\d\.\d{4}$/ });
  await expect(events).toHaveCount(5);
  await expect(events.nth(0)).toContainText(`Заява № ${regNumber}`);
  await expect(events.nth(1)).toContainText(`Відповідь № ${response.outgoingNumber}`);
  await expect(events.nth(2)).toContainText('Уточнення');
  await expect(events.nth(3)).toContainText('скасовано');
  await expect(events.nth(4)).toContainText(new RegExp(`Технічні умови № ${second}(\\D|$)`));

  await page.goto('/audit');
  await expect(
    page.getByRole('link', { name: `ТУ ${second} до заяви ${regNumber}` }).first(),
  ).toBeVisible();
});
