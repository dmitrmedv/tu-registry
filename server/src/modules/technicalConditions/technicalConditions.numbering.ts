import { yearNumbering, yearOf } from '../documents/yearNumbering';
import { TechnicalConditions } from './technicalConditions.model';

/** TU numbers (2026-12-19), by the TU date's year; «Реєстрація ТУ» takes the smallest free one. */
const numbering = yearNumbering({
  model: TechnicalConditions,
  yearField: 'tuYear',
  numberField: 'tuNumber',
  taken: (number, year) => `ТУ № ${number} за ${year} рік уже зареєстровані`,
});

export const tuYearOf = yearOf;
export const nextTuNumber = numbering.next;
export const tuNumberTaken = numbering.takenError;
export const assertTuNumberFree = numbering.assertFree;
export const isTuNumberTaken = numbering.isTaken;
