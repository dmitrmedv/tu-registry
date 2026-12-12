/**
 * Import of the projects and bills of the contracts already imported (2026-11-26), from the
 * sheet «Лист1» of the register: the contract, the additional agreement, the project's approval
 * number and date, the bill date and its two sums (construction and the tie-in). For each:
 *
 *   - the project, made by «Одеське УЕГГ» (agreed with the user), from the register of design
 *     organizations (2026-12-12);
 *   - the calculation (the additional agreement), dated as the bill: the construction and, when
 *     not zero, the tie-in;
 *   - the bill for that agreement and the contract: each line dated, paid in full (the sums of
 *     «Лист1», agreed with the user) on the date of the external connection's payment, «Лист2».
 *
 *   npm run db:import-bills -w server -- /path/DATA.xlsx            dry run: a report
 *   npm run db:import-bills -w server -- /path/DATA.xlsx --apply    writes what the dry run passes
 *
 * Every document goes through the shared schemas and the services, as if typed in the forms.
 * What is already there (a valid project, the agreement's calculation, its bill) is kept, so the
 * import may be run again.
 */
import {
  BILL_CONSTRUCTION,
  BILL_TIE_IN,
  billLineName,
  createBillSchema,
  createInvoiceSchema,
  createProjectSchema,
  type Department,
} from '@tu-registry/shared';
import ExcelJS from 'exceljs';
import type { Types } from 'mongoose';
import { connectDb, disconnectDb } from '../config/db';
import { env } from '../config/env';
import type { Actor } from '../modules/applications/application.access';
import { Application } from '../modules/applications/application.model';
import type { RequestContext } from '../modules/audit/audit.service';
import { Bill } from '../modules/bills/bill.model';
import { createBill } from '../modules/bills/bill.service';
import { Contract } from '../modules/contracts/contract.model';
import { DesignOrganization } from '../modules/designOrganizations/designOrganization.model';
import { assertWorkingDate } from '../modules/documents/document.rules';
import { Invoice } from '../modules/invoices/invoice.model';
import { createInvoice } from '../modules/invoices/invoice.service';
import { Project } from '../modules/projects/project.model';
import { createProject } from '../modules/projects/project.service';
import { User } from '../modules/users/user.model';
import { ApiError } from '../utils/ApiError';
import { kyivToday } from '../utils/kyivDate';

const DEPARTMENT: Department = 'ODESA';
const CONTEXT: RequestContext = { userAgent: 'import of the Excel register (bills)' };
const DESIGN_ORGANIZATION = 'Одеське УЕГГ';

/** «Лист1» (1-based columns). */
const BILLS = {
  contract: 1,
  agreement: 2,
  approvalNumber: 3,
  approvalDate: 4,
  billDate: 5,
  construction: 6,
  tieIn: 7,
};
/** «Лист2», the register: the contract and the external connection's payment date. */
const REGISTER = { contract: 1, paidDate: 15 };

type Cell = ExcelJS.CellValue;

function value(cell: ExcelJS.Cell): Cell {
  const raw = cell.value;
  return raw && typeof raw === 'object' && 'result' in raw ? (raw.result as Cell) : raw;
}

function text(raw: Cell) {
  if (raw === null || raw === undefined) return '';
  if (raw instanceof Date) return raw.toISOString().slice(0, 10);
  return String(raw).trim();
}

/** Excel dates come as UTC midnight of the day. */
function date(raw: Cell) {
  return raw instanceof Date ? raw.toISOString().slice(0, 10) : '';
}

/** Hryvnias rounded to the kopeck: the sheet's sums may carry float noise. */
function money(raw: Cell) {
  return typeof raw === 'number' ? Math.round(raw * 100) / 100 : 0;
}

const messages = (error: { issues: { path: PropertyKey[]; message: string }[] }) =>
  error.issues.map((issue) => `${issue.path.join('.')}: ${issue.message}`);

const show = (iso: string) => iso.split('-').reverse().join('.');

type Plan = {
  row: number;
  contractNumber: string;
  regNumber: string;
  problems: string[];
  notes: string[];
  applicationId?: string;
  contractId?: string;
  project?: { approvalNumber: string; approvalDate: string; designOrganizationId: string };
  invoice?: {
    agreementNumber: number;
    invoiceDate: string;
    works: { group: 'CONSTRUCTION' | 'TIE_IN'; name: string; amount: number }[];
  };
  lines: { key: string; billDate: string; payments: { amount: number; date: string }[] }[];
  hasProject?: boolean;
  invoiceId?: string;
  hasBill?: boolean;
};

