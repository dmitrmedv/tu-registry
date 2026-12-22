import {
  type ApplicationDto,
  type InstallationDto,
  type InstallationKind,
  installationKindsFor,
  kindExcludesSubcontract,
} from '@tu-registry/shared';
import clsx from 'clsx';
import { useState } from 'react';
import { canManageDocuments } from '@/features/applications';
import { useCurrentUser } from '@/features/auth';
import { CancelDocumentDialog, documentStyles as styles } from '@/features/documents';
import { useAgreementSources, useSubcontracts } from '@/features/subcontracts';
import { useTechnicalConditions } from '@/features/technicalConditions';
import { toApiError } from '@/shared/api/apiError';
import { notifyError, notifySuccess } from '@/shared/lib/notify';
import { CardFooter, ConfirmDialog, IconButton, LoadFailed, Spinner } from '@/shared/ui';
import { InstallationDialog } from './InstallationDialog';
import { InstallationFrame } from './InstallationFrame';
import { installationName } from './installationName';
import { useCancelInstallation, useDeleteInstallation, useInstallations } from './queries';

type DialogState =
  | { kind: 'none' }
  | { kind: 'create' }
  | { kind: 'edit'; installation: InstallationDto }
  | { kind: 'cancel'; installation: InstallationDto }
  | { kind: 'delete'; installation: InstallationDto };

/** The external networks (or a reconstruction) on the left, the internal ones on the right. */
const FRAME_ORDER: InstallationKind[] = ['EXTERNAL', 'RECONSTRUCTION', 'INTERNAL'];

/**
 * The «Монтаж» tab of the card (2026-12-02): a frame for each kind of installation — the
 * external networks first, then the internal ones the customer asked for later, whichever was
 * made first; a single kind takes the left. ＋ adds a kind with no valid installation yet that
 * the valid TU (and a subcontract in force) leaves open; the server enforces it too.
 */
export function InstallationTab({ app }: { app: ApplicationDto }) {
  const user = useCurrentUser();
  const list = useInstallations(app.id);
  const technicalConditions = useTechnicalConditions(app.id);
  const subcontracts = useSubcontracts(app.id);
  const sources = useAgreementSources(app.id);
  const cancel = useCancelInstallation(app.id);
  const remove = useDeleteInstallation(app.id);
  const [dialog, setDialog] = useState<DialogState>({ kind: 'none' });
  const close = () => setDialog({ kind: 'none' });

  if (list.isPending) return <Spinner label="Завантаження монтажу…" />;
  if (list.isError) return <LoadFailed error={list.error} onRetry={() => list.refetch()} />;

  const installations = list.data;
  const kinds = FRAME_ORDER.filter((kind) => installations.some((row) => row.kind === kind));
  const connectionType = technicalConditions.data?.find((row) => !row.cancellation)?.connectionType;
  // With agreements (2026-12-13) the external networks are per queue: free while one is.
  const agreements =
    connectionType && connectionType !== 'STANDARD'
      ? sources.choices(subcontracts.data ?? [])
      : null;
  const takenKinds = installations
    .filter((row) => !row.cancellation && !(agreements && kindExcludesSubcontract(row.kind)))
    .map((row) => row.kind);
  const subcontractInForce = agreements
    ? !agreements.some((choice) => !choice.takenBy)
    : (subcontracts.data?.some((row) => !row.cancellation) ?? false);
  const freeKinds = connectionType
    ? installationKindsFor(connectionType, subcontractInForce).filter(
        (kind) => !takenKinds.includes(kind),
      )
    : [];
  // Before the TU (or while they load) ＋ stays, as before: the server says what is missing.
  const canAdd = !connectionType ? takenKinds.length === 0 : freeKinds.length > 0;
  const addButton = canManageDocuments(app, user) && canAdd && (
    <IconButton icon="plus" label="Додати монтаж" onClick={() => setDialog({ kind: 'create' })} />
  );

  return (
    <>
      {kinds.length > 0 ? (
        <div className={clsx(styles.split, styles.splitFill)}>
          {kinds.map((kind, index) => (
            <InstallationFrame
              key={kind}
              app={app}
              kind={kind}
              installations={installations.filter((row) => row.kind === kind)}
              agreementOf={(installation) =>
                agreements?.find((choice) => choice.invoiceId === installation.invoiceId)?.label
              }
              addButton={index === kinds.length - 1 ? addButton : undefined}
              onEdit={(installation) => setDialog({ kind: 'edit', installation })}
              onCancel={(installation) => setDialog({ kind: 'cancel', installation })}
              onDelete={(installation) => setDialog({ kind: 'delete', installation })}
            />
          ))}
        </div>
      ) : (
        <>
          <p className={styles.muted}>Монтаж ще не внесено.</p>
          <CardFooter actions={addButton} />
        </>
      )}

      {(dialog.kind === 'create' || dialog.kind === 'edit') && (
        <InstallationDialog
          app={app}
          installation={dialog.kind === 'edit' ? dialog.installation : undefined}
          onClose={close}
          onSaved={(saved) => {
            notifySuccess(
              `${installationName(saved)} ${dialog.kind === 'edit' ? 'збережено' : 'додано'}`,
            );
            close();
          }}
        />
      )}
      {dialog.kind === 'delete' && (
        <ConfirmDialog
          open
          danger
          title={`Видалити ${installationName(dialog.installation, 'монтаж')}?`}
          confirmLabel="Видалити"
          loading={remove.isPending}
          onCancel={close}
          onConfirm={async () => {
            const { installation } = dialog;
            try {
              await remove.mutateAsync({ id: installation.id, version: installation.version });
              close();
              notifySuccess(`${installationName(installation)} видалено`);
            } catch (e) {
              notifyError(toApiError(e).message);
            }
          }}
        >
          <p>Монтаж буде видалено назавжди. Цю дію не можна скасувати.</p>
        </ConfirmDialog>
      )}
      {dialog.kind === 'cancel' && (
        <CancelDocumentDialog
          title={`Скасувати ${installationName(dialog.installation, 'монтаж')}?`}
          onClose={close}
          onConfirm={(reason) =>
            cancel.mutateAsync({
              id: dialog.installation.id,
              input: { reason, version: dialog.installation.version },
            })
          }
        />
      )}
    </>
  );
}
