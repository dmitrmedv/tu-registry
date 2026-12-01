import type { SubcontractFileKind } from '@tu-registry/shared';
import mongoose from 'mongoose';
import { ApiError } from '../../utils/ApiError';
import { clock } from '../../utils/clock';
import type { Actor } from '../applications/application.access';
import { loadApplication } from '../applications/application.edit.service';
import type { RequestContext } from '../audit/audit.service';
import {
  deleteStoredFile,
  looksLikePdf,
  removeFile,
  scanDisplayName,
  scanPath,
  storeScan,
} from '../scans/scan.storage';
import { Subcontract } from './subcontract.model';
import {
  auditSubcontract,
  loadChangeableSubcontract,
  loadSubcontract,
  subcontractConflict,
  subcontractDto,
} from './subcontract.service';

type UploadedFile = { path: string; originalname: string; size: number };

const pdf = {
  type: 'pdf',
  looksRight: looksLikePdf,
  wrong: () => new ApiError(400, 'SCAN_NOT_PDF', 'Файл не є PDF-документом'),
} as const;

/** How each file of a subcontract is stored and checked; one of each. */
const FILES = {
  scan: pdf,
  // IMD has no known signature: only an empty file is refused (like the estimate's).
  estimate: {
    type: 'imd',
    looksRight: async () => true,
    wrong: () => new ApiError(400, 'NOT_IMD', 'Файл кошторису порожній'),
  },
  estimateScan: pdf,
} as const;

/** Checked before the file is read (a refusal costs no upload), and again when it is stored. */
export async function assertFileEditable(applicationId: string, id: string, actor: Actor) {
  await loadChangeableSubcontract(applicationId, id, actor);
}

/**
 * Adds or replaces the signed scan, the estimate or its scan. A replaced file is deleted: the
 * subcontract keeps one of each, and the audit records the change. Files do not bump the version.
 */
export async function attachSubcontractFile(
  applicationId: string,
  id: string,
  kind: SubcontractFileKind,
  file: UploadedFile,
  actor: Actor,
  context: RequestContext,
) {
  const rule = FILES[kind];
  try {
    const { app, subcontract: contract } = await loadChangeableSubcontract(
      applicationId,
      id,
      actor,
    );
    if (file.size === 0 || !(await rule.looksRight(file.path))) throw rule.wrong();
    const previous = contract[kind];
    const fileId = await storeScan(file.path, rule.type);
    const stored = {
      fileId,
      name: scanDisplayName(file.originalname),
      size: file.size,
      uploadedAt: clock.now(),
      uploadedBy: actor.id,
    };
    // The file seen is the one replaced: a concurrent upload makes this one a conflict.
    const { matchedCount } = await Subcontract.updateOne(
      {
        _id: contract._id,
        [`${kind}.fileId`]: previous ? previous.fileId : mongoose.trusted({ $exists: false }),
      },
      { $set: { [kind]: stored, updatedBy: actor.id } },
    );
    if (matchedCount === 0) {
      await deleteStoredFile(fileId, rule.type);
      throw subcontractConflict();
    }
    // Not the file name: it may well name the customer.
    await auditSubcontract('SUBCONTRACT_UPDATED', actor, app, contract, context, {
      changes: [{ field: kind, from: previous ? 'файл' : null, to: 'новий файл' }],
    });
    if (previous) await deleteStoredFile(previous.fileId, rule.type);
    return subcontractDto(app, id);
  } finally {
    // Whatever happened, nothing stays in the upload folder (a moved file is already gone).
    await removeFile(file.path);
  }
}

export async function removeSubcontractFile(
  applicationId: string,
  id: string,
  kind: SubcontractFileKind,
  actor: Actor,
  context: RequestContext,
) {
  const { app, subcontract: contract } = await loadChangeableSubcontract(applicationId, id, actor);
  const current = contract[kind];
  if (!current) throw ApiError.notFound('Файл не знайдено');
  const { matchedCount } = await Subcontract.updateOne(
    { _id: contract._id, [`${kind}.fileId`]: current.fileId },
    { $unset: { [kind]: 1 }, $set: { updatedBy: actor.id } },
  );
  if (matchedCount === 0) throw subcontractConflict();
  await auditSubcontract('SUBCONTRACT_UPDATED', actor, app, contract, context, {
    changes: [{ field: kind, from: 'файл', to: null }],
  });
  // After the change: a refused removal must not lose the file still in place.
  await deleteStoredFile(current.fileId, FILES[kind].type);
  return subcontractDto(app, id);
}

/** A file of a visible application's subcontract, a cancelled one included. */
export async function subcontractFile(
  applicationId: string,
  id: string,
  kind: SubcontractFileKind,
  actor: Actor,
) {
  const app = await loadApplication(applicationId, actor);
  const stored = (await loadSubcontract(app, id))[kind];
  if (!stored) throw ApiError.notFound('Файл не знайдено');
  const { type } = FILES[kind];
  return { path: scanPath(stored.fileId, type), name: stored.name, type };
}
