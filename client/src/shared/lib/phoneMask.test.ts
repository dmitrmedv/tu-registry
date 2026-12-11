import { describe, expect, it } from 'vitest';
import { maskPhone } from './phoneMask';

describe('maskPhone', () => {
  it('groups the digits after +380 as they are typed', () => {
    expect(maskPhone('+380 6')).toBe('+380 6');
    expect(maskPhone('+380 671')).toBe('+380 67 1');
    expect(maskPhone('+380 67 1234')).toBe('+380 67 123 4');
    expect(maskPhone('+380 67 123 456')).toBe('+380 67 123 45 6');
    expect(maskPhone('+380 67 123 45 67')).toBe('+380 67 123 45 67');
  });

  it('takes the common notations, pasted or typed', () => {
    expect(maskPhone('0671234567')).toBe('+380 67 123 45 67');
    expect(maskPhone('+38 (067) 123-45-67')).toBe('+380 67 123 45 67');
    expect(maskPhone('380671234567')).toBe('+380 67 123 45 67');
    expect(maskPhone('671234567')).toBe('+380 67 123 45 67');
    // «067…» typed after the «+380 » the focused field shows.
    expect(maskPhone('+380 0671234567')).toBe('+380 67 123 45 67');
  });

  it('drops digits past the nine of the number', () => {
    expect(maskPhone('+380 67 123 45 678')).toBe('+380 67 123 45 67');
  });

  it('lets the code be erased down to nothing', () => {
    expect(maskPhone('+380')).toBe('+380');
    expect(maskPhone('+38')).toBe('+38');
    expect(maskPhone('+3')).toBe('+3');
    expect(maskPhone('+')).toBe('');
    expect(maskPhone('')).toBe('');
  });
});
