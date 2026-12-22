import { expect, test } from '@playwright/test';
import { ADMIN } from '../support/accounts';
import {
  apiLogin,
  chooseSetting,
  createApplication,
  createDesignOrganization,
  NON_STANDARD_CONTRACT_TERMS,
  signIn,
  uniqueName,
} from '../support/api';

const SUPPLIER = {
  name: 'АКЦІОНЕРНЕ ТОВАРИСТВО "ОДЕСАГАЗ"',
  iban: 'UA943281680000000026008121614',
  bank: 'ПАТ "МТБ БАНК"',
  edrpou: '03351208',
  taxNumber: '033512015015',
  address: 'Одеська обл., м. Одеса, вул. Одарія, будинок № 1',
};

/** «Сформувати рахунок» (agreed 2026-12-20): the registry numbers the bill and prints it with the QR code. */
test('the admin keeps the supplier’s details; a line’s bill is made, numbered and opened', async ({
  page,
}) => {
  const headers = await apiLogin(page.request, ADMIN);
  const engineer = (await (
    await page.request.post('/api/v1/engineers', {
      headers,
      data: { fullName: uniqueName('Інженер рахунку'), department: 'ODESA' },
    })
  ).json()) as { id: string };
  const { id } = await createApplication(page.request, headers, { department: 'ODESA' });
  const base = `/api/v1/applications/${id}`;
  const today = new Date().toLocaleDateString('en-CA', { timeZone: 'Europe/Kyiv' });
  await page.request.post(`${base}/technical-conditions`, {
    headers,
    data: {
      tuNumber: '102',
      objectName: 'Житловий будинок',
      functionalPurpose: 'Опалення',
      capacityLocation: 'Газопровід низького тиску',
      objectConnectionPoint: 'Вузол обліку на фасаді',
      meteringPoint: 'Лічильник на фасаді',
      preparedDate: today,
      engineer: engineer.id,
      gasFlow: 3,
      connectionType: 'NON_STANDARD',
      gasPressure: 'LOW',
      connectionPoint: 'ABOVE_GROUND',
    },
  });
  const draft = (await (await page.request.get(`${base}/contracts/draft`, { headers })).json()) as {
    contractNumber: string;
  };
  const contract = (await (
    await page.request.post(`${base}/contracts`, {
      headers,
      data: {
        contractNumber: draft.contractNumber,
        contractDate: today,
        department: 'ODESA',
        customer: 'Франко Іван Якович',
        address: 'м. Одеса, вул. Лесі Українки, 34',
        ...NON_STANDARD_CONTRACT_TERMS,
      },
    })
  ).json()) as { id: string };
  await page.request.post(`${base}/projects`, {
    headers,
    data: {
      approvalNumber: '88',
      approvalDate: today,
      designOrganizationId: (await createDesignOrganization(page.request, headers)).id,
    },
  });
  const invoice = (await (
    await page.request.post(`${base}/invoices`, {
      headers,
      data: {
        agreementNumber: 1,
        invoiceDate: today,
        works: [{ group: 'CONSTRUCTION', name: 'Будівельно-монтажні роботи', amount: 1959.71 }],
      },
    })
  ).json()) as { id: string };
  const bill = await page.request.post(`${base}/bills`, {
    headers,
    data: { invoiceId: invoice.id, contractId: contract.id },
  });
  expect(bill.ok(), await bill.text()).toBe(true);

  // The details, from the settings menu: saved as the admin sees them.
  await signIn(page, ADMIN, '/');
  await chooseSetting(page, 'Реквізити');
  const form = page.getByRole('form', { name: 'Реквізити постачальника' });
  await form.getByLabel(/Назва отримувача/).fill(SUPPLIER.name);
  await form.getByLabel(/^IBAN/).fill(SUPPLIER.iban);
  await form.getByLabel(/^Банк/).fill(SUPPLIER.bank);
  await form.getByLabel(/Код ЄДРПОУ/).fill(SUPPLIER.edrpou);
  await form.getByLabel(/^ІПН/).fill(SUPPLIER.taxNumber);
  await form.getByLabel(/Юридична адреса/).fill(SUPPLIER.address);
  const save = form.getByRole('button', { name: 'Зберегти' });
  // Unchanged details from an earlier run leave nothing to save.
  if (await save.isEnabled()) {
    await save.click();
    await expect(page.getByText('Реквізити збережено')).toBeVisible();
  }

  await page.goto(`/applications/${id}`);
  await page.getByRole('tab', { name: 'Рахунок', exact: true }).click();
  const row = page
    .getByRole('tabpanel', { name: 'Рахунок' })
    .getByRole('row', { name: /Будівельно-монтажні роботи/ });
  const popup = page.waitForEvent('popup');
  await row.getByRole('button', { name: 'Сформувати рахунок: Будівельно-монтажні роботи' }).click();
  await popup;
  // The tab opens within the click; the number comes with the server's answer.
  await expect(
    row.getByRole('button', { name: 'Відкрити рахунок на оплату: Будівельно-монтажні роботи' }),
  ).toBeVisible();

  const [stored] = (await (await page.request.get(`${base}/bills`, { headers })).json()) as {
    lines: { billNumber: string; billDate: string; issue: { purpose: string; amount: number } }[];
  }[];
  const line = stored!.lines[0]!;
  expect(line.billNumber).toMatch(/^\d+$/);
  expect(line.billDate).toBe(today);
  expect(line.issue.amount).toBe(1959.71);
  expect(line.issue.purpose).toContain(`Оплата за рах. № ${line.billNumber}`);
  expect(line.issue.purpose).toContain(`дог. № ${draft.contractNumber}`);
  await expect(row).toContainText(`№ ${line.billNumber} від`);

  // The calculation changed after it: «Сформувати рахунок» again, the same number, the new sum.
  const current = (await (await page.request.get(`${base}/invoices`, { headers })).json()) as {
    id: string;
    version: number;
  }[];
  const changed = await page.request.patch(`${base}/invoices/${invoice.id}`, {
    headers,
    data: {
      agreementNumber: 1,
      invoiceDate: today,
      works: [{ group: 'CONSTRUCTION', name: 'Будівельно-монтажні роботи', amount: 2100 }],
      version: current.find((row) => row.id === invoice.id)!.version,
    },
  });
  expect(changed.ok(), await changed.text()).toBe(true);
  await page.reload();
  await page.getByRole('tab', { name: 'Рахунок', exact: true }).click();
  await expect(row).toContainText('Дані змінились після формування рахунку');
  const again = page.waitForEvent('popup');
  await row.getByRole('button', { name: 'Сформувати рахунок: Будівельно-монтажні роботи' }).click();
  await again;
  await expect(
    row.getByRole('button', { name: 'Відкрити рахунок на оплату: Будівельно-монтажні роботи' }),
  ).toBeVisible();
  await expect(row).not.toContainText('Дані змінились');
  const [remade] = (await (await page.request.get(`${base}/bills`, { headers })).json()) as {
    lines: { billNumber: string; issue: { number: string; amount: number } }[];
  }[];
  expect(remade!.lines[0]!.billNumber).toBe(line.billNumber);
  expect(remade!.lines[0]!.issue).toMatchObject({ number: line.billNumber, amount: 2100 });
});

