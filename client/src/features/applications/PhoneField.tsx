import type { ChangeEvent, FocusEvent } from 'react';
import { maskPhone, PHONE_PREFIX } from '@/shared/lib/phoneMask';
import { TextField, type TextFieldProps } from '@/shared/ui';

/**
 * A phone of the application form (2026-12-10): «+380 » shows once the empty field is focused,
 * the digits are grouped as typed («+380 67 123 45 67»), and a field left with the code alone is
 * emptied again. Works with react-hook-form's `register`: the masked value goes through its
 * onChange.
 */
export function PhoneField({ onChange, onFocus, onBlur, ...props }: TextFieldProps) {
  // The field's value set here goes to the form as if typed.
  const emit = (event: FocusEvent<HTMLInputElement>) =>
    onChange?.(event as unknown as ChangeEvent<HTMLInputElement>);

  return (
    <TextField
      type="tel"
      inputMode="tel"
      placeholder="+380 67 123 45 67"
      {...props}
      onChange={(event) => {
        event.target.value = maskPhone(event.target.value);
        onChange?.(event);
      }}
      onFocus={(event) => {
        if (!event.target.value) {
          event.target.value = PHONE_PREFIX;
          emit(event);
        }
        onFocus?.(event);
      }}
      onBlur={(event) => {
        if (maskPhone(event.target.value) === '+380') {
          event.target.value = '';
          emit(event);
        }
        onBlur?.(event);
      }}
    />
  );
}
