import { describe, expect, it } from 'vitest';
import {
  ADDRESS_MAX,
  createApplicationSchema,
  deleteApplicationQuerySchema,
  manualApplicationSchema,
  updateApplicationSchema,
} from './application';

const valid = {
  customer: ' ТОВ «Приклад» ',
  customerRepresentative: 'Петренко Іван',
  phone: '067 123 45 67',
  email: ' Info@Example.UA ',
  settlement: 'м. Київ',
  objectAddress: 'вул. Прикладна, 1',
  areaType: 'URBAN',
  submissionMethod: 'IN_PERSON',
  gasificationType: 'NEW',
  objectType: 'DOMESTIC',
  objectCategory: 'RESIDENTIAL_HOUSE',
  projectDeveloper: 'CUSTOMER',
  connectionContractor: 'GRM_OPERATOR',
  meterInstaller: 'GRM_OPERATOR',
  equipmentSupplier: 'CUSTOMER',
};

describe('createApplicationSchema', () => {
  it('trims text, normalizes phone and email', () => {
    expect(createApplicationSchema.parse(valid)).toEqual({
      ...valid,
      customer: 'ТОВ «Приклад»',
      phone: '+380671234567',
      email: 'info@example.ua',
      extraPhones: [],
      extraEmails: [],
    });
  });

  it('takes other phones and emails, normalized, empty rows dropped (2026-11-26)', () => {
    const data = createApplicationSchema.parse({
      ...valid,
      extraPhones: ['050 111 22 33', '  '],
      extraEmails: ['', ' Second@Example.UA '],
    });
    expect(data.extraPhones).toEqual(['+380501112233']);
    expect(data.extraEmails).toEqual(['second@example.ua']);
  });

  it('refuses a bad, repeated or second additional contact (one of each since 2026-12-11)', () => {
    const issues = (body: Record<string, unknown>) =>
      createApplicationSchema
        .safeParse({ ...valid, ...body })
        .error?.issues.map((issue) => [issue.path.join('.'), issue.message]);
    expect(issues({ extraPhones: ['123'] })).toEqual([
      ['extraPhones.0', 'Невірний формат номеру телефону'],
    ]);
    expect(issues({ extraPhones: ['067 123 45 67'] })).toEqual([
      ['extraPhones.0', 'Цей телефон уже вказано'],
    ]);
    expect(issues({ email: 'a@b.ua', extraEmails: ['A@B.ua'] })).toEqual([
      ['extraEmails.0', 'Цей email уже вказано'],
    ]);
    expect(issues({ extraEmails: ['nope'] })).toEqual([['extraEmails.0', 'Невірний email']]);
    expect(issues({ extraPhones: ['0501112200', '0501112201'] })).toEqual([
      ['extraPhones', 'Додатковий телефон може бути лише один'],
    ]);
    expect(issues({ extraEmails: ['a@b.ua', 'c@d.ua'] })).toEqual([
      ['extraEmails', 'Додатковий email може бути лише один'],
    ]);
  });

  it('treats an empty or missing email as absent', () => {
    expect(createApplicationSchema.parse({ ...valid, email: '' }).email).toBeUndefined();
    const { email: _email, ...withoutEmail } = valid;
    expect(createApplicationSchema.parse(withoutEmail).email).toBeUndefined();
  });

  it('treats an empty or missing representative as absent', () => {
    expect(
      createApplicationSchema.parse({ ...valid, customerRepresentative: '  ' })
        .customerRepresentative,
    ).toBeUndefined();
    const { customerRepresentative: _r, ...withoutRepresentative } = valid;
    expect(createApplicationSchema.safeParse(withoutRepresentative).success).toBe(true);
  });

  it.each(['customer', 'phone', 'objectAddress', 'objectType', 'objectCategory'])(
    'requires %s',
    (field) => {
      const result = createApplicationSchema.safeParse({ ...valid, [field]: '' });
      expect(result.success).toBe(false);
    },
  );

  it('no longer asks for the settlement (2026-11-28)', () => {
    const { settlement: _settlement, ...withoutSettlement } = valid;
    expect(createApplicationSchema.safeParse(withoutSettlement).success).toBe(true);
    expect(createApplicationSchema.safeParse({ ...valid, settlement: '' }).data?.settlement).toBe(
      undefined,
    );
  });

  it('rejects invalid email and phone', () => {
    expect(createApplicationSchema.safeParse({ ...valid, email: 'not-an-email' }).success).toBe(
      false,
    );
    expect(createApplicationSchema.safeParse({ ...valid, phone: '12345' }).success).toBe(false);
  });

  it('rejects fields the client must not set', () => {
    for (const extra of [{ regSeq: 1 }, { registrationMode: 'MANUAL' }, { createdBy: 'x' }]) {
      expect(createApplicationSchema.safeParse({ ...valid, ...extra }).success).toBe(false);
    }
  });
});

