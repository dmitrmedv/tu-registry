/**
 * Import of the TU payments of the applications already imported (2026-11-26), from «Лист2» of
 * the register: the payment's date and sum. The register has no invoice for them, so — as the
 * user asked — its number is random (1–999) and its date a random working day between the TU's
 * date and the payment; the invoice's sum is the sum paid. They are to be corrected by hand.
 *
 *   npm run db:import-tu-payments -w server -- /path/DATA.xlsx            dry run: a report
 *   npm run db:import-tu-payments -w server -- /path/DATA.xlsx --apply    writes what passes
 *
 * Every payment goes through the shared schema and the service, as if typed in the form; a TU
 * that has its payment already is skipped, so the import may be run again.
 */
import { type Department, saveTuPaymentSchema } from '@tu-registry/shared';
import ExcelJS from 'exceljs';
import type { Types } from 'mongoose';
import { connectDb, disconnectDb } from '../config/db';
import { env } from '../config/env';
import type { Actor } from '../modules/applications/application.access';
import { Application } from '../modules/applications/application.model';
import type { RequestContext } from '../modules/audit/audit.service';
import { Contract } from '../modules/contracts/contract.model';
import { assertWorkingDate } from '../modules/documents/document.rules';
import { TechnicalConditions } from '../modules/technicalConditions/technicalConditions.model';
import { TuPayment } from '../modules/tuPayments/tuPayment.model';
import { saveTuPayment } from '../modules/tuPayments/tuPayment.service';
import { User } from '../modules/users/user.model';
import { ApiError } from '../utils/ApiError';
import { kyivToday } from '../utils/kyivDate';

const DEPARTMENT: Department = 'ODESA';
const CONTEXT: RequestContext = { userAgent: 'import of the Excel register (TU payments)' };
/** «Лист2» (1-based columns): the contract, the TU payment's date and sum. */
const COL = { contract: 1, paidDate: 17, paidAmount: 18 };

type Cell = ExcelJS.CellValue;

function value(cell: ExcelJS.Cell): Cell {
  const raw = cell.value;
  return raw && typeof raw === 'object' && 'result' in raw ? (raw.result as Cell) : raw;
}

const iso = (date: Date) => date.toISOString().slice(0, 10);
const show = (date: string) => date.split('-').reverse().join('.');

async function isWorking(date: string) {
  try {
    await assertWorkingDate('date', date);
    return true;
  } catch (e) {
    if (e instanceof ApiError) return false;
    throw e;
  }
}

/** The working days from `from` to `to`, both included. */
async function workingDays(from: string, to: string) {
  const days: string[] = [];
  for (let day = new Date(`${from}T00:00:00Z`); iso(day) <= to;) {
    if (await isWorking(iso(day))) days.push(iso(day));
    day = new Date(day.getTime() + 86_400_000);
  }
  return days;
}

const pick = <T>(items: T[]) => items[Math.floor(Math.random() * items.length)]!;

type Plan = {
  row: number;
  contractNumber: string;
  problems: string[];
  applicationId?: string;
  tuId?: string;
  input?: Record<string, unknown>;
  exists?: boolean;
};