/** The same button for the payment for the technical conditions (2026-12-20). */
test('the invoice for the technical conditions: numbered by the registry, its bill made and opened', async ({
  page,
}) => {
  const headers = await apiLogin(page.request, ADMIN);
  const supplier = (await (await page.request.get('/api/v1/supplier', { headers })).json()) as {
    details: unknown;
    version: number;
  };
  if (!supplier.details) {
    const put = await page.request.put('/api/v1/supplier', {
      headers,
      data: { ...SUPPLIER, version: supplier.version },
    });
    expect(put.ok(), await put.text()).toBe(true);
  }
  const engineer = (await (
    await page.request.post('/api/v1/engineers', {
      headers,
      data: { fullName: uniqueName('Інженер ТУ'), department: 'ODESA' },
    })
  ).json()) as { id: string };
  const { id } = await createApplication(page.request, headers, { department: 'ODESA' });
  const today = new Date().toLocaleDateString('en-CA', { timeZone: 'Europe/Kyiv' });
  const tu = await page.request.post(`/api/v1/applications/${id}/technical-conditions`, {
    headers,
    data: {
      tuNumber: '79',
      objectName: 'Житловий будинок',
      functionalPurpose: 'Опалення',
      capacityLocation: 'Газопровід низького тиску',
      objectConnectionPoint: 'Вузол обліку на фасаді',
      meteringPoint: 'Лічильник на фасаді',
      preparedDate: today,
      engineer: engineer.id,
      gasFlow: 3,
      connectionType: 'NON_STANDARD',
      gasPressure: 'LOW',
      connectionPoint: 'ABOVE_GROUND',
    },
  });
  expect(tu.ok(), await tu.text()).toBe(true);
  await signIn(page, ADMIN, `/applications/${id}?tab=tu`);
  const payment = page.getByRole('region', { name: 'Оплата за технічні умови' });

  // No number: the registry gives it on «Зберегти».
  await payment.getByRole('button', { name: 'Додати рахунок' }).click();
  const dialog = page.getByRole('dialog', { name: 'Інформація про рахунок' });
  await expect(dialog.getByText('Порожнім — № видасть реєстр')).toBeVisible();
  await dialog.getByLabel('Сума, грн').fill('1 200');
  await dialog.getByRole('button', { name: 'Зберегти' }).click();
  await expect(page.getByText(/^Рахунок № \d+ збережено$/)).toBeVisible();

  const invoice = payment.getByRole('region', { name: 'Рахунок' });
  const popup = page.waitForEvent('popup');
  await invoice.getByRole('button', { name: 'Сформувати рахунок' }).click();
  await popup;
  await expect(invoice.getByRole('button', { name: 'Рахунок PDF' })).toBeVisible();

  const [stored] = (await (
    await page.request.get(`/api/v1/applications/${id}/technical-conditions`, { headers })
  ).json()) as { payment: { invoiceNumber: string; issue: { purpose: string; vat: number } } }[];
  expect(stored!.payment.issue.vat).toBe(200);
  expect(stored!.payment.issue.purpose).toMatch(
    new RegExp(`^рахунок № ${stored!.payment.invoiceNumber} від .+, Підготовка ТУ № 79 від `),
  );
  expect(stored!.payment.issue.purpose.length).toBeLessThanOrEqual(255);

  // A change after it: «Сформувати рахунок» again, the same number, the new sum.
  await invoice.getByRole('button', { name: 'Редагувати рахунок' }).click();
  const editing = page.getByRole('dialog', {
    name: `Рахунок № ${stored!.payment.invoiceNumber}`,
  });
  await editing.getByLabel('Сума, грн').fill('1 500');
  await editing.getByRole('button', { name: 'Зберегти' }).click();
  await expect(editing).toBeHidden();
  await expect(invoice).toContainText('Дані змінились після формування рахунку');
  const again = page.waitForEvent('popup');
  await invoice.getByRole('button', { name: 'Сформувати рахунок' }).click();
  await again;
  await expect(invoice.getByRole('button', { name: 'Рахунок PDF' })).toBeVisible();
  await expect(invoice).not.toContainText('Дані змінились');
  const [remade] = (await (
    await page.request.get(`/api/v1/applications/${id}/technical-conditions`, { headers })
  ).json()) as { payment: { invoiceNumber: string; issue: { number: string; amount: number } } }[];
  expect(remade!.payment.issue).toMatchObject({
    number: stored!.payment.invoiceNumber,
    amount: 1500,
  });
});
