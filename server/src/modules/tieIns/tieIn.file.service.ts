import type { TieInFileKind } from '@tu-registry/shared';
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
import { TieIn } from './tieIn.model';
import {
  auditTieIn,
  loadChangeableTieIn,
  loadTieIn,
  tieInConflict,
  type TieInRecord,
  tieInDto,
} from './tieIn.service';

type UploadedFile = { path: string; originalname: string; size: number };

/** The act of the connection service follows the tie-in: only once its date is there. */
function assertFileAllowed(tieIn: TieInRecord, kind: TieInFileKind) {
  if (kind === 'act' && !tieIn.tieInDate) {
    throw new ApiError(
      409,
      'NO_TIE_IN_DATE',
      'Скан акта надання послуги з приєднання додають після дати фактичного врізання',
    );
  }
}

/** Checked before the file is read (a refusal costs no upload), and again when it is stored. */
export async function assertFileEditable(
  applicationId: string,
  id: string,
  kind: TieInFileKind,
  actor: Actor,
) {
  const { tieIn } = await loadChangeableTieIn(applicationId, id, actor);
  assertFileAllowed(tieIn, kind);
}

/**
 * Adds or replaces the scheme, the form N or the act (PDF). A replaced file is deleted: the
 * tie-in keeps one of each. Files do not bump the version.
 */
export async function attachTieInFile(
  applicationId: string,
  id: string,
  kind: TieInFileKind,
  file: UploadedFile,
  actor: Actor,
  context: RequestContext,
) {
  try {
    const { app, tieIn } = await loadChangeableTieIn(applicationId, id, actor);
    assertFileAllowed(tieIn, kind);
    if (file.size === 0 || !(await looksLikePdf(file.path))) {
      throw new ApiError(400, 'SCAN_NOT_PDF', 'Файл не є PDF-документом');
    }
    const previous = tieIn[kind];
    const fileId = await storeScan(file.path, 'pdf');
    const stored = {
      fileId,
      name: scanDisplayName(file.originalname),
      size: file.size,
      uploadedAt: clock.now(),
      uploadedBy: actor.id,
    };
    // The file seen is the one replaced: a concurrent upload makes this one a conflict.
    const { matchedCount } = await TieIn.updateOne(
      {
        _id: tieIn._id,
        [`${kind}.fileId`]: previous ? previous.fileId : mongoose.trusted({ $exists: false }),
      },
      { $set: { [kind]: stored, updatedBy: actor.id } },
    );
    if (matchedCount === 0) {
      await deleteStoredFile(fileId, 'pdf');
      throw tieInConflict();
    }
    // Not the file name: it may well name the customer.
    await auditTieIn('TIE_IN_UPDATED', actor, app, tieIn, context, {
      changes: [{ field: kind, from: previous ? 'файл' : null, to: 'новий файл' }],
    });
    if (previous) await deleteStoredFile(previous.fileId, 'pdf');
    return tieInDto(app, id);
  } finally {
    // Whatever happened, nothing stays in the upload folder (a moved file is already gone).
    await removeFile(file.path);
  }
}

export async function removeTieInFile(
  applicationId: string,
  id: string,
  kind: TieInFileKind,
  actor: Actor,
  context: RequestContext,
) {
  const { app, tieIn } = await loadChangeableTieIn(applicationId, id, actor);
  const current = tieIn[kind];
  if (!current) throw ApiError.notFound('Файл не знайдено');
  const { matchedCount } = await TieIn.updateOne(
    { _id: tieIn._id, [`${kind}.fileId`]: current.fileId },
    { $unset: { [kind]: 1 }, $set: { updatedBy: actor.id } },
  );
  if (matchedCount === 0) throw tieInConflict();
  await auditTieIn('TIE_IN_UPDATED', actor, app, tieIn, context, {
    changes: [{ field: kind, from: 'файл', to: null }],
  });
  // After the change: a refused removal must not lose the file still in place.
  await deleteStoredFile(current.fileId, 'pdf');
  return tieInDto(app, id);
}

/** A file of a visible application's tie-in, a cancelled one included. */
export async function tieInFile(
  applicationId: string,
  id: string,
  kind: TieInFileKind,
  actor: Actor,
) {
  const app = await loadApplication(applicationId, actor);
  const stored = (await loadTieIn(app, id))[kind];
  if (!stored) throw ApiError.notFound('Файл не знайдено');
  return { path: scanPath(stored.fileId, 'pdf'), name: stored.name, type: 'pdf' as const };
}
