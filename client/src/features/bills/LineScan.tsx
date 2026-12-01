import type { ApplicationDto, BillDto, BillScanKind, ScanDto } from '@tu-registry/shared';
import clsx from 'clsx';
import { type ChangeEvent, type ReactNode, useRef } from 'react';
import { fileProblem } from '@/features/applications';
import { toApiError } from '@/shared/api/apiError';
import { notifyError } from '@/shared/lib/notify';
import { openPdf } from '@/shared/lib/pdf';
import { IconButton } from '@/shared/ui';
import { billsApi, type BillScanTarget } from './api';
import { type FileChange, SCAN_KIND_LABELS } from './billForm';
import tabStyles from './BillTab.module.scss';

const kindOf = (target: BillScanTarget): BillScanKind => (target.paymentId ? 'receipt' : 'scan');

/** Opens a stored scan: a line's bill or a payment's receipt. */
function useOpenScan(app: ApplicationDto, bill: BillDto, target: BillScanTarget, scan: ScanDto) {
  return async () => {
    try {
      await openPdf(() => billsApi.scan(app.id, bill.id, target), scan.name);
    } catch (e) {
      notifyError(toApiError(e).message);
    }
  };
}

type CellProps = {
  app: ApplicationDto;
  bill: BillDto;
  target: BillScanTarget;
  /** The line's name: the button says whose scan it opens. */
  name: string;
  scan: ScanDto | null;
  children: ReactNode;
};

/**
 * A cell of the bill's table that opens its scan (2026-11-26): the bill's number and date open
 * the bill's scan, each payment's sum its receipt. With a scan — bold, without underline or
 * icon; without one — plain text: scans are added in the bill's dialog.
 */
export function ScanCell({ app, bill, target, name, scan, children }: CellProps) {
  if (!scan) return <>{children}</>;
  return <OpenCell {...{ app, bill, target, name, scan, children }} />;
}

function OpenCell({ app, bill, target, name, scan, children }: CellProps & { scan: ScanDto }) {
  const open = useOpenScan(app, bill, target, scan);
  const label = SCAN_KIND_LABELS[kindOf(target)];
  return (
    <button
      type="button"
      className={tabStyles.scanCell}
      aria-label={`Відкрити ${label}: ${name}`}
      title={`Відкрити ${label}: ${scan.name}`}
      onClick={open}
    >
      {children}
    </button>
  );
}

type PendingProps = {
  app: ApplicationDto;
  /** The saved bill, when its scan is stored: it can be opened. */
  bill?: BillDto;
  target: BillScanTarget;
  /** «скан рахунку: Врізання», «скан квитанції від 20.11.2026: Врізання». */
  what: string;
  stored: ScanDto | null;
  value: FileChange;
  onChange: (value: FileChange) => void;
  /** Why a scan cannot be chosen yet, if so: the button is off, the reason in its tooltip. */
  blocked?: string;
};

/**
 * One scan in the bill's dialog (2026-12-01): a file chosen or removed here is sent on
 * «Додати» / «Зберегти», after the bill's fields — a new bill's too.
 */
export function PendingScan({
  app,
  bill,
  target,
  what,
  stored,
  value,
  onChange,
  blocked,
}: PendingProps) {
  const input = useRef<HTMLInputElement>(null);
  const label = SCAN_KIND_LABELS[kindOf(target)];
  const shown = value instanceof File ? value.name : value === null ? null : stored?.name;
  const onChosen = (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    // The same file may be chosen again.
    event.target.value = '';
    if (!file) return;
    const problem = fileProblem(file, 'pdf');
    if (problem) return notifyError(problem);
    onChange(file);
  };
  const remove = () => onChange(value instanceof File && stored ? 'keep' : stored ? null : 'keep');

  return (
    <div className={tabStyles.lineScan}>
      <span className={tabStyles.lineScanName}>
        {label.charAt(0).toUpperCase() + label.slice(1)}:{' '}
        <span className={clsx(!shown && tabStyles.muted)}>{shown ?? 'немає'}</span>
        {value instanceof File && <span className={tabStyles.muted}> (буде додано)</span>}
        {value === null && <span className={tabStyles.muted}> (буде видалено)</span>}
      </span>
      <span className={tabStyles.scanActions}>
        {stored && value === 'keep' && bill && (
          <OpenButton app={app} bill={bill} target={target} scan={stored} what={what} />
        )}
        <input
          ref={input}
          type="file"
          accept="application/pdf,.pdf"
          aria-label={`PDF-файл (${what})`}
          className="visually-hidden"
          tabIndex={-1}
          onChange={onChosen}
          disabled={!!blocked}
        />
        <IconButton
          icon="upload"
          label={`${shown ? 'Замінити' : 'Додати'} ${what}`}
          title={blocked}
          disabled={!!blocked}
          onClick={() => input.current?.click()}
        />
        {shown && (
          <IconButton
            icon="trash"
            tone="danger"
            label={value instanceof File ? `Не додавати ${what}` : `Видалити ${what}`}
            onClick={remove}
          />
        )}
      </span>
    </div>
  );
}

function OpenButton({
  app,
  bill,
  target,
  scan,
  what,
}: {
  app: ApplicationDto;
  bill: BillDto;
  target: BillScanTarget;
  scan: ScanDto;
  what: string;
}) {
  const open = useOpenScan(app, bill, target, scan);
  return <IconButton icon="eye" label={`Відкрити ${what}`} onClick={open} />;
}
