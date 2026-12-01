import {
  type AgreementSigner,
  createSubcontractSchema,
  SIGNER_FIELDS,
  type SubcontractDraftDto,
  type SubcontractDto,
} from '@tu-registry/shared';
import type { FieldPath, UseFormSetError } from 'react-hook-form';
import type { z } from 'zod';
import { signerInput } from '@/features/departments';
import { toApiError } from '@/shared/api/apiError';
import { formatAmountInput } from '@/shared/lib/format';
import { notifyError } from '@/shared/lib/notify';

export const formSchema = createSubcontractSchema;
export type FormInput = z.input<typeof formSchema>;
export type FormData = z.output<typeof formSchema>;
type ServerErrorDetails = { fieldErrors?: Record<string, string[] | undefined> };

/**
 * The saved subcontract, or a new one with the next number, today and the department's signer
 * for subcontracts.
 */
export function formDefaults(
  subcontract?: SubcontractDto,
  draft?: SubcontractDraftDto,
  departmentSigner?: AgreementSigner,
): FormInput {
  return {
    contractNumber: subcontract?.contractNumber ?? draft?.contractNumber ?? '',
    contractDate: subcontract?.contractDate ?? draft?.contractDate ?? '',
    amount: subcontract ? formatAmountInput(subcontract.amount) : '',
    workDays: subcontract ? String(subcontract.workDays) : '',
    subcontractorId: subcontract?.subcontractorId ?? '',
    signer: signerInput(subcontract?.signer ?? departmentSigner),
  };
}

/** Whether the saved subcontract differs from the form's values. */
export const isChanged = (subcontract: SubcontractDto, values: FormData) =>
  values.contractNumber !== subcontract.contractNumber ||
  values.contractDate !== subcontract.contractDate ||
  values.amount !== subcontract.amount ||
  values.workDays !== subcontract.workDays ||
  values.subcontractorId !== subcontract.subcontractorId ||
  SIGNER_FIELDS.some((field) => values.signer[field] !== subcontract.signer[field]);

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
