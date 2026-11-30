import { describe, expect, it } from 'vitest';
import { hryvniasInWords, integerInWordsUk } from './amountInWords';

describe('hryvniasInWords', () => {
  it('writes the sum of the sample agreement', () => {
    expect(hryvniasInWords(554533.23)).toBe(
      "П'ятсот п'ятдесят чотири тисячі п'ятсот тридцять три гривні 23 копійки",
    );
  });

  it('agrees the nouns with the numbers', () => {
    expect(hryvniasInWords(1)).toBe('Одна гривня 00 копійок');
    expect(hryvniasInWords(2.01)).toBe('Дві гривні 01 копійка');
    expect(hryvniasInWords(11.12)).toBe('Одинадцять гривень 12 копійок');
    expect(hryvniasInWords(21.22)).toBe('Двадцять одна гривня 22 копійки');
    expect(hryvniasInWords(1000)).toBe('Одна тисяча гривень 00 копійок');
    expect(hryvniasInWords(2_000_000.5)).toBe('Два мільйони гривень 50 копійок');
    expect(hryvniasInWords(0.05)).toBe('Нуль гривень 05 копійок');
  });

  it('skips empty thousands and keeps teens whole', () => {
    expect(integerInWordsUk(1_000_015)).toBe("один мільйон п'ятнадцять");
    expect(integerInWordsUk(14_212)).toBe('чотирнадцять тисяч двісті дванадцять');
  });
});
