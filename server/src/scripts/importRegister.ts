/**
 * Import of applications kept in an Excel register (2026-11-26): the application (a manual
 * registration with its number), the response when there was one, the technical conditions and
 * the contract. The TU payment, the project and the bills come later, from other tables.
 *
 *   npm run db:import -w server -- /path/DATA.xlsx            dry run: a report, nothing written
 *   npm run db:import -w server -- /path/DATA.xlsx --apply    writes the rows the dry run passes
 *
 * Every row goes through the shared schemas and the services, as if typed in the forms: dates,
 * working days, one valid TU, contract numbers. A row whose application is already registered is
 * skipped, so the import may be run again. Missing engineers named in NEW_ENGINEERS are added.
 */
import {
  createResponseSchema,
  OUTGOING_NUMBER_MAX,
  createTechnicalConditionsSchema,
  type Department,
  fullAddress,
  manualApplicationSchema,
  saveContractSchema,
} from '@tu-registry/shared';
import { z } from 'zod';
import ExcelJS from 'exceljs';
import { connectDb, disconnectDb } from '../config/db';
import { env } from '../config/env';
import type { Actor } from '../modules/applications/application.access';
import { Application } from '../modules/applications/application.model';
import { createManualApplication } from '../modules/applications/application.service';
import type { RequestContext } from '../modules/audit/audit.service';
import { Contract } from '../modules/contracts/contract.model';
import { createContract } from '../modules/contracts/contract.service';
import { assertWorkingDate } from '../modules/documents/document.rules';
import { Engineer } from '../modules/engineers/engineer.model';
import { createEngineer } from '../modules/engineers/engineer.service';
import { createResponse } from '../modules/responses/response.service';
import { createTechnicalConditions } from '../modules/technicalConditions/technicalConditions.service';
import { User } from '../modules/users/user.model';
import { ApiError } from '../utils/ApiError';
import { kyivToday } from '../utils/kyivDate';

const DEPARTMENT: Department = 'ODESA';
/** Engineers to add when the register names them and the directory has not got them yet. */
const NEW_ENGINEERS: Record<string, string> = { бадражан: 'Бадражан Х.В.' };
const CONTEXT: RequestContext = { userAgent: 'import of the Excel register' };

/** The register's columns (1-based), as in DATA.xlsx. */
const COL = {
  contractNumber: 1,
  phone: 3,
  email: 4,
  regSeq: 5,
  regDate: 7,
  responseNumber: 8,
  responseDate: 9,
  objectType: 10,
  contractDate: 11,
  settlement: 12,
  address: 13,
  customer: 14,
  signedDate: 19,
  tuNumber: 20,
  tuDate: 21,
  engineer: 22,
  connectionType: 23,
  gasPressure: 24,
  connectionPoint: 25,
  gasFlow: 26,
} as const;

const CONNECTION_TYPES: Record<string, string> = {
  'не стандарт': 'NON_STANDARD',
  'не стандарт (реконструкція зі збільшенням потужності)': 'NON_STANDARD_CAPACITY',
  стандарт: 'STANDARD',
  реконструкція: 'RECONSTRUCTION',
};
const PRESSURES: Record<string, string> = { низький: 'LOW', середній: 'MEDIUM', високий: 'HIGH' };
const POINTS: Record<string, string> = { надземний: 'ABOVE_GROUND', підземний: 'UNDERGROUND' };
// Empty in the file, given by the user (2026-11-26): «земля» is underground.
const TU_OVERRIDES: Record<string, { gasPressure: string; connectionPoint: string }> = {
  '48т/26-8': { gasPressure: 'MEDIUM', connectionPoint: 'UNDERGROUND' },
  '7т/26-8': { gasPressure: 'LOW', connectionPoint: 'ABOVE_GROUND' },
};
const OBJECT_TYPES: Record<string, string> = {
  побутовий: 'DOMESTIC',
  'не побутовий': 'NON_DOMESTIC',
};
const SETTLEMENT = /^(м\.|с\.|смт|селище|с-ще)|^тг\s|\sтг$|с\/р$/i;
/** Villages, urban-type settlements and territorial communities («тг Таїровська»): rural. */
const RURAL = /^(с\.|смт|селище|с-ще)|^тг\s|\sтг$|с\/р$/i;
/** Cyrillic letters typed into an email by mistake, and their Latin twins. */
const LOOKALIKES: Record<string, string> = {
  а: 'a',
  с: 'c',
  е: 'e',
  о: 'o',
  р: 'p',
  х: 'x',
  у: 'y',
  і: 'i',
};

