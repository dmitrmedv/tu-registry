import type { ApplicationDto, BillDto, BillLineDto } from '@tu-registry/shared';
import { type ChangeEvent, useRef, useState } from 'react';
import { fileProblem } from '@/features/applications';
import { toApiError } from '@/shared/api/apiError';
import { notifyError, notifySuccess } from '@/shared/lib/notify';
import { openPdf } from '@/shared/lib/pdf';
import { ConfirmDialog, IconButton } from '@/shared/ui';
import { billsApi } from './api';
import tabStyles from './BillTab.module.scss';
import { useRemoveBillScan, useUploadBillScan } from './queries';

type Props = {
  app: ApplicationDto;
  bill: BillDto;
  line: BillLineDto;
  /** Not for a cancelled bill, nor without the right to change documents. */
  editable: boolean;
};

/**
 * A line's bill scan (PDF, agreed 2026-11-23), right on the tab: open it, add or replace it (the
 * file is sent as soon as it is chosen), remove it after a confirmation.
 */
export function LineScan({ app, bill, line, editable }: Props) {
  const upload = useUploadBillScan(app.id);
  const remove = useRemoveBillScan(app.id);
  const input = useRef<HTMLInputElement>(null);
  const [confirming, setConfirming] = useState(false);
  const { scan, name, key } = line;

  const open = async () => {
    try {
      await openPdf(() => billsApi.scan(app.id, bill.id, key), scan?.name ?? 'рахунок.pdf');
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
      await upload.mutateAsync({ id: bill.id, key, file });
      notifySuccess(scan ? 'Скан замінено' : 'Скан додано');
    } catch (e) {
      notifyError(toApiError(e).message);
    }
  };

  if (!scan && !editable) return null;
  return (
    <span className={tabStyles.scanActions}>
      {scan && (
        <IconButton icon="eye" label={`Відкрити скан: ${name}`} title={scan.name} onClick={open} />
      )}
      {editable && (
        <>
          <input
            ref={input}
            type="file"
            accept="application/pdf,.pdf"
            aria-label={`PDF-файл скану: ${name}`}
            className="visually-hidden"
            tabIndex={-1}
            onChange={onChosen}
          />
          <IconButton
            icon="upload"
            label={`${scan ? 'Замінити' : 'Додати'} скан: ${name}`}
            loading={upload.isPending}
            onClick={() => input.current?.click()}
          />
          {scan && (
            <IconButton
              icon="trash"
              tone="danger"
              label={`Видалити скан: ${name}`}
              onClick={() => setConfirming(true)}
            />
          )}
        </>
      )}
      {confirming && (
        <ConfirmDialog
          open
          danger
          title={`Видалити скан рахунку «${name}»?`}
          confirmLabel="Видалити"
          loading={remove.isPending}
          onCancel={() => setConfirming(false)}
          onConfirm={async () => {
            try {
              await remove.mutateAsync({ id: bill.id, key });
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
    </span>
  );
}
