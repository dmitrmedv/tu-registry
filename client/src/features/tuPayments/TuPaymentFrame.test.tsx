import {
  kyivCalendarDate,
  type TechnicalConditionsDto,
  type TuPaymentDto,
  type UserDto,
} from '@tu-registry/shared';
import { fireEvent, screen, within } from '@testing-library/react';
import { http as mock, HttpResponse } from 'msw';
import { describe, expect, it, vi } from 'vitest';
import { makeApplication, makePdf, makeProcessing, makeTechnicalConditions } from '@/test/fixtures';
import { renderApp } from '@/test/renderApp';
import { makeUser, server, signedInAs } from '@/test/server';

// The PDF itself is checked in bills/billPdf.test.ts; here only what it is made from.
const madePdfs = vi.hoisted(() => [] as unknown[]);
vi.mock('@/features/bills/billPdf', () => ({
  billPdf: async (issue: unknown) => {
    madePdfs.push(issue);
    return new Blob(['%PDF-1.4']);
  },
}));

const owner = makeUser({ id: 'owner000000000000000001', role: 'USER' });
const admin = makeUser({ id: 'admin000000000000000001', role: 'ADMIN' });
const APP = makeApplication();
const TU = `*/api/v1/applications/${APP.id}/technical-conditions`;
const TU_ID = 'tu000000000000000000001';
const PAYMENT = `${TU}/${TU_ID}/payment`;

const makePayment = (overrides: Partial<TuPaymentDto> = {}): TuPaymentDto => ({
  id: 'pay00000000000000000001',
  invoiceNumber: '125/Б',
  invoiceDate: '2026-03-23',
  amount: 1234.5,
  paidDate: null,
  paidAmount: null,
  actTransferMonth: null,
  invoiceScan: null,
  receiptScan: null,
  actScan: null,
  contractNumber: null,
  contractDate: null,
  payer: null,
  contractScan: null,
  contractDocument: null,
  issue: null,
  issueOutdated: false,
  createdBy: { id: owner.id, fullName: 'Олена Коваль' },
  createdAt: '2026-03-23T09:00:00.000Z',
  version: 1,
  ...overrides,
});
const scan = (name: string) => ({
  name,
  size: 2048,
  uploadedAt: '2026-03-24T09:00:00.000Z',
  uploadedBy: { id: owner.id, fullName: 'Олена Коваль' },
});

function openCard(
  payment: TuPaymentDto | null,
  user: UserDto = owner,
  connectionType: TechnicalConditionsDto['connectionType'] = 'NON_STANDARD',
) {
  const current = { tu: makeTechnicalConditions({ connectionType, payment }) };
  server.use(
    signedInAs(user),
    mock.get(`*/api/v1/applications/${APP.id}`, () => HttpResponse.json(APP)),
    mock.get(`*/api/v1/applications/${APP.id}/processing`, () =>
      HttpResponse.json(makeProcessing()),
    ),
    mock.get(`*/api/v1/applications/${APP.id}/history`, () => HttpResponse.json([])),
    mock.get(`*/api/v1/applications/${APP.id}/responses`, () => HttpResponse.json([])),
    mock.get(TU, () => HttpResponse.json([current.tu])),
    mock.get(`*/api/v1/applications/${APP.id}/contracts`, () => HttpResponse.json([])),
    mock.get(`${PAYMENT}/next-contract-number`, () => HttpResponse.json({ contractNumber: 7 })),
  );
  return { ...renderApp(`/applications/${APP.id}?tab=tu`), current };
}

/** The invoice on its page (Figma 301:839, 2026-12-23). */
const invoicePage = () => screen.findByRole('region', { name: 'Рахунок за ТУ' });
const frame = () => screen.findByRole('region', { name: 'Оплата за технічні умови' });
const MONTH = 'Місяць здачі акта';
// user-event types into date fields only; a month field takes its value whole.
const setMonth = (dialog: HTMLElement, value: string) =>
  fireEvent.change(within(dialog).getByLabelText(MONTH), { target: { value } });
const withPayment = (current: { tu: TechnicalConditionsDto }, payment: TuPaymentDto) => {
  current.tu = makeTechnicalConditions({ connectionType: 'NON_STANDARD', payment });
  return HttpResponse.json(current.tu);
};