/**
 * «немає» — no email; «a@x / b@y» — the first, the others are additional (2026-11-26); Cyrillic twins of
 * Latin letters are made Latin.
 */
function splitEmails(value: string) {
  if (!value.includes('@')) return { email: '', others: [] as string[] };
  const [email = '', ...others] = value
    .split(/[/;,\s]+/)
    .filter((part) => part.includes('@'))
    .map((part) => part.replace(/[асеорхуі]/gi, (ch) => LOOKALIKES[ch.toLowerCase()] ?? ch));
  return { email, others };
}
/** A placeholder engineer for the schemas in the dry run; the real one is resolved apart. */
const ANY_ID = '0'.repeat(24);

type Cell = ExcelJS.CellValue;

function text(value: Cell): string {
  if (value === null || value === undefined) return '';
  if (value instanceof Date) return value.toISOString().slice(0, 10);
  if (typeof value === 'object') {
    if ('richText' in value)
      return value.richText
        .map((part) => part.text)
        .join('')
        .trim();
    if ('result' in value) return text(value.result as Cell);
    if ('text' in value) return String(value.text).trim();
  }
  return String(value).trim();
}

/** A calendar date «YYYY-MM-DD» (Excel keeps them at midnight UTC), or '' for anything else. */
const date = (value: Cell) => (value instanceof Date ? value.toISOString().slice(0, 10) : '');
const lower = (value: Cell) => text(value).toLowerCase().replace(/\s+/g, ' ');

/** «Одеська обл., м. Одеса, вул. Студена, 30» → «м. Одеса» and «вул. Студена, 30». */
function splitAddress(full: string, given: string) {
  const parts = full.split(',').map((part) => part.trim());
  const at = parts.findIndex((part) => SETTLEMENT.test(part));
  if (at >= 0) {
    return { settlement: parts[at]!, objectAddress: parts.slice(at + 1).join(', '), sure: true };
  }
  const rest = parts.filter((part) => !/обл\.|р-н|район/i.test(part)).join(', ');
  return { settlement: given, objectAddress: rest, sure: false };
}

type Plan = {
  row: number;
  regNumber: string;
  problems: string[];
  notes: string[];
  skip?: string;
  engineerSurname: string;
  app: Record<string, unknown>;
  response?: { outgoingNumber: string; responseDate: string };
  tu: Record<string, unknown>;
  contract: Record<string, unknown>;
};

const messages = (error: { issues: { path: PropertyKey[]; message: string }[] }) =>
  error.issues.map((issue) => `${String(issue.path[0] ?? '')}: ${issue.message}`);

async function dateProblem(label: string, iso: string, regDate: string, today: string) {
  if (!iso) return `${label}: немає дати`;
  if (iso < regDate) return `${label} (${iso}) раніше реєстрації заяви (${regDate})`;
  if (iso > today) return `${label} (${iso}) у майбутньому`;
  try {
    await assertWorkingDate('date', iso);
  } catch (e) {
    if (e instanceof ApiError) return `${label} (${iso}): неробочий день`;
    throw e;
  }
  return null;
}

