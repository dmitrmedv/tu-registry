import { type DesignOrganizationDto, isLicenseExpired } from '@tu-registry/shared';
import { formatCalendarDate } from '@/shared/lib/format';
import { Badge, IconButton, Table } from '@/shared/ui';
import styles from './designOrganizations.module.scss';

type Props = {
  organizations: DesignOrganizationDto[];
  today: string;
  onEdit: (row: DesignOrganizationDto) => void;
};

export function DesignOrganizationsTable({ organizations, today, onEdit }: Props) {
  return (
    <Table caption="Проєктні організації">
      <thead>
        <tr>
          <th scope="col">Назва</th>
          <th scope="col">Строк дії ліцензії</th>
          <th scope="col">
            <span className="visually-hidden">Дії</span>
          </th>
        </tr>
      </thead>
      <tbody>
        {organizations.map((row) => {
          const expired = isLicenseExpired(row.licenseValidUntil, today);
          return (
            <tr key={row.id} className={expired ? styles.expiredRow : undefined}>
              <td>{row.name}</td>
              <td>
                {formatCalendarDate(row.licenseValidUntil)}{' '}
                {expired && <Badge>Ліцензія закінчилась</Badge>}
              </td>
              <td>
                <div className={styles.actions}>
                  <IconButton
                    icon="pencil"
                    label={`Редагувати: ${row.name}`}
                    onClick={() => onEdit(row)}
                  />
                </div>
              </td>
            </tr>
          );
        })}
      </tbody>
    </Table>
  );
}
