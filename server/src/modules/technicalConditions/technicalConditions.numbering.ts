import mongoose from 'mongoose';
import { fieldError } from '../documents/document.rules';
import { TechnicalConditions } from './technicalConditions.model';

/**
 * TU numbers (2026-12-19): whole numbers, anew from 1 each year in each department, never
 * twice in a year. The year is the TU date's; «Реєстрація ТУ» takes the smallest free number,
 * so a first typed № 9 leaves 1–8 for the next ones.
 */
export const tuYearOf = (isoDate: string) => Number(isoDate.slice(0, 4));

type Filter = Record<string, unknown>;

function numbered(department: string, year: number, excludeId?: string): Filter {
  return {
    department,
    tuYear: year,
    tuNumber: mongoose.trusted({ $type: 'string' }),
    ...(excludeId && { _id: mongoose.trusted({ $ne: new mongoose.Types.ObjectId(excludeId) }) }),
  };
}

export async function nextTuNumber(department: string, year: number, excludeId?: string) {
  const taken = await TechnicalConditions.find(numbered(department, year, excludeId) as never)
    .select('tuNumber')
    .lean<{ tuNumber: string }[]>();
  const numbers = new Set(taken.map(({ tuNumber }) => Number(tuNumber)));
  let next = 1;
  while (numbers.has(next)) next += 1;
  return String(next);
}

export const tuNumberTaken = (tuNumber: string, year: number) =>
  fieldError('tuNumber', `ТУ № ${tuNumber} за ${year} рік уже зареєстровані`);

export async function assertTuNumberFree(
  department: string,
  year: number,
  tuNumber: string,
  excludeId?: string,
) {
  if (
    await TechnicalConditions.exists({
      ...numbered(department, year, excludeId),
      tuNumber,
    } as never)
  ) {
    throw tuNumberTaken(tuNumber, year);
  }
}

/** The unique index's own violation: two registrations at once. */
export const isTuNumberTaken = (error: unknown) =>
  typeof error === 'object' &&
  error !== null &&
  'keyPattern' in error &&
  'tuYear' in ((error as { keyPattern?: object }).keyPattern ?? {});
