import clsx from 'clsx';
import type { ChangeEvent, InputHTMLAttributes, MouseEvent, Ref } from 'react';
import { useRef } from 'react';
import styles from './fields.module.scss';
import { useFieldIds } from './useFieldIds';

type Option = { value: string; label: string };

type Props = Omit<InputHTMLAttributes<HTMLInputElement>, 'type' | 'value'> & {
  legend: string;
  options: readonly Option[];
  error?: string;
  hint?: string;
  /** The chosen option, when the field is controlled (outside React Hook Form). */
  value?: string;
  ref?: Ref<HTMLInputElement>;
};

/**
 * One choice out of a few, shown as buttons with the option's name. Real radio inputs underneath:
 * arrow keys move the choice and screen readers announce "radio, 2 of 6". Spread
 * react-hook-form's register(...) into it like into any input.
 *
 * A second click on the chosen option clears the choice (2026-12-12): `onChange` gets an empty
 * value, react-hook-form reads none checked (null).
 */
export function ChoiceField({
  legend,
  options,
  error,
  hint,
  value,
  id,
  className,
  ref,
  ...rest
}: Props) {
  const ids = useFieldIds(id, Boolean(hint), Boolean(error));
  // Whether the option pressed was already chosen: by the click it is checked either way.
  const wasChecked = useRef(false);
  const { onChange, name } = rest;
  const remember = (event: { currentTarget: HTMLInputElement }) => {
    wasChecked.current = event.currentTarget.checked;
  };
  const clearIfChosen = (event: MouseEvent<HTMLInputElement>) => {
    if (!wasChecked.current) return;
    wasChecked.current = false;
    event.currentTarget.checked = false;
    const target = { name, value: '', checked: false, type: 'radio' };
    onChange?.({
      target,
      currentTarget: target,
      type: 'change',
    } as unknown as ChangeEvent<HTMLInputElement>);
  };
  return (
    <fieldset
      className={clsx(styles.field, styles.choice, className)}
      aria-describedby={ids.describedBy}
    >
      <legend className={styles.label}>{legend}</legend>
      <div className={styles.choiceOptions}>
        {options.map((option) => (
          <label key={option.value} className={styles.choiceOption}>
            <input
              ref={ref}
              type="radio"
              value={option.value}
              checked={value === undefined ? undefined : option.value === value}
              aria-invalid={error ? true : undefined}
              {...rest}
              onPointerDown={remember}
              onKeyDown={(event) => {
                if (event.key === ' ') remember(event);
              }}
              onClick={clearIfChosen}
            />
            <span>{option.label}</span>
          </label>
        ))}
      </div>
      {hint && (
        <p id={ids.hintId} className={styles.hint}>
          {hint}
        </p>
      )}
      {error && (
        <p id={ids.errorId} className={styles.error}>
          {error}
        </p>
      )}
    </fieldset>
  );
}
