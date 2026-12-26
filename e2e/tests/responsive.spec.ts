import { expect, test, type Page } from '@playwright/test';
import { ADMIN } from '../support/accounts';
import { apiLogin, createApplication, uniqueName } from '../support/api';

test.use({ viewport: { width: 375, height: 812 } });

/** Wide tables may scroll inside their own container, but never the whole page. */
async function expectNoPageScroll(page: Page) {
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  expect(overflow).toBeLessThanOrEqual(0);
}

test('every page fits a 375 px phone screen', async ({ page }, testInfo) => {
  const headers = await apiLogin(page.request, ADMIN);
  const { id } = await createApplication(page.request, headers, {
    customer: uniqueName('ТОВ «Дуже довга назва замовника для перевірки переносу»'),
    email: 'very.long.email.address.for.wrapping@example.com.ua',
    settlement: 'с. Велика Димерка Броварського району Київської області',
    objectAddress: 'вул. Центральна, 125',
    areaType: 'RURAL',
    submissionMethod: 'IN_PERSON',
    gasificationType: 'NEW',
    objectCategory: 'OTHER',
    objectCategoryOther: 'Модульна котельня багатоквартирного житлового комплексу',
    comment: 'Довгий коментар без пробілів: ' + 'ДокументиПоданоНеповністю'.repeat(4),
  });

  // A response and technical conditions with long values, so the card's document sections
  // are measured too.
  const engineer = await page.request.post('/api/v1/engineers', {
    headers,
    data: { fullName: uniqueName('Довгоіменний Інженер Перевірки Переносу'), department: 'ODESA' },
  });
  const today = new Date().toLocaleDateString('en-CA', { timeZone: 'Europe/Kyiv' });
  const response = await page.request.post(`/api/v1/applications/${id}/responses`, {
    headers,
    data: {
      outgoingNumber: '12345/01-15/2026-ДОВГИЙ-НОМЕР-ВИХІДНОГО',
      description: 'Уточнити площу будинку',
      responseDate: today,
      engineer: ((await engineer.json()) as { id: string }).id,
    },
  });
  expect(response.ok(), await response.text()).toBe(true);
  const tu = await page.request.post(`/api/v1/applications/${id}/technical-conditions`, {
    headers,
    data: {
      tuNumber: '123456789',
      objectName: 'Житловий будинок',
      functionalPurpose: 'Опалення, гаряче водопостачання, приготування їжі',
      capacityLocation: 'Газопровід низького тиску по вул. Прикладній',
      objectConnectionPoint: 'Вузол обліку на фасаді будинку',
      meteringPoint: 'Лічильник на фасаді будинку',
      preparedDate: today,
      engineer: ((await engineer.json()) as { id: string }).id,
      gasFlow: 99999.999,
      connectionType: 'NON_STANDARD_CAPACITY',
      gasPressure: 'MEDIUM',
      connectionPoint: 'ABOVE_GROUND',
    },
  });
  expect(tu.ok(), await tu.text()).toBe(true);

  const pages: [string, string][] = [
    ['/', 'Реєстр заяв'],
    ['/applications/new', 'Нова заява'],
    [`/applications/${id}`, 'Заява'],
    [`/applications/${id}/edit`, 'Редагування'],
    ['/users', 'Користувачі'],
    ['/audit', 'Журнал'],
    ['/engineers', 'Інженери'],
    ['/calendar', 'Календар робочих днів'],
    ['/change-password', 'Зміна пароля'],
  ];
  for (const [path, heading] of pages) {
    await page.goto(path);
    await expect(page.getByRole('heading', { level: 1, name: heading })).toBeVisible();
    // Measure the loaded content, not the spinner (every spinner announces itself).
    await expect(
      page.getByRole('status').filter({ hasText: /Завантаження|Визначення/ }),
    ).toHaveCount(0);
    await testInfo.attach(path, {
      body: await page.screenshot({ fullPage: true }),
      contentType: 'image/png',
    });
    await expectNoPageScroll(page);
  }
});
