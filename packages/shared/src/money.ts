import { z } from 'zod';

/** Hryvnias; far above any real sum, a guard against typos. */
export const AMOUNT_MAX = 100_000_000;

/** Hryvnias with up to two decimals; the form sends "1 234,56", an API client 1234.56. */
export const amountField = z.preprocess(
  (value) =>
    typeof value === 'string' && value.trim() !== ''
      ? Number(value.replace(/\s/g, '').replace(',', '.'))
      : value,
  z
    .number('Вкажіть суму числом')
    .positive('Сума має бути більшою за нуль')
    .max(AMOUNT_MAX, 'Перевірте суму: вона завелика')
    .refine(
      (value) => Math.abs(value * 100 - Math.round(value * 100)) < 1e-6,
      'Не більше двох знаків після коми',
    ),
);

/** Stored in kopecks: whole numbers add up exactly. */
export const toKopecks = (hryvnias: number) => Math.round(hryvnias * 100);
export const fromKopecks = (kopecks: number) => kopecks / 100;

/** 1234.5 → «1 234,50 грн». */
export const formatHryvnias = (amount: number) =>
  `${amount.toLocaleString('uk-UA', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} грн`;
