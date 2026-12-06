import type { SupervisorDto } from '@tu-registry/shared';
import { Badge, IconButton, Table } from '@/shared/ui';
import styles from './supervisors.module.scss';

type Props = {
  /** «СВП — Служба врізок та підключень». */
  caption: string;
  supervisors: SupervisorDto[];
  onEdit: (row: SupervisorDto) => void;
  onDeactivate: (row: SupervisorDto) => void;
  onActivate: (row: SupervisorDto) => void;
};

export function SupervisorsTable({
  caption,
  supervisors,
  onEdit,
  onDeactivate,
  onActivate,
}: Props) {
  return (
    <Table caption={caption}>
      <thead>
        <tr>
          <th scope="col">ПІБ</th>
          <th scope="col">Статус</th>
          <th scope="col">
            <span className="visually-hidden">Дії</span>
          </th>
        </tr>
      </thead>
      <tbody>
        {supervisors.map((row) => (
          <tr key={row.id} className={row.isActive ? undefined : styles.inactiveRow}>
            <td>{row.fullName}</td>
            <td>{row.isActive ? 'Активна' : <Badge>Неактивна</Badge>}</td>
            <td>
              <div className={styles.actions}>
                <IconButton
                  icon="pencil"
                  label={`Редагувати: ${row.fullName}`}
                  onClick={() => onEdit(row)}
                />
                {row.isActive ? (
                  <IconButton
                    icon="ban"
                    tone="danger"
                    label={`Деактивувати: ${row.fullName}`}
                    onClick={() => onDeactivate(row)}
                  />
                ) : (
                  <IconButton
                    icon="check"
                    label={`Активувати: ${row.fullName}`}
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
