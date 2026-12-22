import { describe, expect, it } from 'vitest';
import {
  NBU_QR_MAX_BYTES,
  NBU_QR_START,
  PAYMENT_PURPOSE_MAX,
  abbreviateAddress,
  fitNbuQrPurpose,
  fitPaymentPurpose,
  nbuQrAmount,
  nbuQrModules,
  nbuQrPayload,
  nbuQrSignCircle,
  nbuQrText,
  nbuQrUrl,
  nbuQrVersion,
} from './paymentQr';
import { isValidUaIban } from './schemas/supplier';

const odesagaz = {
  recipient: 'АКЦІОНЕРНЕ ТОВАРИСТВО "ОДЕСАГАЗ"',
  iban: 'UA943281680000000026008121614',
  amount: 1959.71,
  code: '03351208',
  purpose: 'Оплата за рах. № 28297 від 19.11.2026',
};

describe('NBU payment QR, format 002', () => {
  it('encodes the NBU example (постанова № 97, додаток 3, таблиця 4) byte for byte', () => {
    expect(
      nbuQrUrl({
        recipient: 'ТОВ “Стоматологія”',
        iban: 'UA783226690000026005012107358',
        amount: 1034.28,
        code: '40723824',
        purpose: 'Стоматологічні послуги',
      }),
    ).toBe(
      'https://bank.gov.ua/qr/QkNECjAwMgoyClVDVAoK0s7CIJPR8u7s4PLu6-7js_-UClVBNzgzMjI2NjkwMDAwMDI2' +
        'MDA1MDEyMTA3MzU4ClVBSDEwMzQuMjgKNDA3MjM4MjQKCgrR8u7s4PLu6-7js_ftsyDv7vHr8-PoCg',
    );
  });

  it('lays out the lines in order, each ended by LF', () => {
    expect(nbuQrPayload(odesagaz).split('\n')).toEqual([
      'BCD',
      '002',
      '2',
      'UCT',
      '',
      'АКЦІОНЕРНЕ ТОВАРИСТВО "ОДЕСАГАЗ"',
      'UA943281680000000026008121614',
      'UAH1959.71',
      '03351208',
      '',
      '',
      'Оплата за рах. № 28297 від 19.11.2026',
      '',
    ]);
  });

  it('writes the sum the shortest way, two digits of kopecks when there are any', () => {
    expect(nbuQrAmount(3)).toBe('UAH3');
    expect(nbuQrAmount(1959.7)).toBe('UAH1959.70');
    expect(nbuQrAmount(0.05)).toBe('UAH0.05');
    expect(nbuQrAmount(null)).toBe('');
  });

  it('keeps the text to one line of what Windows-1251 can carry', () => {
    expect(nbuQrText(' Сплата\nза  «ТУ»\u00a0№ 5 ✓ ')).toBe('Сплата за «ТУ» № 5');
    expect(nbuQrText('Ґанок, П’ятниця, Їжак, Єва')).toBe('Ґанок, П’ятниця, Їжак, Єва');
  });

  it('refuses data beyond the limits', () => {
    expect(() => nbuQrUrl({ ...odesagaz, purpose: ' ' })).toThrow(/призначення/);
    expect(() => nbuQrUrl({ ...odesagaz, purpose: 'а'.repeat(421) })).toThrow(/призначення/);
    expect(() => nbuQrUrl({ ...odesagaz, purpose: 'а'.repeat(400) })).toThrow(/507/);
  });

  it('shortens a long purpose from its end, at a word, to fit 507 bytes', () => {
    const purpose = `${odesagaz.purpose}, ${'вул. Гетьмана Петра Дорошенка 11 кв. 4 '.repeat(10)}`;
    const fitted = fitNbuQrPurpose({ ...odesagaz, purpose });
    expect(purpose.startsWith(fitted)).toBe(true);
    expect(fitted.length).toBeLessThan(purpose.length);
    const url = nbuQrUrl({ ...odesagaz, purpose: fitted });
    expect(url.startsWith(NBU_QR_START)).toBe(true);
    expect(url.length).toBeLessThanOrEqual(NBU_QR_MAX_BYTES);
    expect(fitNbuQrPurpose(odesagaz)).toBe(odesagaz.purpose);
  });
});

