import { yearNumbering } from '../documents/yearNumbering';
import { ApplicationResponse } from './response.model';

/** Response numbers (2026-12-26), by the response date's year. */
export const responseNumbering = yearNumbering({
  model: ApplicationResponse,
  yearField: 'numberYear',
  numberField: 'outgoingNumber',
  taken: (number, year) => `Відповідь № ${number} за ${year} рік уже зареєстровано`,
});

/** Numbers from before, like «125/01-15», stay out of the numbering. */
export const isWholeNumber = (number: string) => /^\d+$/.test(number);
