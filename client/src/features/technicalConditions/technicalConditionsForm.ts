import {
  type ApplicationDto,
  fullAddress,
  kyivCalendarDate,
  type TechnicalConditionsDto,
  technicalConditionsFormSchema,
} from '@tu-registry/shared';
import type { FieldPath, UseFormSetError } from 'react-hook-form';
import type { z } from 'zod';
import { toApiError } from '@/shared/api/apiError';
import { notifyError } from '@/shared/lib/notify';

// The API takes the application's customer and address when they are missing; the form always
// sends them, filled in from the application.
export const formSchema = technicalConditionsFormSchema;
export type FormInput = z.input<typeof formSchema>;
export type FormData = z.output<typeof formSchema>;
type ServerErrorDetails = { fieldErrors?: Record<string, string[] | undefined> };

/** The form's starting values: the saved set, or the application's customer and address. */
export function formDefaults(app: ApplicationDto, tu?: TechnicalConditionsDto): Partial<FormInput> {
  return {
    tuNumber: tu?.tuNumber ?? '',
    preparedDate: tu?.preparedDate ?? kyivCalendarDate(),
    customer: tu?.customer ?? app.customer,
    address: tu?.address ?? fullAddress(app.settlement, app.objectAddress),
    engineer: tu?.engineer.id ?? '',
    // As people write it: "2,5".
    gasFlow: tu?.gasFlow ? String(tu.gasFlow).replace('.', ',') : '',
    connectionType: tu?.connectionType,
    // «Не вказано» ('') for a reconstruction saved without them.
    gasPressure: tu ? (tu.gasPressure ?? '') : undefined,
    connectionPoint: tu ? (tu.connectionPoint ?? '') : undefined,
    // Who does what: the application's for new conditions (2026-12-12).
    projectDeveloper: tu ? (tu.projectDeveloper ?? '') : (app.projectDeveloper ?? ''),
    meterInstaller: tu ? (tu.meterInstaller ?? '') : (app.meterInstaller ?? ''),
    comment: tu?.comment ?? '',
  };
}

/** Only what changed, with the version seen; null when nothing did. */
export function changedFields(tu: TechnicalConditionsDto, values: FormData) {
  const current: FormData = {
    tuNumber: tu.tuNumber,
    preparedDate: tu.preparedDate,
    customer: tu.customer,
    address: tu.address,
    engineer: tu.engineer.id,
    gasFlow: tu.gasFlow,
    connectionType: tu.connectionType,
    gasPressure: tu.gasPressure,
    connectionPoint: tu.connectionPoint,
    projectDeveloper: tu.projectDeveloper,
    meterInstaller: tu.meterInstaller,
    comment: tu.comment,
  };
  const changed = (Object.keys(current) as (keyof FormData)[]).filter(
    (field) => (values[field] ?? null) !== (current[field] ?? null),
  );
  if (changed.length === 0) return null;
  return {
    version: tu.version,
    ...Object.fromEntries(changed.map((field) => [field, values[field]])),
  };
}

/** The server's refusal next to its fields, or above the form. */
export function showServerError(error: unknown, setError: UseFormSetError<FormInput>) {
  const apiError = toApiError(error);
  const fieldErrors = (apiError.details as ServerErrorDetails | undefined)?.fieldErrors ?? {};
  const fields = Object.entries(fieldErrors);
  for (const [field, messages] of fields) {
    if (messages?.[0]) setError(field as FieldPath<FormInput>, { message: messages[0] });
  }
  if (fields.length === 0) notifyError(apiError.message);
}
