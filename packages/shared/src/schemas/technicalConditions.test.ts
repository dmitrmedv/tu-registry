import { describe, expect, it } from 'vitest';
import {
  createTechnicalConditionsSchema,
  technicalConditionsFormSchema,
  updateTechnicalConditionsSchema,
} from './technicalConditions';

const valid = {
  tuNumber: ' 32 ',
  preparedDate: '2026-11-12',
  engineer: 'aaaaaaaaaaaaaaaaaaaaaaaa',
  gasFlow: '2,5',
  connectionType: 'STANDARD',
  gasPressure: 'LOW',
  connectionPoint: 'UNDERGROUND',
  objectName: 'Житловий будинок',
  functionalPurpose: 'Опалення, гаряче водопостачання, приготування їжі',
  // Required since 2026-12-19.
  capacityLocation: 'Газопровід низького тиску по вул. Прикладній',
  objectConnectionPoint: 'Вузол обліку на фасаді будинку',
  meteringPoint: 'Лічильник на фасаді будинку',
};

describe('technical conditions schemas', () => {
  it('trims the number and reads the gas flow with a decimal comma', () => {
    expect(createTechnicalConditionsSchema.parse(valid)).toEqual({
      ...valid,
      tuNumber: '32',
      gasFlow: 2.5,
    });
    expect(createTechnicalConditionsSchema.parse({ ...valid, gasFlow: 12.345 }).gasFlow).toBe(
      12.345,
    );
    expect(createTechnicalConditionsSchema.parse({ ...valid, gasFlow: '100000' }).gasFlow).toBe(
      100_000,
    );
  });

  it.each([
    ['0', 'Потужність має бути більшою за нуль'],
    ['-1', 'Потужність має бути більшою за нуль'],
    ['0,0001', 'Не більше трьох знаків після коми'],
    ['100001', 'Потужність: не більше 100 000 м³/год'],
    ['багато', 'Вкажіть потужність числом'],
    ['', 'Вкажіть потужність'],
  ])('refuses the gas flow %j', (gasFlow, message) => {
    const result = createTechnicalConditionsSchema.safeParse({ ...valid, gasFlow });
    expect(result.error?.issues[0]?.message.replace(/\u00a0/g, ' ')).toBe(message);
  });

  it('requires the object’s name and purpose, each on one line (2026-12-16)', () => {
    const result = createTechnicalConditionsSchema.safeParse({
      ...valid,
      objectName: ' ',
      functionalPurpose: undefined,
    });
    expect(result.error?.issues.map((issue) => [issue.path[0], issue.message])).toEqual([
      ['objectName', 'Вкажіть: назва'],
      ['functionalPurpose', 'Вкажіть: функціональне призначення'],
    ]);
    expect(
      createTechnicalConditionsSchema.parse({ ...valid, functionalPurpose: 'Опалення,\r\nГВП' })
        .functionalPurpose,
    ).toBe('Опалення, ГВП');
    // A change may leave them out: the server checks the set as it will be.
    expect(updateTechnicalConditionsSchema.safeParse({ version: 1, comment: 'x' }).success).toBe(
      true,
    );
  });

  it('numbers the conditions with whole numbers, the date with the number (2026-12-19)', () => {
    expect(createTechnicalConditionsSchema.parse({ ...valid, tuNumber: '007' }).tuNumber).toBe('7');
    for (const tuNumber of ['0', '32/ТУ', '1,5', '-3']) {
      expect(createTechnicalConditionsSchema.safeParse({ ...valid, tuNumber }).success).toBe(false);
    }
    const numberAlone = createTechnicalConditionsSchema.safeParse({ ...valid, preparedDate: '' });
    expect(numberAlone.error?.issues.map((issue) => issue.path[0])).toEqual(['preparedDate']);
    const dateAlone = createTechnicalConditionsSchema.safeParse({ ...valid, tuNumber: '' });
    expect(dateAlone.error?.issues.map((issue) => issue.path[0])).toEqual(['tuNumber']);
    // The form's date is today by default: alone it is no error there, it is not sent.
    const { tuNumber: _n, engineer: _e, ...form } = valid;
    expect(
      technicalConditionsFormSchema.safeParse({
        ...form,
        customer: 'ТОВ «Приклад»',
        address: 'м. Київ, вул. Прикладна, 1',
      }).success,
    ).toBe(true);
  });

  it('takes no number and no date: given once agreed (2026-12-19)', () => {
    const parsed = createTechnicalConditionsSchema.parse({
      ...valid,
      tuNumber: ' ',
      preparedDate: '',
    });
    expect(parsed).toMatchObject({ tuNumber: null, preparedDate: null });
    const { tuNumber: _n, preparedDate: _d, ...rest } = valid;
    expect(createTechnicalConditionsSchema.safeParse(rest).success).toBe(true);
  });

  it.each([
    { connectionType: 'CUSTOM' },
    { gasPressure: 'ULTRA' },
    { connectionPoint: 'AIR' },
    { tuNumber: 'а'.repeat(51) },
    { preparedDate: '12.11.2026' },
    { scan: 'x' },
  ])('rejects %j', (override) => {
    expect(createTechnicalConditionsSchema.safeParse({ ...valid, ...override }).success).toBe(
      false,
    );
  });

  it('needs no gas flow, pressure or point for a reconstruction; requires them otherwise', () => {
    const blank = { ...valid, gasFlow: '', gasPressure: '', connectionPoint: '' };
    expect(
      createTechnicalConditionsSchema.parse({ ...blank, connectionType: 'RECONSTRUCTION' }),
    ).toMatchObject({ gasFlow: null, gasPressure: null, connectionPoint: null });
    // An API client may leave them out.
    const withoutDetails = Object.fromEntries(
      Object.entries(valid).filter(
        ([field]) => !['gasFlow', 'gasPressure', 'connectionPoint'].includes(field),
      ),
    );
    expect(
      createTechnicalConditionsSchema.parse({
        ...withoutDetails,
        connectionType: 'RECONSTRUCTION',
      }),
    ).not.toHaveProperty('gasFlow');

    const refused = createTechnicalConditionsSchema.safeParse(blank);
    expect(refused.error?.issues.map((issue) => [issue.path[0], issue.message])).toEqual([
      ['gasFlow', 'Вкажіть потужність'],
      ['gasPressure', 'Оберіть тиск газу'],
      ['connectionPoint', 'Оберіть точку приєднання'],
    ]);
  });

  it('edits any field with the version seen', () => {
    expect(updateTechnicalConditionsSchema.parse({ version: 1, gasFlow: '3' })).toEqual({
      version: 1,
      gasFlow: 3,
    });
    expect(updateTechnicalConditionsSchema.safeParse({ version: 1 }).success).toBe(false);
    expect(updateTechnicalConditionsSchema.safeParse({ gasFlow: 3 }).success).toBe(false);
  });
});
