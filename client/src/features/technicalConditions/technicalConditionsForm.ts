import {
  type ApplicationDto,
  fullAddress,
  kyivCalendarDate,
  OBJECT_CATEGORY_LABELS,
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

/** «Житловий будинок»; the user's own words for «Інше». */
const categoryOf = (app: ApplicationDto) =>
  app.objectCategory === 'OTHER'
    ? (app.objectCategoryOther ?? '')
    : OBJECT_CATEGORY_LABELS[app.objectCategory];

/** The form's starting values: the saved set, or the application's customer and address. */
export function formDefaults(app: ApplicationDto, tu?: TechnicalConditionsDto): Partial<FormInput> {
  return {
    tuNumber: tu?.tuNumber ?? '',
    // Today by default (2026-12-19); sent only with a number, see `withoutUnnumberedDate`.
    preparedDate: tu?.preparedDate ?? kyivCalendarDate(),
    customer: tu?.customer ?? app.customer,
    address: tu?.address ?? fullAddress(app.settlement, app.objectAddress),
    // The application's category goes to the functional purpose of new conditions (2026-12-16).
    objectName: tu?.objectName ?? '',
    functionalPurpose: tu ? (tu.functionalPurpose ?? '') : categoryOf(app),
    capacityLocation: tu?.capacityLocation ?? '',
    objectConnectionPoint: tu?.objectConnectionPoint ?? '',
    meteringPoint: tu?.meteringPoint ?? '',
    // As people write it: "2,5".
    gasFlow: tu?.gasFlow ? String(tu.gasFlow).replace('.', ',') : '',
    connectionType: tu?.connectionType,
    // «Не вказано» ('') for a reconstruction saved without them.
    gasPressure: tu ? (tu.gasPressure ?? '') : undefined,
    connectionPoint: tu ? (tu.connectionPoint ?? '') : undefined,
    // Who does what: the application's for new conditions (2026-12-12).
    projectDeveloper: tu ? (tu.projectDeveloper ?? '') : (app.projectDeveloper ?? ''),
    meterInstaller: tu ? (tu.meterInstaller ?? '') : (app.meterInstaller ?? ''),
    // Asked when the date is past the term (2026-12-19).
    overdueReason: '',
  };
}

/** The default date alone is no registration: without a number none is sent (2026-12-19). */
export const withoutUnnumberedDate = (values: FormData): FormData =>
  values.tuNumber ? values : { ...values, preparedDate: null };

/** Only what changed, with the version seen; null when nothing did. */
export function changedFields(tu: TechnicalConditionsDto, values: FormData) {
  const current: Omit<FormData, 'overdueReason'> = {
    tuNumber: tu.tuNumber,
    preparedDate: tu.preparedDate,
    customer: tu.customer,
    address: tu.address,
    // Null in sets made before 2026-12-16: any value typed is a change.
    objectName: tu.objectName as string,
    functionalPurpose: tu.functionalPurpose as string,
    // Null in sets made before 2026-12-19.
    capacityLocation: tu.capacityLocation as string,
    objectConnectionPoint: tu.objectConnectionPoint as string,
    meteringPoint: tu.meteringPoint as string,
    gasFlow: tu.gasFlow,
    connectionType: tu.connectionType,
    gasPressure: tu.gasPressure,
    connectionPoint: tu.connectionPoint,
    projectDeveloper: tu.projectDeveloper,
    meterInstaller: tu.meterInstaller,
  };
  const changed = (Object.keys(current) as (keyof typeof current)[]).filter(
    (field) => (values[field] ?? null) !== (current[field] ?? null),
  );
  if (changed.length === 0) return null;
  return {
    version: tu.version,
    ...Object.fromEntries(changed.map((field) => [field, values[field]])),
    // The reason goes with a new date, judged again (2026-12-19).
    ...(changed.includes('preparedDate') && values.overdueReason
      ? { overdueReason: values.overdueReason }
      : {}),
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
