import { SIGNER_DOCUMENT_LABELS, type SignerDocument, type SignerDto } from '@tu-registry/shared';
import { Badge, IconButton, Table } from '@/shared/ui';
import styles from './signers.module.scss';

type Props = {
  signers: SignerDto[];
  /** An admin sees every department: the column names it. */
  departmentName?: (id: SignerDto['department']) => string;
  onEdit: (row: SignerDto) => void;
  onDeactivate: (row: SignerDto) => void;
  onActivate: (row: SignerDto) => void;
};

const kinds = (list: SignerDocument[]) =>
  list.length === 0 ? '—' : list.map((kind) => SIGNER_DOCUMENT_LABELS[kind]).join(', ');

export function SignersTable({ signers, departmentName, onEdit, onDeactivate, onActivate }: Props) {
  return (
    <Table caption="Підписанти Генпідрядника">
      <thead>
        <tr>
          {departmentName && <th scope="col">Управління</th>}
          <th scope="col">Підпис</th>
          <th scope="col">В особі / на підставі</th>
          <th scope="col">Підписує</th>
          <th scope="col">За замовчуванням</th>
          <th scope="col">Статус</th>
          <th scope="col">
            <span className="visually-hidden">Дії</span>
          </th>
        </tr>
      </thead>
      <tbody>
        {signers.map((row) => (
          <tr key={row.id} className={row.isActive ? undefined : styles.inactiveRow}>
            {departmentName && <td>{departmentName(row.department)}</td>}
            <td>
              {row.name}
              {row.position && <span className={styles.sub}>{row.position}</span>}
            </td>
            <td>
              {row.person}
              <span className={styles.sub}>{row.basis}</span>
            </td>
            <td>{kinds(row.documents)}</td>
            <td>{kinds(row.defaultFor)}</td>
            <td>{row.isActive ? 'Активний' : <Badge>Неактивний</Badge>}</td>
            <td>
              <div className={styles.actions}>
                <IconButton
                  icon="pencil"
                  label={`Редагувати: ${row.name}`}
                  onClick={() => onEdit(row)}
                />
                {row.isActive ? (
                  <IconButton
                    icon="ban"
                    tone="danger"
                    label={`Деактивувати: ${row.name}`}
                    onClick={() => onDeactivate(row)}
                  />
                ) : (
                  <IconButton
                    icon="check"
                    label={`Активувати: ${row.name}`}
                    onClick={() => onActivate(row)}
                  />
                )}
              </div>
            </td>
          </tr>
        ))}
      </tbody>
    </Table>
  );
}