async function dateProblem(
  label: string,
  iso: string,
  regDate: string,
  today: string,
  anyDay = false,
) {
  if (!iso) return `${label}: немає дати`;
  if (iso < regDate) return `${label} (${show(iso)}) раніше реєстрації заяви (${show(regDate)})`;
  if (iso > today) return `${label} (${show(iso)}) пізніше сьогодні`;
  // The customer pays on any day (2026-11-26), as the bill's form allows.
  if (anyDay) return null;
  try {
    await assertWorkingDate('date', iso);
  } catch (e) {
    if (!(e instanceof ApiError)) throw e;
    return `${label} (${show(iso)}): неробочий день`;
  }
  return null;
}

async function planRow(
  row: ExcelJS.Row,
  paidDates: Map<string, string>,
  today: string,
): Promise<Plan> {
  const cell = (col: number) => value(row.getCell(col));
  const contractNumber = text(cell(BILLS.contract));
  const plan: Plan = {
    row: row.number,
    contractNumber,
    regNumber: '?',
    problems: [],
    notes: [],
    lines: [],
  };
  const contract = await Contract.findOne({
    department: DEPARTMENT,
    contractNumber,
    cancellation: null,
  })
    .select('applicationId')
    .lean<{ _id: Types.ObjectId; applicationId: Types.ObjectId }>();
  if (!contract) {
    plan.problems.push(`договору № ${contractNumber} немає в управлінні`);
    return plan;
  }
  const app = await Application.findById(contract.applicationId)
    .select('regDate regYear regSeq')
    .lean<{ regDate: Date; regSeq: number; regYear: number }>();
  if (!app) {
    plan.problems.push('заяви договору немає');
    return plan;
  }
  plan.applicationId = String(contract.applicationId);
  plan.contractId = String(contract._id);
  plan.regNumber = `${app.regSeq}т/${String(app.regYear).slice(2)}`;
  const regDate = app.regDate.toISOString().slice(0, 10);

  const organization = await DesignOrganization.findOne({ name: DESIGN_ORGANIZATION })
    .collation({ locale: 'uk', strength: 2 })
    .select('_id')
    .lean();
  if (!organization) {
    plan.problems.push(`проєктної організації «${DESIGN_ORGANIZATION}» немає в довіднику`);
  }
  plan.project = {
    approvalNumber: text(cell(BILLS.approvalNumber)),
    approvalDate: date(cell(BILLS.approvalDate)),
    designOrganizationId: organization ? String(organization._id) : '',
  };
  const project = createProjectSchema.safeParse(plan.project);
  if (!project.success) plan.problems.push(...messages(project.error).map((m) => `проєкт — ${m}`));
  const approval = await dateProblem('дата узгодження', plan.project.approvalDate, regDate, today);
  if (approval) plan.problems.push(approval);

  const billDate = date(cell(BILLS.billDate));
  const construction = money(cell(BILLS.construction));
  const tieIn = money(cell(BILLS.tieIn));
  const works: NonNullable<Plan['invoice']>['works'] = [];
  if (construction > 0) {
    works.push({
      group: 'CONSTRUCTION',
      name: billLineName(BILL_CONSTRUCTION),
      amount: construction,
    });
  }
  if (tieIn > 0) works.push({ group: 'TIE_IN', name: billLineName(BILL_TIE_IN), amount: tieIn });
  plan.invoice = {
    agreementNumber: Number(text(cell(BILLS.agreement))),
    invoiceDate: billDate,
    works,
  };
  const invoice = createInvoiceSchema.safeParse(plan.invoice);
  if (!invoice.success) {
    plan.problems.push(...messages(invoice.error).map((m) => `розрахунок — ${m}`));
  }
  const billProblem = await dateProblem('дата рахунку', billDate, regDate, today);
  if (billProblem) plan.problems.push(billProblem);
  if (plan.project.approvalDate && billDate && billDate < plan.project.approvalDate) {
    plan.problems.push('дата рахунку раніше дати узгодження');
  }

  const paidDate = paidDates.get(contractNumber) ?? null;
  if (paidDate) {
    const paid = await dateProblem('дата оплати', paidDate, regDate, today, true);
    if (paid) plan.problems.push(paid);
  } else {
    plan.notes.push('немає дати оплати на Листі2 — рахунок без оплати');
  }
  plan.lines = [
    ...(construction > 0 ? [{ key: BILL_CONSTRUCTION, amount: construction }] : []),
    ...(tieIn > 0 ? [{ key: BILL_TIE_IN, amount: tieIn }] : []),
  ].map((line) => ({
    key: line.key,
    billDate,
    payments: paidDate ? [{ amount: line.amount, date: paidDate }] : [],
  }));
  const bill = createBillSchema.safeParse({
    invoiceId: plan.contractId,
    contractId: plan.contractId,
    lines: plan.lines,
  });
  if (!bill.success) plan.problems.push(...messages(bill.error).map((m) => `рахунок — ${m}`));

  plan.hasProject = Boolean(
    await Project.exists({ applicationId: contract.applicationId, active: true }),
  );
  const existing = await Invoice.findOne({
    applicationId: contract.applicationId,
    agreementNumber: plan.invoice.agreementNumber,
    cancellation: null,
  })
    .select('_id')
    .lean<{ _id: Types.ObjectId }>();
  if (existing) {
    plan.invoiceId = String(existing._id);
    plan.hasBill = Boolean(await Bill.exists({ invoiceId: existing._id, active: true }));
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
  if (!file) throw new Error('Usage: db:import-bills -- <file.xlsx> [--apply]');
  await connectDb(env.MONGO_URI);
  try {
    console.log(`${apply ? 'ІМПОРТ' : 'Пробний прогін (нічого не записується)'} → ${target()}`);
    const workbook = new ExcelJS.Workbook();
    await workbook.xlsx.readFile(file);
    const bills = workbook.getWorksheet('Лист1');
    const register = workbook.getWorksheet('Лист2');
    if (!bills || !register) throw new Error('The file needs the sheets «Лист1» and «Лист2»');
    const today = kyivToday().iso;

    const paidDates = new Map<string, string>();
    for (let n = 2; n <= register.rowCount; n++) {
      const row = register.getRow(n);
      const paid = date(value(row.getCell(REGISTER.paidDate)));
      if (paid) paidDates.set(text(value(row.getCell(REGISTER.contract))), paid);
    }

    const plans: Plan[] = [];
    const seen = new Map<string, number>();
    for (let n = 2; n <= bills.rowCount; n++) {
      const row = bills.getRow(n);
      if (!row.hasValues) continue;
      const plan = await planRow(row, paidDates, today);
      const first = seen.get(plan.contractNumber);
      if (first) plan.problems.push(`договір ${plan.contractNumber} повторює рядок ${first}`);
      else seen.set(plan.contractNumber, plan.row);
      plans.push(plan);
    }

    const done = (plan: Plan) => plan.hasProject && plan.invoiceId && plan.hasBill;
    const ready = plans.filter((plan) => !done(plan) && plan.problems.length === 0);
    for (const plan of plans) {
      const name = `рядок ${plan.row} (договір ${plan.contractNumber}, ${plan.regNumber})`;
      if (done(plan)) console.log(`${name}: уже внесено — пропущено`);
      else if (plan.problems.length) {
        console.log(`${name}: НЕ ВНОСИТЬСЯ`);
        for (const problem of plan.problems) console.log(`   ✗ ${problem}`);
      }
      if (!done(plan)) for (const note of plan.notes) console.log(`   · ${name}: ${note}`);
    }
    console.log(
      `\nУсього рядків: ${plans.length}; готові: ${ready.length}; з помилками: ${
        plans.filter((plan) => !done(plan) && plan.problems.length).length
      }; уже є: ${plans.filter(done).length}.`,
    );
    if (!apply) return;

    const actor = await adminActor();
    let count = 0;
    for (const plan of ready) {
      const appId = plan.applicationId!;
      let step = 'проєкт';
      try {
        if (!plan.hasProject) {
          await createProject(appId, createProjectSchema.parse(plan.project), actor, CONTEXT);
        }
        step = 'розрахунок';
        const invoiceId =
          plan.invoiceId ??
          (await createInvoice(appId, createInvoiceSchema.parse(plan.invoice), actor, CONTEXT)).id;
        step = 'рахунок';
        if (!plan.hasBill) {
          await createBill(
            appId,
            createBillSchema.parse({
              invoiceId,
              contractId: plan.contractId,
              lines: plan.lines,
            }),
            actor,
            CONTEXT,
          );
        }
        count++;
      } catch (e) {
        console.log(
          `рядок ${plan.row} (договір ${plan.contractNumber}): помилка на кроці «${step}»`,
          e,
        );
      }
    }
    console.log(`Внесено повністю: ${count} з ${ready.length}.`);
  } finally {
    await disconnectDb();
  }
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
