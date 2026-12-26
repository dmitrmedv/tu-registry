import { expect, test } from '@playwright/test';
import { ADMIN } from '../support/accounts';
import { apiLogin, createApplication, signIn, uniqueName } from '../support/api';

test('the registry shows, sorts, filters and searches by responses and technical conditions', async ({
  page,
}) => {
  const headers = await apiLogin(page.request, ADMIN);
  const engineerName = uniqueName('Реєстровий Інженер');
  const engineer = (await (
    await page.request.post('/api/v1/engineers', {
      headers,
      data: { fullName: engineerName, department: 'ODESA' },
    })
  ).json()) as { id: string };
  const today = new Date().toLocaleDateString('en-CA', { timeZone: 'Europe/Kyiv' });
  const prefix = uniqueName('ТОВ Реєстр');
  // A whole number since 2026-12-19, unique enough to be searched for.
  const tuNumber = String(100_000_000 + (Date.now() % 900_000_000));

  const answered = await createApplication(page.request, headers, {
    customer: `${prefix} відповідь`,
  });
  const prepared = await createApplication(page.request, headers, {
    customer: `${prefix} ТУ`,
  });
  await createApplication(page.request, headers, { customer: `${prefix} без документів` });
  const response = await page.request.post(`/api/v1/applications/${answered.id}/responses`, {
    headers,
    data: {
      outgoingNumber: '125/01-15',
      responseDate: today,
      engineer: engineer.id,
      description: 'Уточнити площу',
    },
  });
  expect(response.ok(), await response.text()).toBe(true);
  const tu = await page.request.post(`/api/v1/applications/${prepared.id}/technical-conditions`, {
    headers,
    data: {
      tuNumber,
      preparedDate: today,
      engineer: engineer.id,
      gasFlow: 2.5,
      connectionType: 'STANDARD',
      gasPressure: 'LOW',
      connectionPoint: 'UNDERGROUND',
      objectName: 'Житловий будинок',
      functionalPurpose: 'Опалення',
      capacityLocation: 'Газопровід низького тиску по вул. Прикладній',
      objectConnectionPoint: 'Вузол обліку на фасаді будинку',
      meteringPoint: 'Лічильник на фасаді будинку',
    },
  });
  expect(tu.ok(), await tu.text()).toBe(true);

  await signIn(page, ADMIN, `/?q=${encodeURIComponent(prefix)}`);
  const table = page.getByRole('table', { name: 'Реєстр заяв' });
  const rowOf = (customer: string) => table.getByRole('row').filter({ hasText: customer });
  await expect(table.getByRole('row')).toHaveCount(4);
  await expect(rowOf(`${prefix} ТУ`)).toContainText('ТУ підготовлені');
  await expect(rowOf(`${prefix} ТУ`)).toContainText(tuNumber);
  await expect(rowOf(`${prefix} ТУ`)).toContainText(engineerName);
  await expect(rowOf(`${prefix} відповідь`)).toContainText('Уточнення даних');
  await expect(rowOf(`${prefix} без документів`)).toContainText('Не розписано');

  // Sorting by the TU date: the newest first; applications without TU at the end.
  await table.getByRole('button', { name: /^Дата ТУ/ }).click();
  await expect(page).toHaveURL(/sort=-tuDate/);
  await expect(table.getByRole('row').nth(1)).toContainText(`${prefix} ТУ`);

  // «Стан» and «Інженер» in their columns' headers (2026-12-13).
  await table.getByRole('button', { name: /^Фільтр: Стан/ }).click();
  await page
    .getByRole('dialog', { name: 'Фільтр: Стан' })
    .getByRole('radio', { name: 'Уточнення даних' })
    .click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(table.getByRole('row')).toHaveCount(2);
  await expect(table.getByRole('row').nth(1)).toContainText(`${prefix} відповідь`);
  // Removing one filter and choosing another right after: both apply (no wait in between).
  await page.getByRole('button', { name: 'Фільтри (1)' }).click();
  await page.getByRole('button', { name: 'Прибрати фільтр «Стан: Уточнення даних»' }).click();
  await table.getByRole('button', { name: /^Фільтр: Інженер/ }).click();
  await page
    .getByRole('dialog', { name: 'Фільтр: Інженер' })
    .getByRole('radio', { name: engineerName })
    .click();
  await expect(table.getByRole('row')).toHaveCount(3);
  await expect(rowOf(`${prefix} без документів`)).toHaveCount(0);

  // The search box finds the TU number alone.
  await page.goto(`/?q=${encodeURIComponent(tuNumber)}`);
  await expect(table.getByRole('row')).toHaveCount(2);
  await expect(table.getByRole('row').nth(1)).toContainText(`${prefix} ТУ`);

  // Columns: the choice survives a reload.
  await page.getByRole('button', { name: /^Колонки/ }).click();
  await page.getByRole('checkbox', { name: 'Потужність (Q), м³/год' }).check();
  await page.keyboard.press('Escape');
  await expect(table.getByRole('columnheader', { name: /^Q, м³\/год/ })).toBeVisible();
  await page.reload();
  await expect(table.getByRole('columnheader', { name: /^Q, м³\/год/ })).toBeVisible();
  await expect(table.getByRole('row').nth(1)).toContainText('2,5');

  // The gas flow's header filter: a range, applied with Enter; the TU's application only.
  await page.goto(`/?q=${encodeURIComponent(prefix)}`);
  await expect(table.getByRole('row')).toHaveCount(4);
  await table.getByRole('button', { name: /^Фільтр: Потужність/ }).click();
  const flow = page.getByRole('dialog', { name: 'Фільтр: Потужність (Q), м³/год' });
  await flow.getByLabel('Від').fill('2');
  await flow.getByLabel('До').fill('3');
  await flow.getByLabel('До').press('Enter');
  await expect(page).toHaveURL(/flowFrom=2&flowTo=3/);
  await expect(table.getByRole('row')).toHaveCount(2);
  await expect(table.getByRole('row').nth(1)).toContainText(`${prefix} ТУ`);
  // Dates and the gas flow centred (the table's own left alignment does not win).
  await expect(table.getByRole('row').nth(1).getByRole('cell', { name: '2,5' })).toHaveCSS(
    'text-align',
    'center',
  );
  await page.getByRole('button', { name: 'Фільтри (1)' }).click();
  await page
    .getByRole('button', { name: 'Прибрати фільтр «Потужність: від 2 до 3 м³/год»' })
    .click();
  await expect(table.getByRole('row')).toHaveCount(4);
  // Back to the defaults, for the other tests in this shared browser profile.
  await page.getByRole('button', { name: /^Колонки/ }).click();
  await page.getByRole('button', { name: 'Колонки як за замовчуванням' }).click();
});
