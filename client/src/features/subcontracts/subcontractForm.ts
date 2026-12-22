import {
  createSubcontractSchema,
  type SubcontractDraftDto,
  type SubcontractDto,
} from '@tu-registry/shared';
import type { FieldPath, UseFormSetError } from 'react-hook-form';
import { z } from 'zod';
import { toApiError } from '@/shared/api/apiError';
import { formatAmountInput } from '@/shared/lib/format';
import { notifyError } from '@/shared/lib/notify';
import type { AgreementChoice } from './agreementChoices';

/** «Не обрано» ('') sends no signer: the default one, or the one the subcontract has. */
export const formSchema = createSubcontractSchema.extend({
  signerId: z
    .string()
    .optional()
    .transform((id) => id || undefined),
});
export type FormInput = z.input<typeof formSchema>;
export type FormData = z.output<typeof formSchema>;
type ServerErrorDetails = { fieldErrors?: Record<string, string[] | undefined> };

/**
 * The saved subcontract, or a new one with the next number, today and the department's default
 * signer for subcontracts; made to the first free agreement, its estimate's subcontract sum
 * (2026-12-13).
 */
export function formDefaults(
  subcontract?: SubcontractDto,
  draft?: SubcontractDraftDto,
  defaultSignerId?: string,
  agreement?: AgreementChoice,
): FormInput {
  const sum = agreement?.subcontractAmount ?? null;
  return {
    invoiceId: subcontract ? (subcontract.invoiceId ?? '') : (agreement?.invoiceId ?? ''),
    contractNumber: subcontract?.contractNumber ?? draft?.contractNumber ?? '',
    contractDate: subcontract?.contractDate ?? draft?.contractDate ?? '',
    amount: subcontract
      ? formatAmountInput(subcontract.amount)
      : sum === null
        ? ''
        : formatAmountInput(sum),
    workDays: subcontract ? String(subcontract.workDays) : '',
    subcontractorId: subcontract?.subcontractorId ?? '',
    signerId: (subcontract ? subcontract.signerId : defaultSignerId) ?? '',
  };
}

/** Whether the saved subcontract differs from the form's values. */
export const isChanged = (subcontract: SubcontractDto, values: FormData) =>
  values.invoiceId !== subcontract.invoiceId ||
  values.contractNumber !== subcontract.contractNumber ||
  values.contractDate !== subcontract.contractDate ||
  values.amount !== subcontract.amount ||
  values.workDays !== subcontract.workDays ||
  values.subcontractorId !== subcontract.subcontractorId ||
  (values.signerId !== undefined && values.signerId !== subcontract.signerId);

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
