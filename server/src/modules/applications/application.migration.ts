import { DEFAULT_DEPARTMENT, fullAddress } from '@tu-registry/shared';
import mongoose, { Types } from 'mongoose';
import { Contract } from '../contracts/contract.model';
import { Counter } from '../numbering/counter.model';
import { recomputeProcessing } from '../processing/processing.summary';
import { ApplicationResponse } from '../responses/response.model';
import { TechnicalConditions } from '../technicalConditions/technicalConditions.model';
import { User } from '../users/user.model';
import { Application } from './application.model';

/**
 * The object category became required after applications already existed. Those get OTHER
 * without wording (agreed 2026-11-15); the wording is asked for only if someone later edits
 * the category. Idempotent: returns how many records were updated.
 */
export async function backfillObjectCategory() {
  const { modifiedCount } = await Application.updateMany(
    { objectCategory: mongoose.trusted({ $exists: false }) },
    { $set: { objectCategory: 'OTHER' } },
  );
  return modifiedCount;
}

// "м. Київ", "с. Гора", "смт Гостомель", "сел. Козин", "с-ще Слобожанське" — up to the first comma.
const LEADING_SETTLEMENT =
  /^\s*((?:м|с|смт|сел|с-ще|селище|село|місто)\.?\s+[^,]+?)\s*,\s*(\S.*?)\s*$/iu;

/**
 * Splits "м. Київ, вул. Шевченка, 1" into the settlement and the rest of the address.
 * Returns null when the address does not start with a recognizable settlement.
 */
export function splitSettlement(address: string) {
  const match = LEADING_SETTLEMENT.exec(address);
  return match ? { settlement: match[1]!, objectAddress: match[2]! } : null;
}

/**
 * The settlement became a separate required field after applications already existed
 * (agreed 2026-11-15). Where the address starts with it, it is moved out of the address;
 * other records keep their address and stay without a settlement until someone edits them.
 * Idempotent: returns how many records were updated.
 */
export async function backfillSettlement() {
  const rows = await Application.find({ settlement: mongoose.trusted({ $exists: false }) })
    .select('objectAddress')
    .lean();
  const updates = rows.flatMap((row) => {
    const split = splitSettlement(row.objectAddress);
    return split ? [{ updateOne: { filter: { _id: row._id }, update: { $set: split } } }] : [];
  });
  if (updates.length === 0) return 0;
  const { modifiedCount } = await Application.bulkWrite(updates);
  return modifiedCount;
}

const ADDRESS_MAX = 500;

/**
 * The cadastral number field was removed (agreed 2026-11-15, stage 12). Stored numbers move
 * to the end of the address ("вул. Шевченка, 1; кад. № 3220481301:01:007:0012"), so nothing
 * is lost and the address search still finds them. Works on the raw collection: the field is
 * no longer in the schema, and strictQuery would drop it from a model query. A record whose
 * address would exceed the limit is left untouched and reported. Idempotent.
 */
export async function moveCadastralNumberIntoAddress() {
  const rows = await Application.collection
    .find(
      { cadastralNumber: { $exists: true } },
      { projection: { objectAddress: 1, cadastralNumber: 1 } },
    )
    .toArray();
  const skipped: string[] = [];
  const updates = rows.flatMap((row) => {
    const address = `${row.objectAddress}; кад. № ${row.cadastralNumber}`;
    if (address.length > ADDRESS_MAX) {
      skipped.push(String(row._id));
      return [];
    }
    return [
      {
        updateOne: {
          filter: { _id: row._id },
          update: { $set: { objectAddress: address }, $unset: { cadastralNumber: '' } },
        },
      },
    ];
  });
  const moved =
    updates.length > 0 ? (await Application.collection.bulkWrite(updates)).modifiedCount : 0;
  return { moved, skipped };
}

const URBAN_SETTLEMENT = /^(?:м|смт|місто)\.?\s/iu;
const RURAL_SETTLEMENT = /^(?:с|сел|с-ще|село|селище)\.?\s/iu;

/** "м. Київ", "смт Гостомель" → URBAN; "с. Гора", "сел. Козин" → RURAL; otherwise unknown. */
export function areaTypeOf(settlement: string) {
  if (URBAN_SETTLEMENT.test(settlement)) return 'URBAN' as const;
  if (RURAL_SETTLEMENT.test(settlement)) return 'RURAL' as const;
  return null;
}

/**
 * The area type became required after applications already existed (agreed 2026-11-15,
 * stage 12). It is derived from the settlement's prefix where that is clear; other records
 * stay without it until someone edits them. Idempotent: returns how many records were updated.
 */
