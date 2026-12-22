import { expect, type APIRequestContext, type Page } from '@playwright/test';

export type Credentials = { login: string; password: string };

/** Logs in through the API; the refresh cookie lands in the request's cookie jar. */
export async function apiLogin(request: APIRequestContext, credentials: Credentials) {
  const response = await request.post('/api/v1/auth/login', {
    data: { login: credentials.login, password: credentials.password },
  });
  expect(response.ok(), await response.text()).toBe(true);
  const { accessToken } = (await response.json()) as { accessToken: string };
  return { Authorization: `Bearer ${accessToken}` };
}

/**
 * Starts a page already signed in: page.request shares cookies with the browser context,
 * so the app restores the session from the refresh cookie on load. Faster than the form,
 * which has its own test in auth.spec.ts.
 *
 * Loading the app rotates the session, which ends the access token from apiLogin: make any
 * direct API calls before this.
 */
export async function signIn(page: Page, credentials: Credentials, path = '/') {
  await apiLogin(page.request, credentials);
  await page.goto(path);
}

/** Unique per call, so tests can find their own records in the shared database. */
export function uniqueName(prefix: string) {
  return `${prefix} ${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
}

type Headers = Awaited<ReturnType<typeof apiLogin>>;

/**
 * Registers an application through the API, for tests about what happens after registration
 * (registration itself is tested through the form). Call before the page loads the app.
 */
export async function createApplication(
  request: APIRequestContext,
  headers: Headers,
  overrides: Record<string, unknown> = {},
) {
  const response = await request.post('/api/v1/applications', {
    headers,
    data: {
      customer: uniqueName('ТОВ E2E'),
      phone: '+380671234567',
      settlement: 'м. Київ',
      areaType: 'URBAN',
      submissionMethod: 'IN_PERSON',
      gasificationType: 'NEW',
      objectAddress: 'вул. Тестова, 1',
      objectType: 'DOMESTIC',
      objectCategory: 'RESIDENTIAL_HOUSE',
      projectDeveloper: 'CUSTOMER',
      connectionContractor: 'GRM_OPERATOR',
      meterInstaller: 'GRM_OPERATOR',
      equipmentSupplier: 'CUSTOMER',
      ...overrides,
    },
  });
  expect(response.ok(), await response.text()).toBe(true);
  return (await response.json()) as { id: string; regNumber: string };
}

/**
 * Adds a design organization to the register through the API (an admin's headers), licensed
 * to 2030 unless told otherwise: its id and name, for a project.
 */
export async function createDesignOrganization(
  request: APIRequestContext,
  headers: Headers,
  licenseValidUntil = '2030-12-31',
) {
  const response = await request.post('/api/v1/design-organizations', {
    headers,
    data: { name: uniqueName('ТОВ «Проєктбуд»'), licenseValidUntil },
  });
  expect(response.ok(), await response.text()).toBe(true);
  return (await response.json()) as { id: string; name: string };
}

/** Opens the header's "Налаштування" menu and picks an item. */
export async function chooseSetting(page: Page, item: string) {
  await page.getByRole('button', { name: /^Налаштування/ }).click();
  await page.getByRole('menuitem', { name: item }).click();
}

/** «Додати модуль» in the application card → the module in its dialog. */
export async function addModule(page: Page, item: string) {
  await page.getByRole('button', { name: 'Додати модуль' }).click();
  await page
    .getByRole('dialog', { name: 'Додати модуль' })
    .getByRole('button', { name: item, exact: true })
    .click();
}

/** Today in Kyiv as the card shows it: 17.11.2026. */
export const kyivTodayText = () =>
  new Date().toLocaleDateString('uk-UA', {
    timeZone: 'Europe/Kyiv',
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
  });

/** Who does each part of the connection (2026-12-11): required in the application form. */
export async function chooseResponsibleParties(page: Page) {
  for (const [group, option] of [
    ['Розробник проєкту', 'Замовник'],
    ['Виконавець робіт', 'Оператор ГРМ'],
    ['Облаштування ВОГ', 'Оператор ГРМ'],
    ['Поставка обладнання', 'Замовник'],
  ]) {
    await page.getByRole('group', { name: group }).getByRole('radio', { name: option }).check();
  }
}

/**
 * A non-standard connection's contract asks for these too (2026-12-16): for the specs that make
 * one through the API on their way to something else.
 */
export const NON_STANDARD_CONTRACT_TERMS = {
  customerPerson: 'Франка Івана Яковича',
  customerBasis: 'права власності',
  capacityLocation: 'діючому сталевому розподільчому газопроводі низького тиску',
  connectionLocation: 'діючому газопроводі-вводі низького тиску (підйом із землі)',
  meteringLocation: 'встановити на межі балансової належності до обʼєкта замовника',
  projectDeveloper: 'CUSTOMER',
  meterInstaller: 'GRM_OPERATOR',
};

/**
 * Assigns the application's executor (2026-12-19): technical conditions are written to them, so
 * they come first.
 */
export async function assignEngineer(
  request: APIRequestContext,
  headers: Headers,
  applicationId: string,
  engineerId: string,
) {
  const url = `/api/v1/applications/${applicationId}`;
  const { version } = (await (await request.get(url, { headers })).json()) as { version: number };
  const res = await request.put(`${url}/assignment`, { headers, data: { engineerId, version } });
  if (!res.ok()) throw new Error(`Assignment failed: ${res.status()} ${await res.text()}`);
}

/**
 * The technical conditions' points and their Word document (2026-12-19), on the TU form.
 */
export async function fillTuPointsAndDocument(page: Page) {
  await page.getByLabel('Місце забезпечення потужності').fill('Газопровід по вул. Прикладній');
  await page.getByLabel('Точка приєднання обʼєкта').fill('Фасад будинку');
  await page.getByLabel('Прогнозована точка вимірювання').fill('Лічильник на фасаді');
  await page.getByLabel('Файл DOCX').setInputFiles({
    name: 'ТУ.docx',
    mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    buffer: Buffer.from('PK\u0003\u0004e2e', 'latin1'),
  });
}
