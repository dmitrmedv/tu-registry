import type { ApplicationDto, BillDto, BillLineDto, BillScanKind } from '@tu-registry/shared';
import clsx from 'clsx';
import { type ChangeEvent, type ReactNode, useRef, useState } from 'react';
import { fileProblem } from '@/features/applications';
import { toApiError } from '@/shared/api/apiError';
import { notifyError, notifySuccess } from '@/shared/lib/notify';
import { openPdf } from '@/shared/lib/pdf';
import { ConfirmDialog, IconButton } from '@/shared/ui';
import { billsApi } from './api';
import { SCAN_KIND_LABELS } from './billForm';
import tabStyles from './BillTab.module.scss';
import { useRemoveBillScan, useUploadBillScan } from './queries';

type Props = {
  app: ApplicationDto;
  bill: BillDto;
  line: BillLineDto;
  kind: BillScanKind;
};

/** Opening and sending one of a line's scans (PDF, sent as soon as it is chosen). */
function useLineScan({ app, bill, line, kind }: Props) {
  const upload = useUploadBillScan(app.id);
  const input = useRef<HTMLInputElement>(null);
  const scan = line[kind];
  const what = `${SCAN_KIND_LABELS[kind]}: ${line.name}`;

  const open = async () => {
    try {
      await openPdf(
        () => billsApi.scan(app.id, bill.id, line.key, kind),
        scan?.name ?? `${SCAN_KIND_LABELS[kind]}.pdf`,
      );
    } catch (e) {
      notifyError(toApiError(e).message);
    }
  };

  const onChosen = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    // The same file may be chosen again after a failure.
    event.target.value = '';
    if (!file) return;
    const problem = fileProblem(file, 'pdf');
    if (problem) return notifyError(problem);
    try {
      await upload.mutateAsync({ id: bill.id, key: line.key, kind, file });
      notifySuccess(scan ? 'Скан замінено' : 'Скан додано');
    } catch (e) {
      notifyError(toApiError(e).message);
    }
  };

  const fileInput = (
    <input
      ref={input}
      type="file"
      accept="application/pdf,.pdf"
      aria-label={`PDF-файл (${what})`}
      className="visually-hidden"
      tabIndex={-1}
      onChange={onChosen}
    />
  );
  return { scan, what, open, choose: () => input.current?.click(), fileInput, upload };
}

/**
 * A cell of the bill's table that opens its scan (2026-11-26): the bill's number and date open
 * the bill's scan, the sum paid the receipt's. With a scan — bold, without underline or icon;
 * without one — plain text: scans are added in the edit dialog.
 */
export function ScanCell({ children, ...props }: Props & { children: ReactNode }) {
  const { scan, what, open } = useLineScan(props);
  if (!scan) return <>{children}</>;
  return (
    <button
      type="button"
      className={tabStyles.scanCell}
      aria-label={`Відкрити ${what}`}
      title={`Відкрити ${SCAN_KIND_LABELS[props.kind]}: ${scan.name}`}
      onClick={open}
    >
      {children}
    </button>
  );
}

/**
 * One of a line's scans in the edit dialog: open it, add or replace it (sent as soon as it is
 * chosen), remove it after a confirmation.
 */
export function LineScan(props: Props) {
  const { scan, what, open, choose, fileInput, upload } = useLineScan(props);
  const remove = useRemoveBillScan(props.app.id);
  const [confirming, setConfirming] = useState(false);
  const label = SCAN_KIND_LABELS[props.kind];

  return (
    <div className={tabStyles.lineScan}>
      <span className={tabStyles.lineScanName}>
        {label.charAt(0).toUpperCase() + label.slice(1)}:{' '}
        <span className={clsx(!scan && tabStyles.muted)}>{scan ? scan.name : 'немає'}</span>
      </span>
      <span className={tabStyles.scanActions}>
        {scan && <IconButton icon="eye" label={`Відкрити ${what}`} onClick={open} />}
        {fileInput}
        <IconButton
          icon="upload"
          label={`${scan ? 'Замінити' : 'Додати'} ${what}`}
          loading={upload.isPending}
          onClick={choose}
        />
        {scan && (
          <IconButton
            icon="trash"
            tone="danger"
            label={`Видалити ${what}`}
            onClick={() => setConfirming(true)}
          />
        )}
      </span>
      {confirming && (
        <ConfirmDialog
          open
          danger
          title={`Видалити ${label} «${props.line.name}»?`}
          confirmLabel="Видалити"
          loading={remove.isPending}
          onCancel={() => setConfirming(false)}
          onConfirm={async () => {
            try {
              await remove.mutateAsync({
                id: props.bill.id,
                key: props.line.key,
                kind: props.kind,
              });
              setConfirming(false);
              notifySuccess('Скан видалено');
            } catch (e) {
              notifyError(toApiError(e).message);
            }
          }}
        >
          <p>Файл буде видалено назавжди.</p>
        </ConfirmDialog>
      )}
    </div>
  );
}
