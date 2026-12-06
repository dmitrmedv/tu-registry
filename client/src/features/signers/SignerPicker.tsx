import type { SignerDto } from '@tu-registry/shared';
import { useState } from 'react';
import { SelectField } from '@/shared/ui';

type Props = {
  /** The department's signers of the document (inactive ones are not offered). */
  signers: SignerDto[];
  /** The one the form starts with: the default in a new document. */
  initialId?: string;
  onPick: (signer: SignerDto) => void;
};

/**
 * The register's signers of a document (2026-12-01): choosing one fills the signer's fields,
 * which may still be changed — the document keeps its own copy.
 */
export function SignerPicker({ signers, initialId, onPick }: Props) {
  const [id, setId] = useState(initialId ?? '');
  const active = signers.filter((row) => row.isActive);
  if (active.length === 0) return null;
  return (
    <SelectField
      label="Підписант з реєстру"
      hint="Заповнює поля нижче; їх можна змінити лише для цього документа"
      options={[
        { value: '', label: 'Не обрано' },
        ...active.map((row) => ({ value: row.id, label: row.name ?? row.person ?? '' })),
      ]}
      value={id}
      onChange={(event) => {
        setId(event.target.value);
        const signer = active.find((row) => row.id === event.target.value);
        if (signer) onPick(signer);
      }}
    />
  );
}
