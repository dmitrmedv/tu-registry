import { type ApplicationDto, type TechnicalConditionsDto } from '@tu-registry/shared';
import { useState } from 'react';
import {
  canDeleteDocument,
  canManageDocuments,
  canRestoreDocument,
  CommentBlock,
  PartyTag,
} from '@/features/applications';
import { useCurrentUser } from '@/features/auth';
import {
  CancelDocumentDialog,
  DocumentFrame,
  DocumentNotes,
  documentStyles as styles,
  PagedDocument,
  ScanButton,
} from '@/features/documents';
import { TuPaymentFrame } from '@/features/tuPayments';
import { toApiError } from '@/shared/api/apiError';
import { formatGasFlow, shortName } from '@/shared/lib/format';
import {
  CONNECTION_POINT_LABELS,
  CONNECTION_TYPE_LABELS,
  GAS_PRESSURE_LABELS,
} from '@/shared/lib/labels';
import { openPdf } from '@/shared/lib/pdf';
import { notifyError, notifySuccess } from '@/shared/lib/notify';
import {
  Badge,
  CardFooter,
  DataList,
  DataRow,
  ConfirmDialog,
  IconButton,
  IconLink,
  LoadFailed,
  Spinner,
  ShortText,
} from '@/shared/ui';
import { technicalConditionsApi } from './api';
import { tuTitle } from './tuTitle';
import viewStyles from './TechnicalConditionsView.module.scss';
import {
  useCancelTechnicalConditions,
  useDeleteTechnicalConditions,
  useRestoreTechnicalConditions,
  useTechnicalConditions,
} from './queries';

type DialogState =
  | { kind: 'none' }
  | { kind: 'cancel'; tu: TechnicalConditionsDto }
  | { kind: 'delete'; tu: TechnicalConditionsDto };

const titleOf = tuTitle;
/** «№ 32»; «без номера» until numbered (2026-12-19). */
const numberOf = (tu: TechnicalConditionsDto) => (tu.tuNumber ? `№ ${tu.tuNumber}` : 'без номера');

/** One set of technical conditions: its rows, as on the «ТУ» tab; the comment under them. */
function TechnicalConditionsView({ tu }: { tu: TechnicalConditionsDto }) {
  return (
    <div className={viewStyles.view}>
      <TechnicalConditionsRows tu={tu} />
      {/* As the application's (2026-12-12). */}
      {tu.comment && <CommentBlock text={tu.comment} />}
    </div>
  );
}

function TechnicalConditionsRows({ tu }: { tu: TechnicalConditionsDto }) {
  return (
    <DataList labels="fixed">
      <DataRow label="Тип приєднання">{CONNECTION_TYPE_LABELS[tu.connectionType]}</DataRow>
      <DataRow label="Технічні умови">{titleOf(tu)}</DataRow>
      <DataRow label="Замовник за ТУ">{tu.customer}</DataRow>
      {/* The card shows the functional purpose as «Обʼєкт»; the name only in the form (2026-12-16). */}
      <DataRow label="Обʼєкт">{tu.functionalPurpose}</DataRow>
      <DataRow label="Адреса">
        <ShortText text={tu.address} />
      </DataRow>
      <DataRow label="Тиск">{tu.gasPressure && GAS_PRESSURE_LABELS[tu.gasPressure]}</DataRow>
      <DataRow label="Точка приєднання">
        {tu.connectionPoint && CONNECTION_POINT_LABELS[tu.connectionPoint]}
      </DataRow>
      <DataRow label="Розробник проєкту">
        {tu.projectDeveloper && <PartyTag party={tu.projectDeveloper} />}
      </DataRow>
      <DataRow label="Облаштування ВОГ">
        {tu.meterInstaller && <PartyTag party={tu.meterInstaller} />}
      </DataRow>
      <DataRow label="Потужність">{tu.gasFlow !== null && formatGasFlow(tu.gasFlow)}</DataRow>
      <DataRow label="Виконавець">
        <span title={tu.engineer.fullName}>{shortName(tu.engineer.fullName)}</span>
      </DataRow>
      {/* Prepared after its term (2026-12-19). */}
      {tu.overdueReason && <DataRow label="Причина прострочення">{tu.overdueReason}</DataRow>}
    </DataList>
  );
}

/**
 * The «ТУ» tab of the card: the valid set in full, cancelled ones folded below. ＋ adds a new
 * set only while there is no valid one (the server enforces it too).
 */