/** What one row will become, with everything that stops it. */
async function planRow(row: ExcelJS.Row, today: string): Promise<Plan> {
  const cell = (col: number) => row.getCell(col).value;
  const regSeq = text(cell(COL.regSeq));
  const regDate = date(cell(COL.regDate));
  const regNumber = `${regSeq}т/${regDate.slice(2, 4) || '??'}-8`;
  const problems: string[] = [];
  const notes: string[] = [];

  const full = text(cell(COL.address));
  const place = splitAddress(full, text(cell(COL.settlement)));
  const emails = splitEmails(text(cell(COL.email)));
  if (emails.others.length) notes.push(`додаткові email: ${emails.others.join(', ')}`);
  const objectType = OBJECT_TYPES[lower(cell(COL.objectType))];
  const typeText = lower(cell(COL.connectionType));
  const connectionType = CONNECTION_TYPES[typeText];
  if (!connectionType)
    problems.push(`невідомий тип приєднання «${text(cell(COL.connectionType))}»`);
  const phoneDigits = text(cell(COL.phone)).replace(/\D/g, '');

  const app = {
    regSeq,
    regDate,
    department: DEPARTMENT,
    customer: text(cell(COL.customer)),
    phone: phoneDigits.length === 9 ? `0${phoneDigits}` : phoneDigits,
    email: emails.email,
    extraEmails: emails.others,
    settlement: place.settlement,
    objectAddress: place.objectAddress,
    areaType: RURAL.test(place.settlement) ? 'RURAL' : 'URBAN',
    gasificationType: typeText.includes('збільшенням потужності') ? 'RECONSTRUCTION' : 'NEW',
    objectType,
    objectCategory: /\bкв\.?\s*\d|,\s*кв\b/i.test(full)
      ? 'APARTMENT'
      : objectType === 'NON_DOMESTIC'
        ? 'NON_RESIDENTIAL'
        : 'RESIDENTIAL_HOUSE',
  };
  if (!place.sure) {
    notes.push(
      `населений пункт не знайдено в адресі, узято з колонки: «${place.settlement}», місцевість: ${
        app.areaType === 'RURAL' ? 'сільська' : 'міська'
      }`,
    );
  } else if (!/^(м\.|с\.|смт|селище|с-ще)/i.test(place.settlement)) {
    notes.push(`населений пункт: «${place.settlement}» (громада), місцевість: сільська`);
  }
  const parsedApp = manualApplicationSchema(today).safeParse(app);
  if (!parsedApp.success) problems.push(...messages(parsedApp.error).map((m) => `заява — ${m}`));
  if (regDate) {
    try {
      await assertWorkingDate('regDate', regDate);
    } catch (e) {
      if (!(e instanceof ApiError)) throw e;
      problems.push(`дата заяви (${regDate}): неробочий день`);
    }
  }

  const plan: Plan = {
    row: row.number,
    regNumber,
    problems,
    notes,
    engineerSurname: lower(cell(COL.engineer)),
    app,
    tu: {},
    contract: {},
  };

  const responseNumber = text(cell(COL.responseNumber));
  if (responseNumber) {
    plan.response = { outgoingNumber: responseNumber, responseDate: date(cell(COL.responseDate)) };
    // The old register has no remarks (required since 2026-12-26).
    const parsed = createResponseSchema
      .partial({ description: true })
      // Its numbers are kept as they are («125/01-15»).
      .extend({ outgoingNumber: z.string().trim().min(1).max(OUTGOING_NUMBER_MAX) })
      .safeParse({ ...plan.response, engineer: ANY_ID });
    if (!parsed.success) problems.push(...messages(parsed.error).map((m) => `відповідь — ${m}`));
    const late = await dateProblem('дата відповіді', plan.response.responseDate, regDate, today);
    if (late) problems.push(late);
  }

  const flow = cell(COL.gasFlow);
  plan.tu = {
    tuNumber: text(cell(COL.tuNumber)),
    preparedDate: date(cell(COL.tuDate)),
    gasFlow: typeof flow === 'number' ? flow : text(flow),
    connectionType,
    gasPressure: PRESSURES[lower(cell(COL.gasPressure))] ?? '',
    connectionPoint: POINTS[lower(cell(COL.connectionPoint))] ?? '',
    ...TU_OVERRIDES[regNumber],
  };
  const parsedTu = createTechnicalConditionsSchema.safeParse({ ...plan.tu, engineer: ANY_ID });
  if (!parsedTu.success) problems.push(...messages(parsedTu.error).map((m) => `ТУ — ${m}`));
  const tuDate = await dateProblem('дата ТУ', String(plan.tu.preparedDate), regDate, today);
  if (tuDate) problems.push(tuDate);

  plan.contract = {
    contractNumber: text(cell(COL.contractNumber)),
    contractDate: date(cell(COL.contractDate)),
    signedDate: date(cell(COL.signedDate)),
    department: DEPARTMENT,
    customer: app.customer,
    address: fullAddress(app.settlement, app.objectAddress),
  };
  const parsedContract = saveContractSchema.safeParse(plan.contract);
  if (!parsedContract.success) {
    problems.push(...messages(parsedContract.error).map((m) => `договір — ${m}`));
  }
  for (const [label, iso] of [
    ['дата договору', String(plan.contract.contractDate)],
    ['дата укладання договору', String(plan.contract.signedDate)],
  ] as const) {
    const problem = iso ? await dateProblem(label, iso, regDate, today) : null;
    if (problem) problems.push(problem);
  }
  return plan;
}

async function engineerIds() {
  const rows = await Engineer.find({ department: DEPARTMENT }).select('fullName').lean();
  return new Map(
    rows.map((row) => [row.fullName.split(/\s+/)[0]!.toLowerCase(), String(row._id)] as const),
  );
}