describe('isValidUaIban', () => {
  it('checks the form and the check digits', () => {
    expect(isValidUaIban('UA94 3281 6800 0000 0026 0081 2161 4')).toBe(true);
    expect(isValidUaIban('UA943281680000000026008121615')).toBe(false);
    expect(isValidUaIban('UA9432816800000000260081216')).toBe(false);
    expect(isValidUaIban('PL943281680000000026008121614')).toBe(false);
  });
});

describe('the QR code as drawn', () => {
  it('takes the smallest version from 10 that holds the link at level M', () => {
    expect(nbuQrVersion('a'.repeat(100))).toBe(10);
    expect(nbuQrVersion('a'.repeat(400))).toBe(15);
    expect(() => nbuQrVersion('a'.repeat(505))).toThrow();
    expect(nbuQrModules(15)).toBe(77);
    expect([10, 11, 12, 13, 14, 15, 16, 17].map(nbuQrSignCircle)).toEqual([
      17, 19, 19, 21, 23, 23, 25, 25,
    ]);
  });
});

/** What a bank takes (2026-12-20): 255 characters, the address short, then the name cut. */
describe('the purpose of a bill', () => {
  const head = 'рахунок № 1 від 18.12.2026, Підготовка ТУ № 19 від 09.01.26';
  const church =
    'Релігійна організація "Релігійна громада Парафія Св. ВМЧ. Юрія Переможця Української ' +
    'Православної церкви"';
  const qr = { ...odesagaz, amount: 1200 };

  it('keeps the accounts department’s example whole', () => {
    const purpose = fitPaymentPurpose(qr, {
      head,
      buyer: church,
      address: 'Одеська обл., м. Одеса, вул. Нестеренка Віталія, 36/1',
    });
    expect(purpose).toBe(
      `${head}, ${church}, Одеська обл., м. Одеса, вул. Нестеренка Віталія, 36/1`,
    );
    expect(purpose.length).toBe(221);
  });

  it('writes the address short, whole words only', () => {
    expect(
      abbreviateAddress(
        'Одеська область, Одеський район, селище міського типу Овідіополь, Вулиця Селищна, будинок 3, квартира 4',
      ),
    ).toBe('Одеська обл., Одеський р-н, смт Овідіополь, вул. Селищна, буд. 3, кв. 4');
    expect(abbreviateAddress('м. Одеса, вул. Областна, 1')).toBe('м. Одеса, вул. Областна, 1');
  });

  it('shortens the address, drops the region, then cuts the name; the head stays', () => {
    const long = 'вулиця Сонячна, будинок 12, квартира 4';
    const shortened = fitPaymentPurpose(
      qr,
      {
        head,
        buyer: church,
        address: `Одеська область, Одеський район, село Нерубайське, ${long}`,
      },
      220,
    );
    expect(shortened).toBe(`${head}, ${church}, с. Нерубайське, вул. Сонячна, буд. 12, кв. 4`);
    const cut = fitPaymentPurpose(
      qr,
      { head, buyer: church, address: `Одеська область, село Нерубайське, ${long}` },
      150,
    );
    expect(cut.startsWith(`${head}, Релігійна організація`)).toBe(true);
    expect(cut.endsWith(', с. Нерубайське, вул. Сонячна, буд. 12, кв. 4')).toBe(true);
    expect(cut.length).toBeLessThanOrEqual(150);
    // A name the bank takes whole is never cut, whatever the default limit.
    const plain = fitPaymentPurpose(qr, { head, buyer: 'Франко І.Я.', address: 'м. Одеса' });
    expect(plain).toBe(`${head}, Франко І.Я., м. Одеса`);
    expect(PAYMENT_PURPOSE_MAX).toBe(255);
  });

  it('stays within the QR code too, with a long recipient', () => {
    const recipient = 'А'.repeat(140);
    const purpose = fitPaymentPurpose(
      { ...qr, recipient },
      { head, buyer: church, address: 'Одеська обл., м. Одеса, вул. Нестеренка Віталія, 36/1' },
    );
    expect(purpose.startsWith(head)).toBe(true);
    expect(() => nbuQrUrl({ ...qr, recipient, purpose })).not.toThrow();
  });
});