async function planRow(row: ExcelJS.Row, today: string): Promise<Plan> {
  const contractNumber = String(value(row.getCell(COL.contract)) ?? '').trim();
  const plan: Plan = { row: row.number, contractNumber, problems: [] };
  const paid = value(row.getCell(COL.paidDate));
  const amount = value(row.getCell(COL.paidAmount));
  if (!(paid instanceof Date) || typeof amount !== 'number') {
    plan.problems.push('немає дати чи суми оплати за ТУ');
    return plan;
  }
  const paidDate = iso(paid);
  const sum = Math.round(amount * 100) / 100;
  const contract = await Contract.findOne({
    department: DEPARTMENT,
    contractNumber,
    cancellation: null,
  })
    .select('applicationId')
    .lean<{ applicationId: Types.ObjectId }>();
  const tu =
    contract &&
    (await TechnicalConditions.findOne({ applicationId: contract.applicationId, active: true })
      .select('preparedDate')
      .lean<{ _id: Types.ObjectId; preparedDate: Date }>());
  const app =
    contract &&
    (await Application.findById(contract.applicationId)
      .select('regDate')
      .lean<{ regDate: Date }>());
  if (!contract || !tu || !app) {
    plan.problems.push(`договору № ${contractNumber} чи його чинних ТУ немає`);
    return plan;
  }
  plan.applicationId = String(contract.applicationId);
  plan.tuId = String(tu._id);
  plan.exists = Boolean(await TuPayment.exists({ technicalConditionsId: tu._id }));

  const regDate = iso(app.regDate);
  const tuDate = iso(tu.preparedDate);
  if (paidDate < regDate || paidDate > today) {
    plan.problems.push(`дата оплати ${show(paidDate)} поза межами реєстрація — сьогодні`);
    return plan;
  }
  // The payment itself may fall on a day off (2026-11-26), the invoice may not.
  const from = tuDate > regDate ? tuDate : regDate;
  const days = await workingDays(from <= paidDate ? from : regDate, paidDate);
  if (days.length === 0) {
    plan.problems.push(`немає робочого дня для рахунку до ${show(paidDate)}`);
    return plan;
  }
  plan.input = {
    invoiceNumber: String(1 + Math.floor(Math.random() * 999)),
    invoiceDate: pick(days),
    amount: sum,
    paidDate,
    paidAmount: sum,
  };
  const parsed = saveTuPaymentSchema.safeParse(plan.input);
  if (!parsed.success) {
    plan.problems.push(
      ...parsed.error.issues.map((issue) => `${issue.path.join('.')}: ${issue.message}`),
    );
  }
  return plan;
}

/** The admin in whose name everything is made. */
async function adminActor(): Promise<Actor> {
  const admin = await User.findOne({ role: 'ADMIN' }).lean();
  if (!admin) throw new Error('No admin user: the import is made in an admin’s name');
  return {
    id: String(admin._id),
    role: admin.role,
    department: admin.department,
    canManageRegistration: true,
  };
}

/** The database the import goes to, without the credentials. */
function target() {
  try {
    const url = new URL(env.MONGO_URI);
    return `${url.host}${url.pathname}`;
  } catch {
    return '(MONGO_URI)';
  }
}

async function main() {
  const file = process.argv.slice(2).find((arg) => !arg.startsWith('--'));
  const apply = process.argv.includes('--apply');
  if (!file) throw new Error('Usage: db:import-tu-payments -- <file.xlsx> [--apply]');
  await connectDb(env.MONGO_URI);
  try {
    console.log(`${apply ? 'ІМПОРТ' : 'Пробний прогін (нічого не записується)'} → ${target()}`);
    const workbook = new ExcelJS.Workbook();
    await workbook.xlsx.readFile(file);
    const sheet = workbook.getWorksheet('Лист2');
    if (!sheet) throw new Error('The file needs the sheet «Лист2»');
    const today = kyivToday().iso;
    const plans: Plan[] = [];
    for (let n = 2; n <= sheet.rowCount; n++) {
      const row = sheet.getRow(n);
      if (row.hasValues) plans.push(await planRow(row, today));
    }
    const ready = plans.filter((plan) => !plan.exists && plan.problems.length === 0);
    for (const plan of plans) {
      const name = `рядок ${plan.row} (договір ${plan.contractNumber})`;
      if (plan.exists) console.log(`${name}: оплата вже є — пропущено`);
      else if (plan.problems.length) {
        console.log(`${name}: НЕ ВНОСИТЬСЯ`);
        for (const problem of plan.problems) console.log(`   ✗ ${problem}`);
      }
    }
    console.log(
      `\nУсього рядків: ${plans.length}; готові: ${ready.length}; з помилками: ${
        plans.filter((plan) => !plan.exists && plan.problems.length).length
      }; уже є: ${plans.filter((plan) => plan.exists).length}.`,
    );
    if (!apply) return;

    const actor = await adminActor();
    let count = 0;
    for (const plan of ready) {
      try {
        await saveTuPayment(
          plan.applicationId!,
          plan.tuId!,
          saveTuPaymentSchema.parse(plan.input),
          actor,
          CONTEXT,
        );
        count++;
      } catch (e) {
        console.log(`рядок ${plan.row} (договір ${plan.contractNumber}): помилка`, e);
      }
    }
    console.log(`Внесено: ${count} з ${ready.length}.`);
  } finally {
    await disconnectDb();
  }
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