describe('payment for technical conditions', () => {
  it('«Вартість ТУ»: an item of the price protocol first, its price the invoice’s sum (2026-12-21)', async () => {
    const { user, current } = openCard(null, admin);
    const protocol = {
      id: 'a'.repeat(24),
      number: '20',
      approvedDate: '2025-05-26',
      usedBy: 0,
      version: 1,
      items: [
        {
          id: 'b'.repeat(24),
          code: '1.1',
          name: 'Приєднання промислового підприємства',
          price: 5617.42,
        },
        { id: 'c'.repeat(24), code: '1.2', name: 'Приєднання житлового будинку', price: 2732.64 },
      ],
    };
    const sent: unknown[] = [];
    server.use(
      mock.get('*/api/v1/price-protocols/in-force', () => HttpResponse.json(protocol)),
      mock.put(`${TU}/${TU_ID}/price`, async ({ request }) => {
        sent.push(await request.json());
        current.tu = makeTechnicalConditions({
          connectionType: 'NON_STANDARD',
          version: 2,
          price: {
            protocolId: protocol.id,
            protocolNumber: '20',
            protocolDate: '2025-05-26',
            itemId: 'c'.repeat(24),
            code: '1.2',
            name: 'Приєднання житлового будинку',
            amount: 2732.64,
          },
        });
        return HttpResponse.json(current.tu);
      }),
    );

    const payment = await frame();
    const start = await within(payment).findByRole('button', { name: 'Вартість ТУ' });
    // The invoice waits for the price.
    expect(within(payment).queryByRole('button', { name: 'Додати рахунок' })).toBeNull();
    await user.click(start);
    const dialog = screen.getByRole('dialog', { name: 'Вартість ТУ' });
    expect(
      await within(dialog).findByText(
        'Протокол цін №20 на видачу технічних умов та погодження проектної документації від 26 травня 2025 року',
      ),
    ).toBeVisible();
    const items = within(dialog).getByRole('radiogroup');
    expect(within(items).getAllByRole('radio')).toHaveLength(2);
    expect(within(dialog).getByRole('button', { name: 'Зберегти' })).toBeDisabled();
    const item = within(items).getByRole('radio', { name: /п\. 1\.2/ });
    await user.click(item);
    expect(item).toBeChecked();
    expect(item.closest('label')!.className).toMatch(/chosen/);
    await user.click(within(dialog).getByRole('button', { name: 'Зберегти' }));

    expect(sent).toEqual([{ version: 1, priceItem: `${'a'.repeat(24)}:${'c'.repeat(24)}` }]);
    const price = await within(payment).findByRole('region', { name: 'Вартість ТУ' });
    expect(price).toHaveTextContent('Протокол цін№ 20 від 26.05.2025');
    expect(price).toHaveTextContent('п. 1.2');
    expect(price).toHaveTextContent('Приєднання житлового будинку');
    expect(price).toHaveTextContent('2 732,64');

    // Then the invoice, its sum the price.
    expect(within(payment).queryByRole('button', { name: 'Додати рахунок' })).toBeNull();
    await user.click(within(payment).getByRole('button', { name: 'Сформувати рахунок за ТУ' }));
    const invoice = await invoicePage();
    const sum = within(invoice).getByLabelText('Сума, грн');
    expect(sum).toHaveAttribute('readonly');
    expect((sum as HTMLInputElement).value.replace(/\s/g, ' ')).toBe('2 732,64');
  });

  describe('the bill by the price (2026-12-22)', () => {
    const price = {
      protocolId: 'a'.repeat(24),
      protocolNumber: '20',
      protocolDate: '2025-05-26',
      itemId: 'c'.repeat(24),
      code: '1.2',
      name: 'Приєднання житлового будинку',
      amount: 2732.64,
    };
    const protocol = {
      id: price.protocolId,
      number: '20',
      approvedDate: price.protocolDate,
      usedBy: 1,
      version: 1,
      items: [{ id: price.itemId, code: price.code, name: price.name, price: price.amount }],
    };
    const issue = {
      number: '7',
      date: '2026-03-23',
      amount: 2732.64,
      vat: 455.44,
      service: 'Сплата за видачу технічних умов',
      buyer: 'Франко Іван Якович',
      contractNumber: null,
      purpose: 'рахунок № 7',
      supplier: {
        name: 'АТ "ОДЕСАГАЗ"',
        iban: 'UA943281680000000026008121614',
        bank: 'ПАТ "МТБ БАНК"',
        edrpou: '03351208',
        taxNumber: '033512015015',
        address: 'м. Одеса',
      },
      issuedBy: 'Коваль О.',
      issuedAt: '2026-03-23T10:00:00.000Z',
    };
    const priced = (payment: TuPaymentDto | null, amount = price.amount) =>
      makeTechnicalConditions({
        connectionType: 'NON_STANDARD',
        price: { ...price, amount },
        payment,
      });
    const openPriced = (tu: TechnicalConditionsDto, user: UserDto = owner) => {
      const opened = openCard(null, user);
      opened.current.tu = tu;
      return opened;
    };
    const priceBlock = () => screen.findByRole('region', { name: 'Вартість ТУ' });
    const catchTab = () => {
      const tab = { location: { href: '' }, close: vi.fn() };
      const open = vi.spyOn(window, 'open').mockReturnValue(tab as unknown as Window);
      URL.createObjectURL = vi.fn(() => 'blob:bill');
      URL.revokeObjectURL = vi.fn();
      madePdfs.length = 0;
      return { tab, open };
    };

    it('asks the number and date, then makes the bill; then opens it as made', async () => {
      const { user, current } = openPriced(priced(null));
      const saved: unknown[] = [];
      let issued = 0;
      server.use(
        mock.put(PAYMENT, async ({ request }) => {
          saved.push(await request.json());
          current.tu = priced(makePayment({ invoiceNumber: '7', amount: price.amount }));
          return HttpResponse.json(current.tu);
        }),
        mock.post(`${PAYMENT}/issue`, () => {
          issued++;
          current.tu = priced(makePayment({ invoiceNumber: '7', amount: price.amount, issue }));
          return HttpResponse.json(current.tu);
        }),
      );
      const { tab, open } = catchTab();
      const block = await priceBlock();
      await user.click(within(block).getByRole('button', { name: 'Сформувати рахунок за ТУ' }));
      const dialog = await invoicePage();
      expect(within(dialog).getByLabelText('Дата рахунку')).toHaveValue(kyivCalendarDate());
      expect(dialog).toHaveTextContent('Згідно з протоколом цін №20 п. 1.2');
      expect(dialog).toHaveTextContent('Приєднання житлового будинку');
      // The customer pays, unless a third party does.
      const payer = within(dialog).getByLabelText('Платник');
      expect(payer).toHaveValue(current.tu.customer);
      await user.clear(payer);
      await user.type(payer, 'ТОВ «Платник»');
      expect(within(dialog).queryByRole('button', { name: /Змінити суму/ })).toBeNull();
      expect(saved).toEqual([]);
      fireEvent.change(within(dialog).getByLabelText('Дата рахунку'), {
        target: { value: '2026-03-23' },
      });
      await user.type(within(dialog).getByLabelText('№ рахунку'), '7');
      await user.click(within(dialog).getByRole('button', { name: 'Сформувати рахунок' }));
      await vi.waitFor(() => expect(tab.location.href).toBe('blob:bill'));
      expect(saved).toEqual([
        expect.objectContaining({
          invoiceNumber: '7',
          invoiceDate: '2026-03-23',
          amount: 2732.64,
          payer: 'ТОВ «Платник»',
        }),
      ]);
      expect(issued).toBe(1);

      await user.click(await screen.findByRole('button', { name: 'Відкрити рахунок за ТУ' }));
      await vi.waitFor(() => expect(madePdfs).toEqual([issue, issue]));
      expect(saved).toHaveLength(1);
      expect(issued).toBe(1);
      // The bill tells its number and date itself: no block of its own.
      expect(screen.queryByRole('region', { name: 'Рахунок' })).toBeNull();
      const whole = within(await frame());
      expect(whole.queryByRole('button', { name: 'Редагувати рахунок' })).toBeNull();
      expect(whole.getByRole('button', { name: 'Внести оплату' })).toBeVisible();
      expect(within(await priceBlock()).queryByRole('status')).toBeNull();
      open.mockRestore();
    });

    it('lets the registrar change the contract of a bill made, not its price', async () => {
      const { user, current } = openPriced(priced(makePayment({ issue })));
      const saved: unknown[] = [];
      let file: File | null = null;
      const contract = { contractNumber: 7, contractDate: '2026-03-23' };
      server.use(
        mock.get('*/api/v1/price-protocols/in-force', () => HttpResponse.json(protocol)),
        mock.put(PAYMENT, async ({ request }) => {
          saved.push(await request.json());
          current.tu = priced(makePayment({ issue, ...contract, version: 2 }));
          return HttpResponse.json(current.tu);
        }),
        mock.put(`${PAYMENT}/scans/contract`, async ({ request }) => {
          file = (await request.formData()).get('scan') as File;
          return HttpResponse.json(current.tu);
        }),
      );
      await user.click(
        within(await priceBlock()).getByRole('button', { name: 'Редагувати рахунок за ТУ' }),
      );
      const card = within(await invoicePage());
      expect(card.queryByRole('button', { name: /Змінити суму/ })).toBeNull();
      for (const field of ['№ рахунку', 'Дата рахунку', 'Сума, грн']) {
        expect(card.getByLabelText(field)).toHaveAttribute('readonly');
      }
      expect(await card.findByDisplayValue('7')).toBe(card.getByLabelText('№ договору'));
      expect(card.getByRole('button', { name: 'Зберегти' })).toBeDisabled();
      await user.type(card.getByLabelText('Дата договору'), '2026-03-23');
      await user.upload(card.getByLabelText('PDF-файл скану'), makePdf('договір.pdf'));
      await user.click(card.getByRole('button', { name: 'Зберегти' }));
      expect(await screen.findByText('Рахунок № 125/Б збережено')).toBeVisible();
      expect(saved).toEqual([expect.objectContaining({ version: 1, ...contract })]);
      expect(file!.name).toBe('договір.pdf');
    });

    it('lets an admin change the sum by the protocol on the page, then makes the bill again', async () => {
      const { user, current, router } = openPriced(priced(makePayment({ issue })), admin);
      const other = { id: 'e'.repeat(24), code: '1.1', name: 'Підприємство', price: 5617.42 };
      const sent: unknown[] = [];
      server.use(
        mock.get('*/api/v1/price-protocols/in-force', () =>
          HttpResponse.json({ ...protocol, items: [other, ...protocol.items] }),
        ),
        mock.put(`${TU}/${TU_ID}/price`, async ({ request }) => {
          sent.push(await request.json());
          current.tu = {
            ...priced(makePayment({ issue, issueOutdated: true, amount: 5617.42, version: 2 })),
            price: { ...price, itemId: other.id, code: '1.1', name: other.name, amount: 5617.42 },
          };
          return HttpResponse.json(current.tu);
        }),
      );
      await user.click(
        within(await priceBlock()).getByRole('button', { name: 'Редагувати рахунок за ТУ' }),
      );
      const card = within(await invoicePage());
      expect(router.state.location.pathname).toBe(
        `/applications/${APP.id}/technical-conditions/${TU_ID}/invoice`,
      );
      expect(card.getByRole('button', { name: 'Зберегти' })).toBeDisabled();
      await user.click(card.getByRole('button', { name: 'Змінити суму за протоколом цін' }));
      const dialog = within(screen.getByRole('dialog', { name: 'Вартість ТУ' }));
      expect(await dialog.findByRole('radio', { name: /п\. 1\.2/ })).toBeChecked();
      await user.click(dialog.getByRole('radio', { name: /п\. 1\.1/ }));
      await user.click(dialog.getByRole('button', { name: 'Зберегти' }));
      await vi.waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
      expect(sent).toEqual([{ version: 1, priceItem: `${protocol.id}:${other.id}` }]);
      expect((card.getByLabelText('Сума, грн') as HTMLInputElement).value).toMatch(/^5\s617,42$/);
      expect(await invoicePage()).toHaveTextContent('Згідно з протоколом цін №20 п. 1.1');
      expect(card.getByRole('button', { name: 'Сформувати рахунок' })).toBeEnabled();
    });

    it.each(['ADMIN', 'ENGINEER'] as const)(
      'opens the protocol from the pencil until the bill is made: %s',
      async (role) => {
        const { user } = openPriced(
          priced(null),
          makeUser({ id: 'some0000000000000000001', role }),
        );
        server.use(
          mock.get('*/api/v1/price-protocols/in-force', () => HttpResponse.json(protocol)),
        );
        await user.click(
          within(await priceBlock()).getByRole('button', { name: 'Змінити вартість ТУ' }),
        );
        const dialog = within(screen.getByRole('dialog', { name: 'Вартість ТУ' }));
        expect(await dialog.findByRole('radiogroup')).toBeVisible();
      },
    );

    it('keeps the invoice’s block until the bill is made', async () => {
      openPriced(priced(makePayment()), admin);
      expect(await screen.findByRole('region', { name: 'Рахунок' })).toHaveTextContent('№ 125/Б');
      const block = within(await priceBlock());
      expect(block.getByRole('button', { name: 'Сформувати рахунок за ТУ' })).toBeVisible();
      expect(block.getByRole('button', { name: 'Видалити рахунок за ТУ' })).toBeVisible();
    });

    it('is deleted by the registrar while unpaid; the price is not theirs to change', async () => {
      const { user, current } = openPriced(priced(makePayment({ issue, version: 3 })));
      let deleted: string | null = null;
      server.use(
        mock.delete(PAYMENT, ({ request }) => {
          deleted = new URL(request.url).searchParams.get('version');
          current.tu = priced(null);
          return HttpResponse.json(current.tu);
        }),
      );
      const block = within(await priceBlock());
      expect(block.queryByRole('button', { name: 'Змінити вартість ТУ' })).toBeNull();
      await user.click(block.getByRole('button', { name: 'Видалити рахунок за ТУ' }));
      const confirm = screen.getByRole('dialog', { name: 'Видалити рахунок?' });
      await user.click(within(confirm).getByRole('button', { name: 'Видалити' }));
      expect(await screen.findByText('Рахунок № 125/Б видалено')).toBeVisible();
      expect(deleted).toBe('3');
      expect(await block.findByRole('button', { name: 'Сформувати рахунок за ТУ' })).toBeVisible();
    });

    it('is only opened by the ВТВ’s head, who sets the price', async () => {
      const head = makeUser({ id: 'head0000000000000000001', role: 'VTV_HEAD' });
      openPriced(priced(makePayment({ issue, issueOutdated: true })), head);
      const block = within(await priceBlock());
      expect(block.getByRole('button', { name: 'Відкрити рахунок за ТУ' })).toBeVisible();
      expect(block.getByRole('button', { name: 'Змінити вартість ТУ' })).toBeVisible();
      expect(block.queryByRole('button', { name: 'Видалити рахунок за ТУ' })).toBeNull();
      expect(block.queryByRole('status')).toBeNull();
    });

    it('keeps the block of a bill made for its scans, with nothing to change', async () => {
      openPriced(priced(makePayment({ issue, invoiceScan: scan('рахунок.pdf') })), admin);
      const kept = within(await screen.findByRole('region', { name: 'Рахунок' }));
      expect(kept.getByRole('button', { name: 'Переглянути скан рахунку' })).toBeVisible();
      expect(kept.queryByRole('button', { name: 'Редагувати рахунок' })).toBeNull();
      expect(kept.queryByRole('button', { name: 'Видалити оплату' })).toBeNull();
    });

    it('says why the invoice is refused: today is a day off', async () => {
      const { user } = openPriced(priced(null));
      server.use(
        mock.put(PAYMENT, () =>
          HttpResponse.json(
            {
              error: {
                code: 'VALIDATION_ERROR',
                message: 'Перевірте дані',
                details: { fieldErrors: { invoiceDate: ['Дата рахунку — неробочий день'] } },
              },
            },
            { status: 400 },
          ),
        ),
      );
      const { tab, open } = catchTab();
      const block = await priceBlock();
      await user.click(within(block).getByRole('button', { name: 'Сформувати рахунок за ТУ' }));
      const dialog = await invoicePage();
      await user.click(within(dialog).getByRole('button', { name: 'Сформувати рахунок' }));
      expect(await within(dialog).findByText('Дата рахунку — неробочий день')).toBeVisible();
      expect(tab.close).toHaveBeenCalled();
      open.mockRestore();
    });

    it('hints to make it again once the price changed, only while unpaid', async () => {
      const outdated = makePayment({ amount: 2900, issue, issueOutdated: true });
      openPriced(priced(outdated, 2900));
      const block = await priceBlock();
      expect(within(block).getByRole('status').textContent.replace(/\s/g, ' ')).toBe(
        'Вартість змінилась: у рахунку 2 732,64 грн, тепер 2 900,00 грн. Сформуйте рахунок заново',
      );
      expect(
        within(block).getByRole('button', { name: 'Сформувати рахунок за ТУ заново' }),
      ).toBeVisible();
    });

    it('keeps a paid bill as made: no hint', async () => {
      const paid = makePayment({
        issue,
        issueOutdated: true,
        paidDate: '2026-03-25',
        paidAmount: 2732.64,
      });
      openPriced(priced(paid));
      const block = await priceBlock();
      expect(within(block).getByRole('button', { name: 'Відкрити рахунок за ТУ' })).toBeVisible();
      expect(within(block).queryByRole('status')).toBeNull();
    });

    it('hints to choose the item anew when another protocol is in force', async () => {
      openPriced(priced(null));
      server.use(
        mock.get('*/api/v1/price-protocols/in-force', () =>
          HttpResponse.json({
            id: 'd'.repeat(24),
            number: '20',
            approvedDate: '2026-01-05',
            usedBy: 0,
            version: 1,
            items: [],
          }),
        ),
      );
      expect(await within(await priceBlock()).findByRole('status')).toHaveTextContent(
        /^На дату ТУ діє протокол цін від 05\.01\.2026/,
      );
    });

    it('is not for the ВТВ engineer', async () => {
      openPriced(priced(null), makeUser({ id: 'eng00000000000000000001', role: 'ENGINEER' }));
      const block = await priceBlock();
      expect(within(block).getByRole('button', { name: 'Змінити вартість ТУ' })).toBeVisible();
      expect(within(block).queryByRole('button', { name: /рахунок/ })).toBeNull();
    });
  });

  it('shows the ВТВ engineer the price only: the invoice is someone else’s (2026-12-21)', async () => {
    const engineer = makeUser({ id: 'eng00000000000000000001', role: 'ENGINEER' });
    openCard(makePayment({ paidDate: '2026-03-25', paidAmount: 1234.5 }), engineer);
    const payment = await frame();
    // Without a price protocol nothing to choose; the invoice entered is not shown.
    expect(await within(payment).findByText('Вартість ТУ ще не визначено.')).toBeVisible();
    expect(within(payment).queryByText('125/Б', { exact: false })).toBeNull();
    expect(within(payment).queryByRole('button', { name: 'Додати рахунок' })).toBeNull();
    expect(within(payment).queryByRole('heading', { name: 'Рахунок' })).toBeNull();
  });

  it('is not offered for a standard connection: its cost covers the TU (2026-11-29)', async () => {
    openCard(null, owner, 'STANDARD');
    expect(await screen.findByRole('region', { name: /^Технічні умови/ })).toBeVisible();
    expect(screen.queryByRole('region', { name: 'Оплата за технічні умови' })).toBeNull();
  });

  it('enters the invoice, then the payment with its receipt as its own step (decision 90)', async () => {
    const { user, current } = openCard(null);
    const saved: unknown[] = [];
    let receipt: File | null = null;
    let invoiceScan: File | null = null;
    server.use(
      mock.put(`${PAYMENT}/scans/invoice`, async ({ request }) => {
        invoiceScan = (await request.formData()).get('scan') as File;
        return withPayment(current, makePayment({ invoiceScan: scan('рахунок.pdf') }));
      }),
      mock.put(PAYMENT, async ({ request }) => {
        const body = (await request.json()) as { paidDate?: string | null };
        saved.push(body);
        return withPayment(
          current,
          body.paidDate
            ? makePayment({ paidDate: body.paidDate, paidAmount: 1234.45, version: 2 })
            : makePayment(),
        );
      }),
      mock.put(`${PAYMENT}/scans/receipt`, async ({ request }) => {
        receipt = (await request.formData()).get('scan') as File;
        return withPayment(current, makePayment({ receiptScan: scan('квитанція.pdf') }));
      }),
    );

    await user.click(await within(await frame()).findByRole('button', { name: 'Додати рахунок' }));
    const dialog = await invoicePage();
    await user.type(within(dialog).getByLabelText('№ рахунку'), '125/Б');
    await user.clear(within(dialog).getByLabelText('Дата рахунку'));
    await user.type(within(dialog).getByLabelText('Дата рахунку'), '2026-03-23');
    await user.type(within(dialog).getByLabelText('Сума, грн'), '1 234,5');
    // The invoice's dialog has no payment: that is a later step.
    expect(within(dialog).queryByLabelText('Дата оплати')).toBeNull();
    await user.upload(
      within(within(dialog).getByRole('region', { name: 'Скан рахунку' })).getByLabelText(
        'PDF-файл скану',
      ),
      makePdf('рахунок.pdf'),
    );
    await user.click(within(dialog).getByRole('button', { name: 'Зберегти' }));
    expect(await screen.findByText('Рахунок № 125/Б збережено')).toBeVisible();
    expect(invoiceScan!.name).toBe('рахунок.pdf');

    // The payment from its own block; the act only once it is paid (2026-12-11).
    let shown = await frame();
    expect(within(shown).queryByRole('button', { name: 'Внести акт' })).toBeNull();
    await user.click(await within(shown).findByRole('button', { name: 'Внести оплату' }));
    const paying = screen.getByRole('dialog', { name: 'Оплата за рахунком № 125/Б' });
    await user.type(within(paying).getByLabelText('Фактична оплата, грн'), '1234,45');
    await user.type(within(paying).getByLabelText('Дата оплати'), '2026-03-24');
    const receiptPanel = within(paying).getByRole('region', { name: 'Скан квитанції' });
    await user.upload(
      within(receiptPanel).getByLabelText('PDF-файл скану'),
      makePdf('квитанція.pdf'),
    );
    await user.click(within(paying).getByRole('button', { name: 'Зберегти' }));
    expect(await screen.findByText('Оплату за рахунком № 125/Б збережено')).toBeVisible();

    // The whole payment each time: the step's fields with the rest as they were.
    const invoice = {
      invoiceNumber: '125/Б',
      invoiceDate: '2026-03-23',
      amount: 1234.5,
      actTransferMonth: null,
      // Offered, but kept only with the contract's date.
      contractNumber: null,
      contractDate: null,
    };
    expect(saved).toEqual([
      // The conditions' customer: the server keeps no third party.
      { ...invoice, payer: 'ТОВ «Приклад»', paidDate: null, paidAmount: null },
      { ...invoice, payer: null, version: 1, paidDate: '2026-03-24', paidAmount: 1234.45 },
    ]);
    expect(receipt!.name).toBe('квитанція.pdf');
    shown = await frame();
    expect(await within(shown).findByText('№ 125/Б від 23.03.2026')).toBeVisible();
    expect(within(shown).getByText(/^1\s234,50 грн$/)).toBeVisible();
    expect(
      await within(shown).findByRole('button', { name: 'Переглянути скан квитанції' }),
    ).toBeVisible();
  });

  it('groups the sum once it is typed and shows the act’s month', async () => {
    const { user } = openCard(makePayment({ amount: 2750, actTransferMonth: '2026-11' }));
    const shown = await frame();
    expect(within(shown).getByText(/^2\s750,00 грн$/)).toBeVisible();
    expect(within(shown).getByText('листопад 2026')).toBeVisible();

    await user.click(within(shown).getByRole('button', { name: 'Редагувати рахунок' }));
    const dialog = await invoicePage();
    const amount = within(dialog).getByLabelText<HTMLInputElement>('Сума, грн');
    await user.clear(amount);
    await user.type(amount, '12500');
    await user.tab();
    expect(amount.value).toMatch(/^12\s500,00$/);
    // The act's month is its own step (decision 90).
    expect(within(dialog).queryByLabelText(MONTH)).toBeNull();
  });

  it('checks the form and shows the server’s refusal next to its field', async () => {
    const { user } = openCard(null);
    server.use(
      mock.put(PAYMENT, () =>
        HttpResponse.json(
          {
            error: {
              code: 'VALIDATION_ERROR',
              message: 'Некоректні дані',
              details: {
                fieldErrors: { invoiceDate: ['Дата рахунку не може бути в майбутньому'] },
              },
            },
          },
          { status: 400 },
        ),
      ),
    );
    await user.click(await within(await frame()).findByRole('button', { name: 'Додати рахунок' }));
    const dialog = await invoicePage();
    await user.type(within(dialog).getByLabelText('Сума, грн'), '10,555');
    await user.click(within(dialog).getByRole('button', { name: 'Зберегти' }));

    expect(await within(dialog).findByText('Не більше двох знаків після коми')).toBeVisible();
    // An empty number is the registry's to give (2026-12-20).
    expect(within(dialog).queryByText('Вкажіть номер рахунку')).toBeNull();

    await user.type(within(dialog).getByLabelText('№ рахунку'), '125/Б');
    await user.clear(within(dialog).getByLabelText('Сума, грн'));
    await user.type(within(dialog).getByLabelText('Сума, грн'), '100');
    await user.click(within(dialog).getByRole('button', { name: 'Зберегти' }));
    expect(
      await within(dialog).findByText('Дата рахунку не може бути в майбутньому'),
    ).toBeVisible();
  });

  it('adds the act as its own step, with the version seen; the act on «Зберегти»', async () => {
    const { user, current } = openCard(
      makePayment({ paidDate: '2026-03-24', receiptScan: scan('квитанція.pdf'), version: 2 }),
    );
    const saved: unknown[] = [];
    let act: File | null = null;
    server.use(
      mock.put(PAYMENT, async ({ request }) => {
        saved.push(await request.json());
        return withPayment(current, makePayment({ paidDate: '2026-03-24', version: 3 }));
      }),
      mock.put(`${PAYMENT}/scans/act`, async ({ request }) => {
        act = (await request.formData()).get('scan') as File;
        return withPayment(current, makePayment({ actTransferMonth: '2026-03' }));
      }),
    );

    const shown = await frame();
    expect(within(shown).getByText('24.03.2026')).toBeVisible();
    // The payment entered is corrected through its own step.
    await user.click(within(shown).getByRole('button', { name: 'Змінити оплату' }));
    const paying = screen.getByRole('dialog', { name: 'Оплата за рахунком № 125/Б' });
    const receiptPanel = within(paying).getByRole('region', { name: 'Скан квитанції' });
    // Only that it is there: no file name, author or time.
    expect(within(receiptPanel).getByText('Скан додано')).toBeVisible();
    expect(within(paying).queryByText('квитанція.pdf')).toBeNull();
    expect(within(receiptPanel).queryByRole('button', { name: 'Обрати файл' })).toBeNull();
    // A removal waits in the zone; it can be taken back.
    await user.click(within(receiptPanel).getByRole('button', { name: 'Видалити скан' }));
    expect(within(receiptPanel).getByText('Скан буде видалено після збереження.')).toBeVisible();
    await user.click(within(receiptPanel).getByRole('button', { name: 'Не видаляти' }));
    expect(within(receiptPanel).getByRole('button', { name: 'Переглянути скан' })).toBeVisible();
    await user.click(within(paying).getByRole('button', { name: 'Закрити' }));

    await user.click(within(shown).getByRole('button', { name: 'Внести акт' }));
    const dialog = screen.getByRole('dialog', { name: 'Акт до рахунку № 125/Б' });
    setMonth(dialog, '2026-03');
    const actPanel = within(dialog).getByRole('region', { name: 'Скан акта' });
    await user.upload(within(actPanel).getByLabelText('PDF-файл скану'), makePdf('акт.pdf'));
    expect(within(actPanel).getByText('Скан додано')).toBeVisible();
    expect(within(dialog).queryByText('акт.pdf')).toBeNull();
    expect(act).toBeNull();
    await user.click(within(dialog).getByRole('button', { name: 'Зберегти' }));

    expect(await screen.findByText('Акт до рахунку № 125/Б збережено')).toBeVisible();
    expect(saved).toEqual([
      {
        version: 2,
        invoiceNumber: '125/Б',
        invoiceDate: '2026-03-23',
        amount: 1234.5,
        paidDate: '2026-03-24',
        paidAmount: null,
        actTransferMonth: '2026-03',
        contractNumber: null,
        contractDate: null,
        payer: null,
      },
    ]);
    expect(act!.name).toBe('акт.pdf');
  });

  it('offers the next contract number and keeps the contract with its Word document and scan', async () => {
    const { user, current } = openCard(null);
    const saved: unknown[] = [];
    const files: Record<string, File> = {};
    const contract = makePayment({ contractNumber: 7, contractDate: '2026-03-23' });
    server.use(
      mock.put(PAYMENT, async ({ request }) => {
        saved.push(await request.json());
        return withPayment(current, contract);
      }),
      mock.put(`${PAYMENT}/scans/contractDocument`, async ({ request }) => {
        files.document = (await request.formData()).get('document') as File;
        return withPayment(current, { ...contract, contractDocument: scan('договір.docx') });
      }),
      mock.put(`${PAYMENT}/scans/contract`, async ({ request }) => {
        files.scan = (await request.formData()).get('scan') as File;
        return withPayment(current, {
          ...contract,
          contractDocument: scan('договір.docx'),
          contractScan: scan('договір.pdf'),
        });
      }),
    );

    await user.click(await within(await frame()).findByRole('button', { name: 'Додати рахунок' }));
    const dialog = await invoicePage();
    expect(await within(dialog).findByDisplayValue('7')).toBe(
      within(dialog).getByLabelText('№ договору'),
    );
    await user.type(within(dialog).getByLabelText('№ рахунку'), '125/Б');
    await user.clear(within(dialog).getByLabelText('Дата рахунку'));
    await user.type(within(dialog).getByLabelText('Дата рахунку'), '2026-03-23');
    await user.type(within(dialog).getByLabelText('Сума, грн'), '1234,5');
    await user.type(within(dialog).getByLabelText('Дата договору'), '2026-03-23');
    const word = within(dialog).getByRole('region', { name: 'Договір (DOCX)' });
    await user.upload(
      within(word).getByLabelText('Файл DOCX'),
      new File(['PK'], 'договір.docx', {
        type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
      }),
    );
    await user.upload(
      within(within(dialog).getByRole('region', { name: 'Скан договору' })).getByLabelText(
        'PDF-файл скану',
      ),
      makePdf('договір.pdf'),
    );
    await user.click(within(dialog).getByRole('button', { name: 'Зберегти' }));

    expect(await screen.findByText('Рахунок № 125/Б збережено')).toBeVisible();
    expect(saved).toMatchObject([{ contractNumber: 7, contractDate: '2026-03-23' }]);
    expect(files.document!.name).toBe('договір.docx');
    expect(files.scan!.name).toBe('договір.pdf');
    const shown = await frame();
    expect(await within(shown).findByText('№ 7 від 23.03.2026')).toBeVisible();
    expect(within(shown).getByRole('button', { name: 'Завантажити договір (DOCX)' })).toBeVisible();
    expect(within(shown).getByRole('button', { name: 'Переглянути скан договору' })).toBeVisible();
  });

  it('asks for the contract number once its date is given', async () => {
    const { user } = openCard(makePayment());
    await user.click(within(await frame()).getByRole('button', { name: 'Редагувати рахунок' }));
    const dialog = await invoicePage();
    await user.clear(await within(dialog).findByDisplayValue('7'));
    await user.type(within(dialog).getByLabelText('Дата договору'), '2026-03-23');
    await user.click(within(dialog).getByRole('button', { name: 'Зберегти' }));

    expect(await within(dialog).findByText('Вкажіть номер договору')).toBeVisible();
  });

  it('lets an admin only delete a paid one, after confirming', async () => {
    const paid = makePayment({ version: 4, paidDate: '2026-03-25', paidAmount: 1234.5 });
    const { user, current } = openCard(paid, admin);
    let deleted: string | null = null;
    server.use(
      mock.delete(PAYMENT, ({ request }) => {
        deleted = new URL(request.url).searchParams.get('version');
        current.tu = makeTechnicalConditions({ connectionType: 'NON_STANDARD', payment: null });
        return HttpResponse.json(current.tu);
      }),
    );

    await user.click(within(await frame()).getByRole('button', { name: 'Видалити оплату' }));
    const confirm = screen.getByRole('dialog', { name: 'Видалити оплату?' });
    await user.click(within(confirm).getByRole('button', { name: 'Видалити' }));

    expect(await screen.findByText('Оплату за рахунком № 125/Б видалено')).toBeVisible();
    expect(deleted).toBe('4');
    expect(
      await within(await frame()).findByRole('button', { name: 'Додати рахунок' }),
    ).toBeVisible();
  });

  it('takes a payment made on a day off (2026-12-22)', async () => {
    const { user, current } = openCard(makePayment());
    const saved: unknown[] = [];
    server.use(
      mock.put(PAYMENT, async ({ request }) => {
        saved.push(await request.json());
        return withPayment(current, makePayment({ paidDate: '2026-03-28', version: 2 }));
      }),
    );
    await user.click(within(await frame()).getByRole('button', { name: 'Внести оплату' }));
    const dialog = screen.getByRole('dialog', { name: 'Оплата за рахунком № 125/Б' });
    // A Saturday.
    await user.type(within(dialog).getByLabelText('Дата оплати'), '2026-03-28');
    expect(within(dialog).queryByText('Неробочий день!')).toBeNull();
    await user.click(within(dialog).getByRole('button', { name: 'Зберегти' }));
    expect(await screen.findByText('Оплату за рахунком № 125/Б збережено')).toBeVisible();
    expect(saved).toEqual([expect.objectContaining({ paidDate: '2026-03-28' })]);
  });

  it('gives a user no delete button once paid', async () => {
    openCard(makePayment({ paidDate: '2026-03-25', paidAmount: 1234.5 }));
    const shown = await frame();
    expect(within(shown).getByRole('button', { name: 'Редагувати рахунок' })).toBeVisible();
    expect(within(shown).queryByRole('button', { name: 'Видалити оплату' })).toBeNull();
  });

  it('makes the bill on payment with the QR code once; then prints it as made (2026-12-20)', async () => {
    const issue = {
      number: '125/Б',
      date: '2026-03-23',
      amount: 1234.5,
      vat: 205.75,
      service:
        'Сплата за видачу технічних умов № 101 на приєднання до газових мереж за адресою: м. Одеса',
      buyer: 'Франко Іван Якович',
      contractNumber: null,
      purpose: 'Оплата за рах. № 125/Б від 23.03.2026',
      supplier: {
        name: 'АКЦІОНЕРНЕ ТОВАРИСТВО "ОДЕСАГАЗ"',
        iban: 'UA943281680000000026008121614',
        bank: 'ПАТ "МТБ БАНК"',
        edrpou: '03351208',
        taxNumber: '033512015015',
        address: 'м. Одеса, вул. Одарія, 1',
      },
      issuedBy: 'Коваль О.',
      issuedAt: '2026-03-23T10:00:00.000Z',
    };
    const { user, current } = openCard(makePayment());
    let issued = 0;
    server.use(
      mock.post(`${PAYMENT}/issue`, () => {
        issued++;
        return withPayment(current, makePayment({ issue, version: 2 }));
      }),
    );
    const tab = { location: { href: '' }, close: vi.fn() };
    const open = vi.spyOn(window, 'open').mockReturnValue(tab as unknown as Window);
    URL.createObjectURL = vi.fn(() => 'blob:bill');
    URL.revokeObjectURL = vi.fn();
    madePdfs.length = 0;

    const invoice = within(await screen.findByRole('region', { name: 'Рахунок' }));
    await user.click(invoice.getByRole('button', { name: 'Сформувати рахунок' }));

    await vi.waitFor(() => expect(tab.location.href).toBe('blob:bill'));
    expect(issued).toBe(1);
    expect(madePdfs).toEqual([issue]);
    const made = within(await screen.findByRole('region', { name: 'Рахунок' }));
    await user.click(await made.findByRole('button', { name: 'Рахунок PDF' }));
    await vi.waitFor(() => expect(madePdfs).toHaveLength(2));
    expect(issued).toBe(1);

    // Its number and date stay as printed.
    await user.click(made.getByRole('button', { name: 'Редагувати рахунок' }));
    const dialog = await invoicePage();
    expect(within(dialog).getByLabelText('№ рахунку')).toHaveAttribute('readonly');
    expect(within(dialog).getByLabelText('Дата рахунку')).toHaveAttribute('readonly');
    open.mockRestore();
  });

  it('offers to make the bill again once its data changed (2026-12-20)', async () => {
    const issue = {
      number: '125/Б',
      date: '2026-03-23',
      amount: 1000,
      vat: 166.67,
      service:
        'Сплата за видачу технічних умов № 101 на приєднання до газових мереж за адресою: м. Одеса',
      buyer: 'Франко Іван Якович',
      contractNumber: null,
      purpose: 'рахунок № 125/Б від 23.03.2026, Підготовка ТУ № 101',
      supplier: {
        name: 'АКЦІОНЕРНЕ ТОВАРИСТВО "ОДЕСАГАЗ"',
        iban: 'UA943281680000000026008121614',
        bank: 'ПАТ "МТБ БАНК"',
        edrpou: '03351208',
        taxNumber: '033512015015',
        address: 'м. Одеса, вул. Одарія, 1',
      },
      issuedBy: 'Коваль О.',
      issuedAt: '2026-03-23T10:00:00.000Z',
    };
    const remade = { ...issue, amount: 1234.5, vat: 205.75 };
    const { user, current } = openCard(makePayment({ issue, issueOutdated: true }));
    let issued = 0;
    server.use(
      mock.post(`${PAYMENT}/issue`, () => {
        issued++;
        return withPayment(current, makePayment({ issue: remade, version: 2 }));
      }),
    );
    const tab = { location: { href: '' }, close: vi.fn() };
    const open = vi.spyOn(window, 'open').mockReturnValue(tab as unknown as Window);
    URL.createObjectURL = vi.fn(() => 'blob:bill');
    URL.revokeObjectURL = vi.fn();
    madePdfs.length = 0;

    const invoice = within(await screen.findByRole('region', { name: 'Рахунок' }));
    expect(
      invoice.getByText('Дані змінились після формування рахунку: сформуйте його заново'),
    ).toBeVisible();
    expect(invoice.queryByRole('button', { name: 'Рахунок PDF' })).toBeNull();
    await user.click(invoice.getByRole('button', { name: 'Сформувати рахунок' }));

    await vi.waitFor(() => expect(madePdfs).toEqual([remade]));
    expect(issued).toBe(1);
    const made = within(await screen.findByRole('region', { name: 'Рахунок' }));
    expect(await made.findByRole('button', { name: 'Рахунок PDF' })).toBeVisible();
    expect(made.queryByText(/Дані змінились/)).toBeNull();
    open.mockRestore();
  });

  it('leaves the number of a new invoice to the registry when it is empty', async () => {
    const { user, current } = openCard(null);
    const saved: { invoiceNumber?: unknown }[] = [];
    server.use(
      mock.put(PAYMENT, async ({ request }) => {
        saved.push((await request.json()) as { invoiceNumber?: unknown });
        return withPayment(current, makePayment({ invoiceNumber: '7' }));
      }),
    );
    await user.click(await within(await frame()).findByRole('button', { name: 'Додати рахунок' }));
    const dialog = await invoicePage();
    expect(within(dialog).getByText('Порожній № видасть реєстр.')).toBeVisible();
    await user.type(within(dialog).getByLabelText('Сума, грн'), '1 234,5');
    await user.click(within(dialog).getByRole('button', { name: 'Зберегти' }));
    expect(await screen.findByText('Рахунок № 7 збережено')).toBeVisible();
    expect(saved[0]!.invoiceNumber).toBeNull();
  });
});