describe('manualApplicationSchema', () => {
  const schema = manualApplicationSchema('2026-03-12');
  const manual = { ...valid, regDate: '2024-05-20', regSeq: ' 0014 ' };

  it('takes the sequence as digits and keeps the calendar date', () => {
    const result = schema.parse(manual);
    expect(result.regSeq).toBe(14);
    expect(result.regDate).toBe('2024-05-20');
    expect(schema.parse({ ...manual, regSeq: 14 }).regSeq).toBe(14);
  });

  it('accepts today but not tomorrow', () => {
    expect(schema.safeParse({ ...manual, regDate: '2026-03-12' }).success).toBe(true);
    const future = schema.safeParse({ ...manual, regDate: '2026-03-13' });
    expect(future.error?.issues[0]?.message).toMatch(/не може бути пізнішою/);
  });

  it.each([
    ['regDate', '2024-02-30'],
    ['regDate', '20.05.2024'],
    ['regSeq', ''],
    ['regSeq', '0'],
    ['regSeq', '14т/24'],
    ['regSeq', '1.5'],
    ['regSeq', -3],
    ['regSeq', '1000000'],
  ])('rejects %s = %j', (field, value) => {
    expect(schema.safeParse({ ...manual, [field]: value }).success).toBe(false);
  });

  it('still rejects unknown fields', () => {
    expect(schema.safeParse({ ...manual, registrationMode: 'AUTO' }).success).toBe(false);
  });
  it.each([
    ['14т/24', 'Вкажіть порядковий номер (лише цифри)'],
    ['', 'Вкажіть порядковий номер'],
    ['0', 'Номер має бути більшим за нуль'],
    [undefined, 'Вкажіть порядковий номер'],
  ])('explains what is wrong with regSeq = %j', (value, message) => {
    const result = schema.safeParse({ ...manual, regSeq: value });
    expect(result.error?.issues.map((i) => i.message)).toEqual([message]);
  });
});

