import { kyivCalendarDate } from '@tu-registry/shared';
import { type ReactNode, useState } from 'react';
import { toApiError } from '@/shared/api/apiError';
import { notifyError } from '@/shared/lib/notify';
import { Button, Dialog, TextField } from '@/shared/ui';
import styles from './documents.module.scss';

type ServerErrorDetails = { fieldErrors?: Record<string, string[] | undefined> };

type Props = {
  title: string;
  label: string;
  hint?: string;
  /** The date entered before: shown to correct; emptied — the mark is taken away. */
  initial: string | null;
  /** Not before (e.g. the document's own date); never after today. */
  min?: string;
  /** The server's field the date goes to: its refusal shows under the field. */
  field: string;
  /** The date, and whether it differs from the one entered before. */
  onSave: (date: string | null, dateChanged: boolean) => Promise<unknown>;
  onClose: () => void;
  /** What comes with the event, under the date: the signed document's scan and the like. */
  children?: ReactNode;
  /** Whether `children` hold a change: then «Зберегти» saves even with the date as it was. */
  changed?: boolean;
};

/** One date of a later event (decision 90): «Документи надійшли» and the like. */
export function DateEventDialog({
  title,
  label,
  hint,
  initial,
  min,
  field,
  onSave,
  onClose,
  children,
  changed = false,
}: Props) {
  const [date, setDate] = useState(initial ?? '');
  const [error, setError] = useState<string>();
  const [busy, setBusy] = useState(false);
  const formId = `event-${field}`;

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    const value = date || null;
    if (value === initial && !changed) return onClose();
    setBusy(true);
    try {
      await onSave(value, value !== initial);
    } catch (e) {
      const apiError = toApiError(e);
      const message = (apiError.details as ServerErrorDetails | undefined)?.fieldErrors?.[
        field
      ]?.[0];
      if (message) setError(message);
      else notifyError(apiError.message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog
      busy={busy}
      open
      title={title}
      onClose={onClose}
      footer={
        <Button type="submit" form={formId} variant="primary" loading={busy}>
          Зберегти
        </Button>
      }
    >
      <form id={formId} onSubmit={submit} noValidate className={styles.eventForm}>
        <TextField
          label={label}
          type="date"
          min={min}
          max={kyivCalendarDate()}
          hint={hint ?? (initial ? 'Порожня дата — позначку буде знято' : undefined)}
          error={error}
          value={date}
          onChange={(event) => {
            setDate(event.target.value);
            setError(undefined);
          }}
        />
        {children}
      </form>
    </Dialog>
  );
}
