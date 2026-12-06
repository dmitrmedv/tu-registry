import {
  createSignerSchema,
  type CreateSignerData,
  type Department,
  SIGNER_DOCUMENT_LABELS,
  SIGNER_DOCUMENTS,
  SIGNER_FIELDS,
  type SignerDocument,
  type SignerDto,
} from '@tu-registry/shared';
import { type FieldPath, type FieldErrors, type Resolver, useForm } from 'react-hook-form';
import { useCurrentUser } from '@/features/auth';
import { SignerFields, signerInput, useDepartments } from '@/features/departments';
import { toApiError } from '@/shared/api/apiError';
import { notifyError } from '@/shared/lib/notify';
import { Button, CheckboxField, Dialog, SelectField, Spinner } from '@/shared/ui';
import { useCreateSigner, useUpdateSigner } from './queries';
import styles from './signers.module.scss';

/** The form keeps the signer's fields together, as `SignerFields` names them. */
type FormValues = {
  department: string;
  signer: ReturnType<typeof signerInput>;
  documents: SignerDocument[];
  defaultFor: SignerDocument[];
};
type ServerErrorDetails = { fieldErrors?: Record<string, string[] | undefined> };

const FORM_ID = 'signer-form';
const isSignerField = (field: string) => (SIGNER_FIELDS as readonly string[]).includes(field);
/** The API's field name as the form names it. */
const formPath = (field: string) =>
  (isSignerField(field) ? `signer.${field}` : field) as FieldPath<FormValues>;
const flatten = (values: FormValues) => ({
  department: values.department,
  ...values.signer,
  // A lone checkbox of a group is reported as `false` when unticked.
  documents: Array.isArray(values.documents) ? values.documents : [],
  defaultFor: Array.isArray(values.defaultFor) ? values.defaultFor : [],
});

/** The shared schema checks the fields; its errors are put where the form shows them. */
const resolver: Resolver<FormValues, unknown, CreateSignerData> = async (values) => {
  const parsed = createSignerSchema.safeParse(flatten(values));
  if (parsed.success) return { values: parsed.data, errors: {} };
  const errors: Record<string, unknown> = {};
  for (const issue of parsed.error.issues) {
    const [field] = issue.path;
    if (typeof field !== 'string') continue;
    const target = isSignerField(field)
      ? ((errors.signer ??= {}) as Record<string, unknown>)
      : errors;
    target[field] ??= { type: issue.code, message: issue.message };
  }
  return { values: {}, errors: errors as FieldErrors<FormValues> };
};

type Props = {
  /** The one to change; a new one when absent. */
  signer?: SignerDto;
  /** A new admin's signer: the department in view, if any. */
  department?: Department;
  onClose: () => void;
  onSaved: (saved: SignerDto) => void;
};

/**
 * A general contractor's signer (2026-12-01): who signs, on what basis, which documents, and
 * which of them they are the department's default for. An admin picks the department; a
 * responsible user's is their own.
 */
export function SignerDialog({ signer, department, onClose, onSaved }: Props) {
  const user = useCurrentUser();
  const isAdmin = user.role === 'ADMIN';
  const departments = useDepartments();
  const create = useCreateSigner();
  const update = useUpdateSigner();
  const {
    register,
    handleSubmit,
    setError,
    formState: { errors, isSubmitting },
  } = useForm<FormValues, unknown, CreateSignerData>({
    resolver,
    defaultValues: {
      department: signer?.department ?? (isAdmin ? (department ?? '') : user.department),
      signer: signerInput(signer),
      documents: signer?.documents ?? [...SIGNER_DOCUMENTS],
      defaultFor: signer?.defaultFor ?? [],
    },
  });

  const onSubmit = handleSubmit(async (values) => {
    try {
      const saved = signer
        ? await update.mutateAsync({
            id: signer.id,
            // A user's department is theirs: not sent, so not refused.
            input: isAdmin ? values : { ...values, department: undefined },
          })
        : await create.mutateAsync(values);
      onSaved(saved);
    } catch (error) {
      const apiError = toApiError(error);
      const fieldErrors = (apiError.details as ServerErrorDetails | undefined)?.fieldErrors ?? {};
      const fields = Object.entries(fieldErrors);
      for (const [field, messages] of fields) {
        if (messages?.[0]) setError(formPath(field), { message: messages[0] });
      }
      if (fields.length === 0) notifyError(apiError.message);
    }
  });

  return (
    <Dialog
      busy={isSubmitting}
      open
      size="lg"
      title={signer ? `Редагування: ${signer.name}` : 'Новий підписант'}
      onClose={onClose}
      footer={
        <Button type="submit" form={FORM_ID} variant="primary" loading={isSubmitting}>
          {signer ? 'Зберегти' : 'Додати'}
        </Button>
      }
    >
      <form id={FORM_ID} onSubmit={onSubmit} noValidate className={styles.form}>
        {!isAdmin ? (
          <p>Управління: {departments.nameOf(user.department)}</p>
        ) : departments.isPending ? (
          // An uncontrolled select would otherwise settle on whichever option comes first.
          <Spinner label="Завантаження управлінь…" />
        ) : (
          <SelectField
            label="Управління"
            options={[
              { value: '', label: 'Оберіть управління' },
              ...departments.optionsWith(signer?.department),
            ]}
            error={errors.department?.message}
            {...register('department')}
          />
        )}
        <SignerFields register={register} errors={errors.signer} />
        <fieldset className={styles.group}>
          <legend>Підписує</legend>
          {SIGNER_DOCUMENTS.map((kind) => (
            <CheckboxField
              key={kind}
              label={SIGNER_DOCUMENT_LABELS[kind]}
              value={kind}
              {...register('documents')}
            />
          ))}
          {errors.documents?.message && <p className={styles.error}>{errors.documents.message}</p>}
        </fieldset>
        <fieldset className={styles.group}>
          <legend>За замовчуванням для</legend>
          {SIGNER_DOCUMENTS.map((kind) => (
            <CheckboxField
              key={kind}
              label={SIGNER_DOCUMENT_LABELS[kind]}
              value={kind}
              {...register('defaultFor')}
            />
          ))}
          <p className={styles.sub}>
            Підставляється в кожен новий документ управління; попередній підписант за замовчуванням
            для цих документів перестає ним бути. Уже внесені документи зберігають підписанта, з
            яким їх уклали.
          </p>
          {errors.defaultFor?.message && (
            <p className={styles.error}>{errors.defaultFor.message}</p>
          )}
        </fieldset>
      </form>
    </Dialog>
  );
}
