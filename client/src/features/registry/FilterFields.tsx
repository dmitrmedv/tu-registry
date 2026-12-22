import { type FormEvent, useId, useState } from 'react';
import { Button, TextField } from '@/shared/ui';
import styles from './registry.module.scss';

export type Option = { value: string; label: string };

/**
 * One of a list: a choice applies at once. A click also closes the panel; the arrow keys go
 * through the list, applying each, until Escape or Tab.
 */
export function ChoiceList({
  legend,
  options: list,
  value,
  onChoose,
  onClose,
}: {
  legend: string;
  options: Option[];
  value: string;
  onChoose: (value: string) => void;
  onClose: () => void;
}) {
  const name = useId();
  return (
    <fieldset className={styles.filterChoices}>
      <legend className="visually-hidden">{legend}</legend>
      {list.map((option) => (
        <label key={option.value} className={styles.filterChoice}>
          <input
            type="radio"
            name={name}
            value={option.value}
            checked={value === option.value}
            onChange={() => onChoose(option.value)}
            // A pointer's click (the arrow keys' has no detail), on the chosen one too.
            onClick={(event) => event.detail > 0 && onClose()}
          />
          {option.label}
        </label>
      ))}
    </fieldset>
  );
}

const FLOW = /^\d+([.,]\d+)?$/;
const flowNumber = (bound: string) => Number(bound.replace(',', '.'));

/** «від — до»: dates or m³/h, applied by «Застосувати» (or Enter). */
export function RangeForm({
  kind,
  from,
  to,
  onApply,
}: {
  kind: 'date' | 'flow';
  from: string;
  to: string;
  onApply: (from: string, to: string) => void;
}) {
  const [start, setStart] = useState(from);
  const [end, setEnd] = useState(to);
  const [error, setError] = useState<string>();
  const submit = (event: FormEvent) => {
    event.preventDefault();
    const a = start.trim();
    const b = end.trim();
    if (kind === 'flow' && [a, b].some((bound) => bound && !FLOW.test(bound))) {
      setError('Вкажіть число, наприклад 2,5');
      return;
    }
    const value = kind === 'flow' ? flowNumber : String;
    if (a && b && value(a) > value(b)) {
      setError(kind === 'flow' ? '«До» менше за «від»' : 'Кінець періоду раніше за початок');
      return;
    }
    onApply(a, b);
  };
  const field = kind === 'date' ? { type: 'date' } : { inputMode: 'decimal' as const };
  return (
    <form className={styles.filterRange} onSubmit={submit} noValidate>
      <div className={styles.filterRangeFields}>
        <TextField
          label={kind === 'date' ? 'З' : 'Від'}
          {...field}
          value={start}
          max={kind === 'date' ? end || undefined : undefined}
          onChange={(e) => setStart(e.target.value)}
        />
        <TextField
          label={kind === 'date' ? 'По' : 'До'}
          {...field}
          value={end}
          min={kind === 'date' ? start || undefined : undefined}
          error={error}
          onChange={(e) => setEnd(e.target.value)}
        />
      </div>
      <div className={styles.filterActions}>
        <Button type="submit" size="sm" variant="primary">
          Застосувати
        </Button>
        <Button size="sm" disabled={!from && !to} onClick={() => onApply('', '')}>
          Скинути
        </Button>
      </div>
    </form>
  );
}
