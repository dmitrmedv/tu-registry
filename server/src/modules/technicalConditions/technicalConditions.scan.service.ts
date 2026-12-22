import mongoose from 'mongoose';
import { ApiError } from '../../utils/ApiError';
import { clock } from '../../utils/clock';
import type { Actor } from '../applications/application.access';
import { loadApplication, loadEditableApplication } from '../applications/application.edit.service';
import type { RequestContext } from '../audit/audit.service';
import {
  auditDocument,
  attachDocumentScan,
  documentScanFile,
  removeDocumentScan,
  loadChangeable,
  loadDocument,
} from '../documents/document.service';
import {
  deleteStoredFile,
  looksLikeDocx,
  removeFile,
  scanDisplayName,
  scanPath,
  storeScan,
} from '../scans/scan.storage';
import { TechnicalConditions } from './technicalConditions.model';
import { TECHNICAL_CONDITIONS, technicalConditionsDto } from './technicalConditions.service';

type UploadedFile = { path: string; originalname: string; size: number };

async function loadScanEditable(applicationId: string, id: string, actor: Actor) {
  const app = await loadEditableApplication(applicationId, actor);
  return { app, current: await loadChangeable(TECHNICAL_CONDITIONS, app, id) };
}

/** Checked before the file is read (a refusal costs no upload), and again when it is stored. */
export async function assertScanEditable(applicationId: string, id: string, actor: Actor) {
  await loadScanEditable(applicationId, id, actor);
}

export async function attachScan(
  applicationId: string,
  id: string,
  file: UploadedFile,
  actor: Actor,
  context: RequestContext,
) {
  const app = await attachDocumentScan(
    TECHNICAL_CONDITIONS,
    () => loadScanEditable(applicationId, id, actor),
    file,
    actor,
    context,
  );
  return technicalConditionsDto(app, id);
}

export async function removeScan(
  applicationId: string,
  id: string,
  actor: Actor,
  context: RequestContext,
) {
  const app = await removeDocumentScan(
    TECHNICAL_CONDITIONS,
    () => loadScanEditable(applicationId, id, actor),
    actor,
    context,
  );
  return technicalConditionsDto(app, id);
}

export async function scanFile(
  applicationId: string,
  id: string,
  fileId: string | undefined,
  actor: Actor,
) {
  const app = await loadApplication(applicationId, actor);
  return documentScanFile(await loadDocument(TECHNICAL_CONDITIONS, app, id), fileId);
}

/**
 * Adds or replaces the conditions' Word document (2026-12-19), optional; the replaced file is
 * deleted. Like a scan it does not bump the version.
 */
export async function attachDocument(
  applicationId: string,
  id: string,
  file: UploadedFile,
  actor: Actor,
  context: RequestContext,
) {
  try {
    const { app, current } = await loadScanEditable(applicationId, id, actor);
    if (!(await looksLikeDocx(file.path))) {
      throw new ApiError(400, 'NOT_DOCX', 'Файл не є документом Word (.docx)');
    }
    const previous = current.document ?? null;
    const fileId = await storeScan(file.path, 'docx');
    const document = {
      fileId,
      name: scanDisplayName(file.originalname),
      size: file.size,
      uploadedAt: clock.now(),
      uploadedBy: actor.id,
    };
    // The document seen is the one replaced: a concurrent upload makes this one a conflict.
    const { matchedCount } = await TechnicalConditions.updateOne(
      {
        _id: current._id,
        'document.fileId': previous ? previous.fileId : mongoose.trusted({ $exists: false }),
      },
      { $set: { document, updatedBy: actor.id } },
    );
    if (matchedCount === 0) {
      await deleteStoredFile(fileId, 'docx');
      throw ApiError.conflict(TECHNICAL_CONDITIONS.messages.conflict);
    }
    // Not the file name: it may well name the customer.
    await auditDocument(TECHNICAL_CONDITIONS, 'TU_UPDATED', actor, app, current, context, {
      changes: [{ field: 'document', from: previous ? 'файл' : null, to: 'новий файл' }],
    });
    if (previous) await deleteStoredFile(previous.fileId, 'docx');
    return technicalConditionsDto(app, id);
  } finally {
    // Whatever happened, nothing stays in the upload folder (a moved file is already gone).
    await removeFile(file.path);
  }
}

/** Removes the conditions' Word document; the file goes after the change. */
export async function removeDocument(
  applicationId: string,
  id: string,
  actor: Actor,
  context: RequestContext,
) {
  const { app, current } = await loadScanEditable(applicationId, id, actor);
  if (!current.document) throw ApiError.notFound('Документ ТУ не знайдено');
  const { matchedCount } = await TechnicalConditions.updateOne(
    { _id: current._id, 'document.fileId': current.document.fileId },
    { $unset: { document: 1 }, $set: { updatedBy: actor.id } },
  );
  if (matchedCount === 0) throw ApiError.conflict(TECHNICAL_CONDITIONS.messages.conflict);
  await auditDocument(TECHNICAL_CONDITIONS, 'TU_UPDATED', actor, app, current, context, {
    changes: [{ field: 'document', from: 'файл', to: null }],
  });
  // After the change: a refused removal must not lose the file still in place.
  await deleteStoredFile(current.document.fileId, 'docx');
  return technicalConditionsDto(app, id);
}

/** The Word document of a visible application's conditions, cancelled ones included. */
export async function documentFile(applicationId: string, id: string, actor: Actor) {
  const app = await loadApplication(applicationId, actor);
  const tu = await loadDocument(TECHNICAL_CONDITIONS, app, id);
  if (!tu.document) throw ApiError.notFound('Документ ТУ не знайдено');
  return {
    path: scanPath(tu.document.fileId, 'docx'),
    name: tu.document.name,
    type: 'docx' as const,
  };
}