export async function backfillAreaType() {
  const rows = await Application.find({
    areaType: mongoose.trusted({ $exists: false }),
    settlement: mongoose.trusted({ $exists: true }),
  })
    .select('settlement')
    .lean();
  const updates = rows.flatMap((row) => {
    const areaType = areaTypeOf(row.settlement!);
    return areaType
      ? [{ updateOne: { filter: { _id: row._id }, update: { $set: { areaType } } } }]
      : [];
  });
  if (updates.length === 0) return 0;
  const { modifiedCount } = await Application.bulkWrite(updates);
  return modifiedCount;
}

/**
 * Departments arrived in stage 13 (agreed 2026-11-16): existing users and applications were
 * all Одеське. An admin then moves the users who belong elsewhere. Idempotent.
 */
export async function assignDefaultDepartment() {
  const missing = { department: mongoose.trusted({ $exists: false }) };
  const set = { $set: { department: DEFAULT_DEPARTMENT } };
  const users = (await User.updateMany(missing, set)).modifiedCount;
  const applications = (await Application.updateMany(missing, set)).modifiedCount;
  return { users, applications };
}

/**
 * Counters were per year ({ _id: 2026 }); now per year and department ("2026:ODESA"). The
 * old ones continue as Одеське's, so its numbering goes on without a gap. Idempotent.
 */
export async function moveCountersToDefaultDepartment() {
  // Old ids are bare years (numbers); new ones are strings.
  const legacy = await Counter.collection.find({ _id: { $not: { $type: 'string' } } }).toArray();
  for (const counter of legacy) {
    await Counter.collection.updateOne(
      { _id: `${String(counter._id)}:${DEFAULT_DEPARTMENT}` } as never,
      { $max: { lastSeq: counter.lastSeq as number }, $setOnInsert: { createdAt: new Date() } },
      { upsert: true },
    );
    await Counter.collection.deleteOne({ _id: counter._id });
  }
  return legacy.length;
}

/**
 * Before stage 13 a number was unique within the year across everything; now within the year
 * and department. The old unique index would forbid the same number in two departments.
 */
export async function dropYearWideUniqueNumberIndex() {
  const indexes = await Application.collection.indexes();
  const legacy = indexes.find(
    (index) =>
      index.unique && JSON.stringify(index.key) === JSON.stringify({ regYear: 1, regSeq: 1 }),
  );
  if (!legacy?.name) return false;
  await Application.collection.dropIndex(legacy.name);
  return true;
}

/**
 * Stage 17.5: the processing summary of every application — computed from its documents where
 * it has any, REGISTERED otherwise. Returns how many had none yet; a repeated run finds none.
 */
export async function backfillProcessing() {
  const withDocuments = new Set(
    (
      await Promise.all([
        ApplicationResponse.distinct('applicationId'),
        TechnicalConditions.distinct('applicationId'),
        // The contract has its own stage since 2026-11-26.
        Contract.distinct('applicationId'),
      ])
    )
      .flat()
      .map(String),
  );
  const missing = await Application.find({ processing: mongoose.trusted({ $exists: false }) })
    .select('_id')
    .lean();
  for (const id of new Set([...withDocuments, ...missing.map((app) => String(app._id))])) {
    await recomputeProcessing(new Types.ObjectId(id));
  }
  return missing.length;
}

/**
 * Stage 19: «Замовник за ТУ» and «Адреса за ТУ» became fields of the technical conditions.
 * Sets prepared before take the application's customer and address. Works on the raw
 * collection: the model would refuse to load records without the now required fields.
 * Idempotent: returns how many sets were filled in.
 */
export async function backfillTechnicalConditionsCustomer() {
  const rows = await TechnicalConditions.collection
    .find(
      { $or: [{ customer: { $exists: false } }, { address: { $exists: false } }] },
      { projection: { applicationId: 1 } },
    )
    .toArray();
  if (rows.length === 0) return 0;
  const apps = await Application.find({
    _id: mongoose.trusted({ $in: rows.map((row) => row.applicationId) }),
  })
    .select('customer settlement objectAddress')
    .lean();
  const byId = new Map(apps.map((app) => [String(app._id), app]));
  const updates = rows.flatMap((row) => {
    const app = byId.get(String(row.applicationId));
    if (!app) return [];
    const $set = {
      customer: app.customer,
      address: fullAddress(app.settlement ?? null, app.objectAddress),
    };
    return [{ updateOne: { filter: { _id: row._id }, update: { $set } } }];
  });
  if (updates.length === 0) return 0;
  const { modifiedCount } = await TechnicalConditions.collection.bulkWrite(updates);
  return modifiedCount;
}
