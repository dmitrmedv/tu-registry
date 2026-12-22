import type { PriceProtocolDto } from '@tu-registry/shared';
import { formatCalendarDate } from '@/shared/lib/format';
import { Badge, IconButton, Table } from '@/shared/ui';
import styles from './priceProtocols.module.scss';

type Props = {
  /** The latest approved first, as the API lists them. */
  protocols: PriceProtocolDto[];
  today: string;
  onEdit: (row: PriceProtocolDto) => void;
  onDelete: (row: PriceProtocolDto) => void;
};

/** «Чинний» — the latest approved by today; later ones are ahead, earlier ones past. */
export function PriceProtocolsTable({ protocols, today, onEdit, onDelete }: Props) {
  const inForce = protocols.find((row) => row.approvedDate <= today);
  return (
    <Table caption="Протоколи цін">
      <thead>
        <tr>
          <th scope="col">Протокол</th>
          <th scope="col">Послуги</th>
          <th scope="col">
            <span className="visually-hidden">Дії</span>
          </th>
        </tr>
      </thead>
      <tbody>
        {protocols.map((row) => {
          const name = `№ ${row.number} від ${formatCalendarDate(row.approvedDate)}`;
          const past = row.approvedDate <= today && row !== inForce;
          return (
            <tr key={row.id} className={past ? styles.past : undefined}>
              <td>
                {name} {row === inForce && <Badge tone="success">Чинний</Badge>}
                {row.approvedDate > today && <Badge>Ще не діє</Badge>}
              </td>
              <td>{row.items.length}</td>
              <td>
                <div className={styles.actions}>
                  <IconButton
                    icon="pencil"
                    label={`Редагувати: ${name}`}
                    onClick={() => onEdit(row)}
                  />
                  {row.usedBy === 0 && (
                    <IconButton
                      icon="trash"
                      tone="danger"
                      label={`Видалити: ${name}`}
                      onClick={() => onDelete(row)}
                    />
                  )}
                </div>
              </td>
            </tr>
          );
        })}
      </tbody>
    </Table>
  );
}
