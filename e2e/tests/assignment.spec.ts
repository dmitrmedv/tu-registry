import { expect, test } from '@playwright/test';
import { ADMIN } from '../support/accounts';
import { addModule, apiLogin, createApplication, signIn } from '../support/api';

/** The head of the ВТВ chooses who prepares the TU (2026-12-19, decision 104). */
test('the head of the ВТВ, from another department, assigns the engineer in the card', async ({
  page,
  browser,
}) => {
  const headers = await apiLogin(page.request, ADMIN);
  const suffix = Date.now().toString(36);
  // A surname of its own: the card shows engineers short («Гук О.В.», 2026-12-19).
  const engineerName = `Інженер${suffix} Андрій`;
  const engineerShort = `Інженер${suffix} А.`;
  const engineer = await page.request.post('/api/v1/engineers', {
    headers,
    data: { fullName: engineerName, department: 'ODESA' },
  });
  expect(engineer.ok(), await engineer.text()).toBe(true);
  const { id, regNumber } = await createApplication(page.request, headers, {
    department: 'ODESA',
  });

  // A head of the ВТВ in Ренійське: sees Одеське's applications too.
  const login = `head.${suffix}`;
  const created = await page.request.post('/api/v1/users', {
    headers,
    data: { login, fullName: 'Начальник ВТВ', department: 'RENI', role: 'VTV_HEAD' },
  });
  expect(created.ok(), await created.text()).toBe(true);
  const { temporaryPassword } = (await created.json()) as { temporaryPassword: string };
  const headContext = await browser.newContext();
  const headPage = await headContext.newPage();
  const headHeaders = await apiLogin(headPage.request, { login, password: temporaryPassword });
  const changed = await headPage.request.post('/api/v1/auth/change-password', {
    headers: headHeaders,
    data: { currentPassword: temporaryPassword, newPassword: 'head-password-12' },
  });
  expect(changed.ok(), await changed.text()).toBe(true);
  await signIn(headPage, { login, password: 'head-password-12' }, `/applications/${id}`);

  await expect(headPage.getByRole('heading', { name: `Заява ${regNumber}` })).toBeVisible();
  // A button per engineer (mock-up of 2026-12-19); no editing or annulment for the head.
  await expect(headPage.getByRole('link', { name: 'Редагувати' })).toHaveCount(0);
  await expect(headPage.getByRole('button', { name: 'Анулювати' })).toHaveCount(0);
  const choice = headPage.getByRole('group', { name: 'Виконавець' });
  await choice.getByRole('button', { name: engineerShort }).click();
  await expect(headPage.getByText(`Виконавця призначено: ${engineerShort}`)).toBeVisible();
  await expect(choice.getByRole('button', { name: engineerShort })).toHaveAttribute(
    'aria-pressed',
    'true',
  );

  // The head's home is the dashboard (2026-12-19): the application «В роботі», the registry a link.
  await headPage.getByRole('link', { name: 'Підготовка ТУ' }).click();
  await expect(headPage.getByRole('heading', { name: 'Дашборд ВТВ' })).toBeAttached();
  const boardRow = headPage
    .getByRole('table', { name: 'Заяви ВТВ' })
    .getByRole('row')
    .filter({ hasText: regNumber });
  // Shown short there, as «Гук О.В.».
  await expect(boardRow).toContainText(engineerShort);
  await expect(boardRow).toContainText('В роботі');
  await headPage.getByRole('link', { name: 'Реєстр' }).click();
  await expect(headPage).toHaveURL(/\/registry$/);

  // Others' cards show it too.
  await signIn(page, ADMIN, `/applications/${id}`);
  // An admin chooses there too: the engineer is the pressed button.
  await expect(
    page.getByRole('group', { name: 'Виконавець' }).getByRole('button', { name: engineerShort }),
  ).toHaveAttribute('aria-pressed', 'true');
  await headContext.close();

  // The engineer, linked to a user, sees it among «Мої заяви» — and only what is theirs.
  const engineerLogin = `eng.${suffix}`;
  const engineerUser = await page.request.post('/api/v1/users', {
    headers,
    data: { login: engineerLogin, fullName: engineerName, department: 'ODESA', role: 'ENGINEER' },
  });
  expect(engineerUser.ok(), await engineerUser.text()).toBe(true);
  const { user: account, temporaryPassword: engineerPassword } = (await engineerUser.json()) as {
    user: { id: string };
    temporaryPassword: string;
  };
  const engineerId = ((await engineer.json()) as { id: string }).id;
  const linked = await page.request.patch(`/api/v1/engineers/${engineerId}`, {
    headers,
    data: { userId: account.id },
  });
  expect(linked.ok(), await linked.text()).toBe(true);
  const other = await createApplication(page.request, headers, { department: 'ODESA' });

  const engineerContext = await browser.newContext();
  const engineerPage = await engineerContext.newPage();
  const engineerHeaders = await apiLogin(engineerPage.request, {
    login: engineerLogin,
    password: engineerPassword,
  });
  const renewed = await engineerPage.request.post('/api/v1/auth/change-password', {
    headers: engineerHeaders,
    data: { currentPassword: engineerPassword, newPassword: 'engineer-password-12' },
  });
  expect(renewed.ok(), await renewed.text()).toBe(true);
  await signIn(engineerPage, { login: engineerLogin, password: 'engineer-password-12' });
  // The engineer's home is the dashboard with their own applications (2026-12-19).
  await expect(engineerPage.getByRole('heading', { name: 'Мої заяви' })).toBeAttached();
  const board = engineerPage.getByRole('table', { name: 'Заяви ВТВ' });
  await expect(board.getByRole('row').filter({ hasText: regNumber })).toContainText('В роботі');
  await expect(board.getByRole('row').filter({ hasText: other.regNumber })).toHaveCount(0);
  // The registry shows only theirs too.
  await engineerPage.getByRole('link', { name: 'Реєстр' }).click();
  const table = engineerPage.getByRole('table', { name: 'Реєстр заяв' });
  await expect(table.getByRole('link', { name: regNumber })).toBeVisible();
  await expect(table.getByRole('link', { name: other.regNumber })).toHaveCount(0);

  // Past the term (stage 3): a back-dated application, Wed 01.10.2025 — the response was due
  // 08.10.2025. The engineer is warned and cannot save.
  const late = await page.request.post('/api/v1/applications/manual', {
    headers,
    data: {
      customer: `ТОВ Прострочена ${suffix}`,
      phone: '+380671234567',
      settlement: 'м. Одеса',
      areaType: 'URBAN',
      submissionMethod: 'IN_PERSON',
      gasificationType: 'NEW',
      objectAddress: 'вул. Строкова, 1',
      objectType: 'DOMESTIC',
      objectCategory: 'APARTMENT',
      projectDeveloper: 'CUSTOMER',
      connectionContractor: 'GRM_OPERATOR',
      meterInstaller: 'GRM_OPERATOR',
      equipmentSupplier: 'CUSTOMER',
      regDate: '2025-10-01',
      regSeq: String(5000 + Math.floor(Math.random() * 4000)),
    },
  });
  expect(late.ok(), await late.text()).toBe(true);
  const lateApp = (await late.json()) as { id: string; version: number; regNumber: string };
  const lateAssigned = await page.request.put(`/api/v1/applications/${lateApp.id}/assignment`, {
    headers,
    data: { engineerId, version: lateApp.version },
  });
  expect(lateAssigned.ok(), await lateAssigned.text()).toBe(true);
  await engineerPage.goto(`/applications/${lateApp.id}`);
  // The card's title says the TU term has passed (2026-12-26).
  await expect(engineerPage.getByRole('group', { name: 'Стан заяви' })).toContainText(
    'ТУ прострочено',
  );
  await addModule(engineerPage, 'Відповідь');
  const responseDialog = engineerPage.getByRole('dialog', { name: 'Нова відповідь' });
  await responseDialog.getByLabel('Дата відповіді').fill('2025-10-15');
  await expect(responseDialog.getByRole('alert')).toContainText(
    'Строк надання відповіді минув 08.10.2025',
  );
  await expect(responseDialog.getByRole('button', { name: 'Додати' })).toBeDisabled();
  await responseDialog.getByRole('button', { name: 'Закрити' }).click();

  // No «Трекери» for the engineer (2026-12-19): their dashboard, the overdue one first.
  await expect(engineerPage.getByRole('link', { name: /Трекери/ })).toHaveCount(0);
  await engineerPage.getByRole('link', { name: 'Підготовка ТУ' }).click();
  const deadlines = engineerPage.getByRole('table', { name: 'Заяви ВТВ' });
  await expect(deadlines.getByRole('row').nth(1)).toContainText(lateApp.regNumber);
  await expect(deadlines.getByRole('row').nth(1)).toContainText('Прострочено');
  await expect(deadlines).toContainText(regNumber);
  await expect(deadlines).not.toContainText(other.regNumber);
  await engineerContext.close();
});
