/**
 * Import of the register of subcontractors (2026-12-01) from the user's sheet: name, VAT payer
 * («true»/«false»), director, director in the genitive, legal address, IBAN, bank, MFO, EDRPOU
 * — in that order from column A, a header row first.
 *
 *   npm run db:import-subcontractors -w server -- /path/субподряд.xlsx           dry run
 *   npm run db:import-subcontractors -w server -- /path/субподряд.xlsx --apply   writes them
 *
 * Every row goes through the shared schema and the service, as if typed in the form. A name
 * already in the register is skipped, so the import may be run again.
 */
import { createSubcontractorSchema } from '@tu-registry/shared';
import ExcelJS from 'exceljs';
import { connectDb, disconnectDb } from '../config/db';
import { env } from '../config/env';
import type { RequestContext } from '../modules/audit/audit.service';
import { Subcontractor } from '../modules/subcontractors/subcontractor.model';
import { createSubcontractor } from '../modules/subcontractors/subcontractor.service';
import { User } from '../modules/users/user.model';

const CONTEXT: RequestContext = { userAgent: 'import of the register of subcontractors' };
const COLUMNS = [
  'name',
  'vatPayer',
  'director',
  'directorGenitive',
  'address',
  'iban',
  'bank',
  'mfo',
  'edrpou',
] as const;

/** A cell as text: numbers (MFO, EDRPOU) and rich text too. */
function text(value: ExcelJS.CellValue): string {
  if (value === null || value === undefined) return '';
  if (typeof value === 'object' && 'richText' in value) {
    return value.richText.map((part) => part.text).join('');
  }
  if (typeof value === 'object' && 'result' in value)
    return text(value.result as ExcelJS.CellValue);
  return String(value).trim();
}

/** The sheet's rows as the schema takes them. */
export function rowsOf(sheet: ExcelJS.Worksheet) {
  const rows: { row: number; input: Record<string, unknown> }[] = [];
  sheet.eachRow((row, index) => {
    if (index === 1) return;
    const values = COLUMNS.map((_, at) => text(row.getCell(at + 1).value));
    if (values.every((value) => value === '')) return;
    const input: Record<string, unknown> = Object.fromEntries(
      COLUMNS.map((column, at) => [column, values[at]]),
    );
    const flag = String(input.vatPayer).toLowerCase();
    input.vatPayer =
      flag === 'true' || flag === 'так'
        ? true
        : flag === 'false' || flag === 'ні'
          ? false
          : undefined;
    rows.push({ row: index, input });
  });
  return rows;
}

async function main() {
  const file = process.argv.slice(2).find((arg) => !arg.startsWith('--'));
  const apply = process.argv.includes('--apply');
  if (!file) throw new Error('Usage: db:import-subcontractors -- <file.xlsx> [--apply]');
  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.readFile(file);
  const sheet = workbook.worksheets[0];
  if (!sheet) throw new Error('The workbook has no sheets');

  await connectDb(env.MONGO_URI);
  try {
    const admin = await User.findOne({ role: 'ADMIN' }).lean();
    if (!admin) throw new Error('No admin user: the import is made in an admin’s name');
    const actor = { id: String(admin._id) };
    let added = 0;
    for (const { row, input } of rowsOf(sheet)) {
      const parsed = createSubcontractorSchema.safeParse(input);
      if (!parsed.success) {
        console.log(`рядок ${row}: ${parsed.error.issues.map((i) => i.message).join('; ')}`);
        continue;
      }
      const exists = await Subcontractor.exists({ name: parsed.data.name }).collation({
        locale: 'uk',
        strength: 2,
      });
      if (exists) {
        console.log(`рядок ${row}: «${parsed.data.name}» уже є — пропущено`);
        continue;
      }
      if (apply) await createSubcontractor(parsed.data, actor, CONTEXT);
      added++;
    }
    console.log(apply ? `Внесено: ${added}.` : `Буде внесено: ${added} (запустіть з --apply).`);
  } finally {
    await disconnectDb();
  }
}

if (process.argv[1]?.endsWith('importSubcontractors.ts')) {
  main().catch((error) => {
    console.error(error);
    process.exitCode = 1;
  });
}
