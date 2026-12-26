import mongoose, { type Model } from 'mongoose';
import { isDuplicateKey } from '../../utils/db';
import { fieldError } from './document.rules';

/** The year of a document's number: its date's. */
export const yearOf = (isoDate: string) => Number(isoDate.slice(0, 4));

/**
 * Whole numbers of a kind of document (TU 2026-12-19, responses 2026-12-26): anew from 1 each
 * year in each department, never twice in a year — a cancelled document keeps its number. The
 * next is the smallest free one, so a first typed № 9 leaves 1–8 for the next ones. The last
 * guarantee is a unique index over `department`, the year and the number.
 */
export function yearNumbering({
  model,
  yearField,
  numberField,
  taken,
}: {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any -- models of different documents
  model: Model<any>;
  yearField: string;
  numberField: string;
  taken: (number: string, year: number) => string;
}) {
  const numbered = (department: string, year: number, excludeId?: string) => ({
    department,
    [yearField]: year,
    [numberField]: mongoose.trusted({ $type: 'string' }),
    ...(excludeId && { _id: mongoose.trusted({ $ne: new mongoose.Types.ObjectId(excludeId) }) }),
  });
  const takenError = (number: string, year: number) => fieldError(numberField, taken(number, year));
  return {
    takenError,

    async next(department: string, year: number, excludeId?: string) {
      const rows = await model
        .find(numbered(department, year, excludeId))
        .select(numberField)
        .lean<Record<string, string>[]>();
      const numbers = new Set(rows.map((row) => Number(row[numberField])));
      let next = 1;
      while (numbers.has(next)) next += 1;
      return String(next);
    },

    async assertFree(department: string, year: number, number: string, excludeId?: string) {
      const filter = { ...numbered(department, year, excludeId), [numberField]: number };
      if (await model.exists(filter)) throw takenError(number, year);
    },

    /** The unique index's own violation: two registrations at once. */
    isTaken: (error: unknown) => isDuplicateKey(error) && yearField in (error.keyPattern ?? {}),
  };
}
