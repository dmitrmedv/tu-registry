import type { ScanDto } from '@tu-registry/shared';
import { toApiError } from '@/shared/api/apiError';
import { notifyError } from '@/shared/lib/notify';
import { type DropzoneFileType, ScanDropzone } from './ScanDropzone';
import styles from './ScanDropzone.module.scss';
import type { ScanChangeState } from './useScanChange';

type Props = {
  title: string;
  /** The stored scan. */
  scan: ScanDto | null;
  /** The change chosen here; the form's «Зберегти» applies it. */
  scanChange: ScanChangeState;
  onView: () => Promise<void>;
  disabled?: boolean;
  /** PDF by default; a contract's Word document is DOCX. */
  fileType?: DropzoneFileType;
  className?: string;
  /** See `ScanDropzone`. */
  wordy?: boolean;
  /** See `ScanDropzone`. */
  noReplace?: boolean;
  trashIcon?: boolean;
};

/**
 * The stored scan on an edit page or in a dialog, in the common zone (`ScanDropzone`): replacing
 * or removing it is only chosen here; nothing changes until «Зберегти» (agreed 2026-11-17).
 */
export function ScanPanel({
  title,
  scan,
  scanChange,
  onView,
  disabled = false,
  fileType,
  className,
  wordy,
  noReplace,
  trashIcon,
}: Props) {
  const { change, choose, keep, progress } = scanChange;
  const busy = disabled || progress !== null;

  const view = async () => {
    try {
      await onView();
    } catch (failure) {
      notifyError(toApiError(failure).message);
    }
  };

  return (
    <div className={className}>
      <ScanDropzone
        title={title}
        file={change.kind === 'replace' ? change.file : null}
        onChange={(file) => (file ? choose({ kind: 'replace', file }) : keep())}
        current={
          scan && change.kind === 'keep'
            ? { onView: view, onRemove: () => choose({ kind: 'remove' }) }
            : undefined
        }
        removal={scan && change.kind === 'remove' ? { onUndo: keep } : undefined}
        disabled={busy}
        fileType={fileType}
        wordy={wordy}
        noReplace={noReplace}
        trashIcon={trashIcon}
      >
        {progress !== null && (
          <p role="status" className={styles.limits}>
            Завантаження скану… {progress}%
          </p>
        )}
      </ScanDropzone>
    </div>
  );
}