describe('object category and comment', () => {
  const fieldError = (result: {
    success: boolean;
    error?: { issues: { path: PropertyKey[] }[] };
  }) => result.error?.issues.map((issue) => issue.path.join('.'));

  it('requires wording for "other", in registration and manual entry alike', () => {
    const other = { ...valid, objectCategory: 'OTHER' };
    expect(fieldError(createApplicationSchema.safeParse(other))).toEqual(['objectCategoryOther']);
    const manual = manualApplicationSchema('2026-03-12').safeParse({
      ...other,
      objectCategoryOther: ' ',
      regDate: '2024-05-20',
      regSeq: '14',
    });
    expect(fieldError(manual)).toEqual(['objectCategoryOther']);
    const legacyEdit = manualApplicationSchema('2026-03-12', {
      allowOtherWithoutWording: true,
    }).safeParse({ ...other, regDate: '2024-05-20', regSeq: '14' });
    expect(legacyEdit.success).toBe(true);
    expect(
      createApplicationSchema.parse({ ...other, objectCategoryOther: ' Котельня ' })
        .objectCategoryOther,
    ).toBe('Котельня');
  });

  it('rejects an unknown category', () => {
    expect(createApplicationSchema.safeParse({ ...valid, objectCategory: 'CASTLE' }).success).toBe(
      false,
    );
  });

  it('keeps the comment optional and limited to 2000 characters', () => {
    expect(createApplicationSchema.parse({ ...valid, comment: '  ' }).comment).toBeUndefined();
    expect(createApplicationSchema.safeParse({ ...valid, comment: 'а'.repeat(2000) }).success).toBe(
      true,
    );
    expect(createApplicationSchema.safeParse({ ...valid, comment: 'а'.repeat(2001) }).success).toBe(
      false,
    );
  });

  it('in an update, "" clears the comment and cannot leave "other" without wording', () => {
    const schema = updateApplicationSchema('2026-03-12');
    expect(schema.parse({ comment: '', version: 2 }).comment).toBeNull();
    expect(
      fieldError(
        schema.safeParse({ objectCategory: 'OTHER', objectCategoryOther: '', version: 2 }),
      ),
    ).toEqual(['objectCategoryOther']);
    // Only the category: the server checks it against the stored wording.
    expect(schema.safeParse({ objectCategory: 'OTHER', version: 2 }).success).toBe(true);
  });
});

describe('deleteApplicationQuerySchema', () => {
  it('reads the version from the query string and requires it', () => {
    expect(deleteApplicationQuerySchema.parse({ version: '3' })).toEqual({ version: 3 });
    expect(deleteApplicationQuerySchema.safeParse({}).success).toBe(false);
    expect(deleteApplicationQuerySchema.safeParse({ version: '0' }).success).toBe(false);
  });
});

describe('area type', () => {
  it('is required and checked against the list', () => {
    const { areaType: _omitted, ...withoutArea } = valid;
    expect(createApplicationSchema.safeParse(withoutArea).error?.issues[0]?.message).toBe(
      'Оберіть місцевість',
    );
    expect(createApplicationSchema.safeParse({ ...valid, areaType: 'SUBURBAN' }).success).toBe(
      false,
    );
  });

  it('can be changed alone in an update, but not cleared', () => {
    const schema = updateApplicationSchema('2026-03-12');
    expect(schema.parse({ areaType: 'RURAL', version: 2 }).areaType).toBe('RURAL');
    expect(schema.safeParse({ areaType: '', version: 2 }).success).toBe(false);
  });
});

describe('a long address (2026-12-05)', () => {
  it('takes more than 500 characters, up to ADDRESS_MAX, on one line', () => {
    const long = `вул. Прикладна, 1; ${'кад. № 3220481301:01:007:0012; '.repeat(30)}`.trim();
    expect(long.length).toBeGreaterThan(500);
    expect(createApplicationSchema.parse({ ...valid, objectAddress: long }).objectAddress).toBe(
      long,
    );
    expect(
      createApplicationSchema.parse({ ...valid, objectAddress: 'вул. Прикладна, 1;\n  кв. 5' })
        .objectAddress,
    ).toBe('вул. Прикладна, 1; кв. 5');
    const tooLong = createApplicationSchema.safeParse({
      ...valid,
      objectAddress: 'а'.repeat(ADDRESS_MAX + 1),
    });
    expect(tooLong.success).toBe(false);
  });
});

describe('who does each part of the connection (2026-12-11)', () => {
  it('is required for a new application, the customer or the GRM operator', () => {
    const { projectDeveloper: _omitted, ...without } = valid;
    expect(
      createApplicationSchema
        .safeParse(without)
        .error?.issues.map((issue) => [issue.path.join('.'), issue.message]),
    ).toEqual([['projectDeveloper', 'Оберіть: замовник чи оператор ГРМ']]);
    expect(
      createApplicationSchema.safeParse({ ...valid, equipmentSupplier: 'SOMEONE' }).success,
    ).toBe(false);
  });
});
