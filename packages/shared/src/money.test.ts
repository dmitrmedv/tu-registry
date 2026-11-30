import { describe, expect, it } from 'vitest';
import { amountField, formatHryvnias, fromKopecks, toKopecks } from './money';

describe('money', () => {
  it('reads the amount as people type it: spaces, a comma, at most kopecks', () => {
    expect(amountField.parse('2 400')).toBe(2400);
    expect(amountField.parse(99.9)).toBe(99.9);
    const message = (value: unknown) => amountField.safeParse(value).error?.issues[0]?.message;
    expect(message('10,555')).toBe('Не більше двох знаків після коми');
    expect(message('0')).toBe('Сума має бути більшою за нуль');
    expect(message('сто')).toBeDefined();
  });

  it('stores kopecks exactly and shows hryvnias', () => {
    expect(toKopecks(0.1 + 0.2)).toBe(30);
    expect(toKopecks(1234.56)).toBe(123456);
    expect(fromKopecks(123456)).toBe(1234.56);
    expect(formatHryvnias(1234.5).replace(/\s/g, ' ')).toBe('1 234,50 грн');
  });
});
