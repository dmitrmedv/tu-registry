import {
  type ApplicationDto,
  INSTALLATION_KIND_LABELS,
  type InstallationDto,
  type InstallationKind,
} from '@tu-registry/shared';
import { type ReactNode, useState } from 'react';
import { canDeleteDocument, canManageDocuments, canRestoreDocument } from '@/features/applications';
import { useCurrentUser } from '@/features/auth';
import { DocumentFrame, DocumentNotes, documentStyles as styles } from '@/features/documents';
import { toApiError } from '@/shared/api/apiError';
import { formatCalendarDate, formatDateTime } from '@/shared/lib/format';
import { notifyError, notifySuccess } from '@/shared/lib/notify';
import { Badge, DataList, DataRow, IconButton } from '@/shared/ui';
import { installationName } from './installationName';
import { useRestoreInstallation } from './queries';

type Props = {
  app: ApplicationDto;
  kind: InstallationKind;
  /** The installations of this kind, in the order made. */
  installations: InstallationDto[];
  /** ＋ for another kind, in the last frame's footer. */
  addButton?: ReactNode;
  /** The additional agreement it is made to, by name (2026-12-13). */
  agreementOf?: (installation: InstallationDto) => string | undefined;
  onEdit: (installation: InstallationDto) => void;
  onCancel: (installation: InstallationDto) => void;
  onDelete: (installation: InstallationDto) => void;
};

/**
 * One kind of the installation in its own frame (2026-12-02): «Зовнішні мережі», «Внутрішні
 * мережі» or «Реконструкція» — the valid one first, cancelled ones paged with ‹ ›.
 */
export function InstallationFrame({
  app,
  kind,
  installations,
  addButton,
  agreementOf,
  onEdit,
  onCancel,
  onDelete,
}: Props) {
  const user = useCurrentUser();
  const restore = useRestoreInstallation(app.id);
  const [shownId, setShownId] = useState<string | null>(null);
  const manage = canManageDocuments(app, user);

  const valid = installations.find((row) => !row.cancellation);
  const shown = installations.find((row) => row.id === shownId) ?? valid ?? installations.at(-1)!;
  const position = installations.indexOf(shown);

  const restoreShown = async () => {
    try {
      await restore.mutateAsync({ id: shown.id, version: shown.version });
      notifySuccess(`${installationName(shown)} відновлено`);
    } catch (e) {
      notifyError(toApiError(e).message);
    }
  };

  return (
    <DocumentFrame
      title={INSTALLATION_KIND_LABELS[kind]}
      label={`${installationName(shown)} від ${formatCalendarDate(shown.transferDate)}`}
      cancelled={Boolean(shown.cancellation)}
      footer={
        <div className={styles.frameFooterEnd}>
          {installations.length > 1 && (
            <div className={styles.frameActions}>
              <IconButton
                icon="chevronLeft"
                label="Попередній монтаж"
                disabled={position === 0}
                onClick={() => setShownId(installations[position - 1]!.id)}
              />
              <IconButton
                icon="chevronRight"
                label="Наступний монтаж"
                disabled={position === installations.length - 1}
                onClick={() => setShownId(installations[position + 1]!.id)}
              />
            </div>
          )}
          <div className={styles.frameActions}>
            {addButton}
            {manage && !shown.cancellation && (
              <>
                <IconButton icon="pencil" label="Редагувати" onClick={() => onEdit(shown)} />
                <IconButton
                  icon="ban"
                  label="Скасувати"
                  tone="danger"
                  onClick={() => onCancel(shown)}
                />
              </>
            )}
            {shown.cancellation && canRestoreDocument(app, user) && (
              <IconButton
                icon="restore"
                label="Відновити"
                loading={restore.isPending}
                onClick={restoreShown}
              />
            )}
            {canDeleteDocument(app, user) && (
              <IconButton
                icon="trash"
                label="Видалити"
                tone="danger"
                onClick={() => onDelete(shown)}
              />
            )}
          </div>
        </div>
      }
    >
      {shown.cancellation && (
        <span className={styles.frameBadge}>
          <Badge tone="danger">Скасовано</Badge>
        </span>
      )}
      <DataList labels="fixed">
        <DataRow label="До додаткової угоди">{agreementOf?.(shown)}</DataRow>
        <DataRow label="Монтажна організація">{shown.organization.name}</DataRow>
        <DataRow label="Передано проєктну документацію">
          {formatCalendarDate(shown.transferDate)}
        </DataRow>
        <DataRow label="Відповідальна особа">{shown.supervisor.fullName}</DataRow>
        <DataRow label="Днів на виконання">{shown.workDays}</DataRow>
        <DataRow label="Строк виконання">
          {formatCalendarDate(shown.dueDate)}
          {shown.overdueDays > 0 && (
            <>
              {' '}
              <Badge tone="danger">Прострочено на {shown.overdueDays} дн.</Badge>
            </>
          )}
        </DataRow>
        <DataRow label="Внесено">{formatDateTime(shown.createdAt)}</DataRow>
      </DataList>
      <DocumentNotes cancellation={shown.cancellation} previousScans={[]} onOpenScan={() => {}} />
    </DocumentFrame>
  );
}