/** The admin in whose name everything is made (applications also name their author). */
async function adminActor(): Promise<Actor & { fullName: string }> {
  const admin = await User.findOne({ role: 'ADMIN' }).lean();
  if (!admin) throw new Error('No admin user: the import is made in an admin’s name');
  return {
    id: String(admin._id),
    role: admin.role,
    department: admin.department,
    canManageRegistration: true,
    fullName: admin.fullName,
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
  if (!file) throw new Error('Usage: db:import -- <file.xlsx> [--apply]');
  await connectDb(env.MONGO_URI);
  try {
    console.log(`${apply ? 'ІМПОРТ' : 'Пробний прогін (нічого не записується)'} → ${target()}`);
    const workbook = new ExcelJS.Workbook();
    await workbook.xlsx.readFile(file);
    const sheet = workbook.worksheets[0]!;
    const today = kyivToday().iso;
    const engineers = await engineerIds();
    const plans: Plan[] = [];
    const seen = new Map<string, number>();

    for (let n = 2; n <= sheet.rowCount; n++) {
      const row = sheet.getRow(n);
      if (!row.hasValues) continue;
      const plan = await planRow(row, today);
      plans.push(plan);
      const { regSeq, regDate } = plan.app as { regSeq: string; regDate: string };
      if (
        await Application.exists({
          department: DEPARTMENT,
          regYear: Number(regDate.slice(0, 4)),
          regSeq: Number(regSeq),
        })
      ) {
        plan.skip = 'заява вже є — пропущено';
      }
      for (const [kind, key] of [
        ['номер заяви', plan.regNumber],
        ['номер договору', String(plan.contract.contractNumber)],
      ] as const) {
        const first = seen.get(`${kind}:${key}`);
        if (first) plan.problems.push(`${kind} ${key} повторює рядок ${first}`);
        else seen.set(`${kind}:${key}`, plan.row);
      }
      if (
        !plan.skip &&
        (await Contract.exists({
          department: DEPARTMENT,
          contractNumber: String(plan.contract.contractNumber),
        }))
      ) {
        plan.problems.push(`договір № ${String(plan.contract.contractNumber)} уже є в управлінні`);
      }
      if (!engineers.has(plan.engineerSurname)) {
        if (NEW_ENGINEERS[plan.engineerSurname]) {
          plan.notes.push(`інженера «${NEW_ENGINEERS[plan.engineerSurname]}» буде додано`);
        } else {
          plan.problems.push(`інженера «${plan.engineerSurname}» немає в довіднику`);
        }
      }
    }

    const ready = plans.filter((plan) => !plan.skip && plan.problems.length === 0);
    for (const plan of plans) {
      if (plan.skip) console.log(`рядок ${plan.row} (${plan.regNumber}): ${plan.skip}`);
      else if (plan.problems.length) {
        console.log(`рядок ${plan.row} (${plan.regNumber}): НЕ ВНОСИТЬСЯ`);
        for (const problem of plan.problems) console.log(`   ✗ ${problem}`);
      }
      if (!plan.skip) for (const note of plan.notes) console.log(`   · ${plan.regNumber}: ${note}`);
    }
    console.log(
      `\nУсього рядків: ${plans.length}; готові: ${ready.length}; з помилками: ${
        plans.filter((plan) => !plan.skip && plan.problems.length).length
      }; уже є: ${plans.filter((plan) => plan.skip).length}.`,
    );
    if (!apply) return;

    const actor = await adminActor();
    let done = 0;
    for (const plan of ready) {
      let step = 'інженер';
      try {
        let engineer = engineers.get(plan.engineerSurname);
        if (!engineer) {
          const added = await createEngineer(
            { fullName: NEW_ENGINEERS[plan.engineerSurname]!, department: DEPARTMENT },
            actor,
            CONTEXT,
          );
          engineer = String(added.id);
          engineers.set(plan.engineerSurname, engineer);
        }
        step = 'заява';
        const app = await createManualApplication(
          manualApplicationSchema(today).parse(plan.app),
          DEPARTMENT,
          actor,
          CONTEXT,
        );
        if (plan.response) {
          step = 'відповідь';
          await createResponse(app.id, { ...plan.response, engineer }, actor, CONTEXT);
        }
        step = 'ТУ';
        await createTechnicalConditions(
          app.id,
          createTechnicalConditionsSchema.parse({ ...plan.tu, engineer }),
          actor,
          CONTEXT,
        );
        step = 'договір';
        await createContract(app.id, saveContractSchema.parse(plan.contract), actor, CONTEXT);
        done++;
      } catch (e) {
        console.log(`рядок ${plan.row} (${plan.regNumber}): помилка на кроці «${step}»`, e);
      }
    }
    console.log(`Внесено повністю: ${done} з ${ready.length}.`);
  } finally {
    await disconnectDb();
  }
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
