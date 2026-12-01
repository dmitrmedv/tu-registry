import type { SubcontractorDto } from '@tu-registry/shared';
import { Badge, IconButton, Table } from '@/shared/ui';
import styles from './subcontractors.module.scss';

type Props = {
  subcontractors: SubcontractorDto[];
  onEdit: (row: SubcontractorDto) => void;
  onDeactivate: (row: SubcontractorDto) => void;
  onActivate: (row: SubcontractorDto) => void;
};

export function SubcontractorsTable({ subcontractors, onEdit, onDeactivate, onActivate }: Props) {
  return (
    <Table caption="Субпідрядники">
      <thead>
        <tr>
          <th scope="col">Назва</th>
          <th scope="col">ПДВ</th>
          <th scope="col">Директор</th>
          <th scope="col">ЄДРПОУ</th>
          <th scope="col">Статус</th>
          <th scope="col">
            <span className="visually-hidden">Дії</span>
          </th>
        </tr>
      </thead>
      <tbody>
        {subcontractors.map((row) => (
          <tr key={row.id} className={row.isActive ? undefined : styles.inactiveRow}>
            <td>
              {row.name}
              {row.address && <span className={styles.sub}>{row.address}</span>}
            </td>
            <td>{row.vatPayer ? 'Платник' : 'Неплатник'}</td>
            <td>{row.director}</td>
            <td>{row.edrpou ?? '—'}</td>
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