export function TechnicalConditionsTab({ app }: { app: ApplicationDto }) {
  const user = useCurrentUser();
  const list = useTechnicalConditions(app.id);
  const cancel = useCancelTechnicalConditions(app.id);
  const restore = useRestoreTechnicalConditions(app.id);
  const remove = useDeleteTechnicalConditions(app.id);
  const [dialog, setDialog] = useState<DialogState>({ kind: 'none' });
  const [shownId, setShownId] = useState<string | null>(null);
  const close = () => setDialog({ kind: 'none' });
  const manage = canManageDocuments(app, user);
  // For good, with the payment (agreed 2026-11-19): an admin only, valid or cancelled alike.
  const canDelete = canDeleteDocument(app, user);
  const deleteButton = (tu: TechnicalConditionsDto) => (
    <IconButton
      icon="trash"
      label="Видалити"
      tone="danger"
      onClick={() => setDialog({ kind: 'delete', tu })}
    />
  );

  const run = async (action: () => Promise<unknown>, done?: string) => {
    try {
      await action();
      if (done) notifySuccess(done);
    } catch (e) {
      notifyError(toApiError(e).message);
    }
  };
  const openScanOf = (tu: TechnicalConditionsDto, fileId?: string, name = tu.scan?.name ?? '') =>
    run(() => openPdf(() => technicalConditionsApi.scanFile(app.id, tu.id, fileId), name));

  if (list.isPending) return <Spinner label="Завантаження технічних умов…" />;
  if (list.isError) {
    return <LoadFailed error={list.error} onRetry={() => list.refetch()} />;
  }

  const tus = list.data;
  const valid = tus.find((tu) => !tu.cancellation);
  // The set paged to; the valid one (or the latest) until the user pages.
  const shown = tus.find((tu) => tu.id === shownId) ?? valid ?? tus.at(-1);
  const position = shown ? tus.indexOf(shown) : -1;
  // One valid set per application (the server enforces it): another is added once it is cancelled.
  // A page like the application's (2026-12-12), as the contract's.
  const addButton = manage && !valid && (
    <IconLink
      icon="plus"
      label="Додати ТУ"
      to={`/applications/${app.id}/technical-conditions/new`}
    />
  );

  return (
    <>
      {shown ? (
        // The conditions and their payment side by side, each in a titled frame (2026-11-19);
        // with more than one set, ‹ › page through them in the order made (2026-11-20).
        <PagedDocument
          title={`Технічні умови ${titleOf(shown)}`}
          badge={shown.cancellation && <Badge tone="danger">Скасовано</Badge>}
          pager={{
            position,
            count: tus.length,
            onMove: (index) => setShownId(tus[index]!.id),
            previous: 'Попередні ТУ',
            next: 'Наступні ТУ',
          }}
          add={addButton}
          split
        >
          <DocumentFrame
            title="Технічні умови"
            hideTitle
            label={`Технічні умови ${titleOf(shown)}`}
            cancelled={Boolean(shown.cancellation)}
            footer={
              <>
                {shown.scan && (
                  <ScanButton title={shown.scan.name} onClick={() => openScanOf(shown)} />
                )}
                {/* The conditions' Word document (2026-12-19) for a quick look, in a tab of its
                    own (2026-12-21); it is downloaded from the edit page. */}
                {shown.document && (
                  <IconLink
                    icon="eye"
                    label={`Перегляд ТУ: ${shown.document.name}`}
                    to={`/applications/${app.id}/technical-conditions/${shown.id}/document`}
                    target="_blank"
                    rel="noopener"
                  />
                )}
                <div className={styles.frameFooterEnd}>
                  <div className={styles.frameActions}>
                    {manage && !shown.cancellation && (
                      <>
                        <IconLink
                          icon="pencil"
                          label="Редагувати"
                          to={`/applications/${app.id}/technical-conditions/${shown.id}/edit`}
                        />
                        <IconButton
                          icon="ban"
                          label="Скасувати"
                          tone="danger"
                          onClick={() => setDialog({ kind: 'cancel', tu: shown })}
                        />
                      </>
                    )}
                    {shown.cancellation && canRestoreDocument(app, user) && (
                      <IconButton
                        icon="restore"
                        label="Відновити"
                        loading={restore.isPending}
                        onClick={() =>
                          run(
                            () => restore.mutateAsync({ id: shown.id, version: shown.version }),
                            `Технічні умови ${numberOf(shown)} відновлено`,
                          )
                        }
                      />
                    )}
                    {canDelete && deleteButton(shown)}
                  </div>
                </div>
              </>
            }
          >
            <TechnicalConditionsView tu={shown} />
            <DocumentNotes
              cancellation={shown.cancellation}
              previousScans={shown.previousScans}
              onOpenScan={(scan) => openScanOf(shown, scan.id, scan.name)}
            />
          </DocumentFrame>
          {/*
            A standard connection's cost covers its TU: no payment for them (2026-11-29); one
            entered before is still shown.
          */}
          {(shown.connectionType !== 'STANDARD' || shown.payment) && (
            <TuPaymentFrame app={app} tu={shown} />
          )}
        </PagedDocument>
      ) : (
        <>
          <p className={styles.muted}>Технічні умови ще не підготовлено.</p>
          <CardFooter actions={addButton} />
        </>
      )}

      {dialog.kind === 'delete' && (
        <ConfirmDialog
          open
          danger
          title={`Видалити технічні умови ${numberOf(dialog.tu)}?`}
          confirmLabel="Видалити"
          loading={remove.isPending}
          onCancel={close}
          onConfirm={async () => {
            const { tu } = dialog;
            try {
              await remove.mutateAsync({ id: tu.id, version: tu.version });
              close();
              notifySuccess(`Технічні умови ${numberOf(tu)} видалено`);
            } catch (e) {
              notifyError(toApiError(e).message);
            }
          }}
        >
          <p>
            Технічні умови
            {dialog.tu.payment && `, оплату за рахунком № ${dialog.tu.payment.invoiceNumber}`} і всі
            їхні скани буде видалено назавжди. Цю дію не можна скасувати.
          </p>
        </ConfirmDialog>
      )}
      {dialog.kind === 'cancel' && (
        <CancelDocumentDialog
          title={`Скасувати технічні умови ${numberOf(dialog.tu)}?`}
          onClose={close}
          onConfirm={(reason) =>
            cancel.mutateAsync({
              id: dialog.tu.id,
              input: { reason, version: dialog.tu.version },
            })
          }
        />
      )}
    </>
  );
}
