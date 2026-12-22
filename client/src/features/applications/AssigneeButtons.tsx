import type { ApplicationDto } from '@tu-registry/shared';
import { Link } from 'react-router';
import { useDepartments } from '@/features/departments';
import { useEngineers } from '@/features/engineers';
import { toApiError } from '@/shared/api/apiError';
import { shortName } from '@/shared/lib/format';
import { notifyError, notifySuccess } from '@/shared/lib/notify';
import { Spinner } from '@/shared/ui';
import styles from './ApplicationDetails.module.scss';
import { useAssignApplication } from './queries';

type Props = { app: ApplicationDto };

/**
 * The executor chosen in the card by the head of the ВТВ (mock-up of 2026-12-19): a button per
 * active engineer of the application's department, by name, wrapping onto new lines. A click
 * assigns at once; a click on the chosen one takes the assignment off.
 */
export function AssigneeButtons({ app }: Props) {
  const engineers = useEngineers({ department: app.department });
  const assign = useAssignApplication(app.id);
  const { nameOf } = useDepartments();
  const current = app.assignment?.engineerId ?? null;

  if (engineers.isPending) return <Spinner label="Завантаження інженерів…" />;
  const active = (engineers.data ?? [])
    .filter((engineer) => engineer.isActive)
    .sort((a, b) => a.fullName.localeCompare(b.fullName, 'uk'));
  if (active.length === 0) {
    return (
      <p role="status" className={styles.noEngineers}>
        В управлінні заяви ({nameOf(app.department)}) ще немає інженерів — додайте їх у розділі{' '}
        <Link to={`/engineers?department=${app.department}`}>«Інженери»</Link>.
      </p>
    );
  }

  const choose = async (engineerId: string) => {
    const next = engineerId === current ? null : engineerId;
    try {
      const saved = await assign.mutateAsync({ engineerId: next, version: app.version });
      notifySuccess(
        saved.assignment
          ? `Виконавця призначено: ${shortName(saved.assignment.engineerName)}`
          : 'Виконавця знято',
      );
    } catch (e) {
      notifyError(toApiError(e).message);
    }
  };

  return (
    <div className={styles.assigneeButtons} role="group" aria-label="Виконавець">
      {active.map((engineer) => (
        <button
          key={engineer.id}
          type="button"
          className={styles.assigneeButton}
          aria-pressed={engineer.id === current}
          title={
            engineer.id === current
              ? `${engineer.fullName} — натисніть ще раз, щоб зняти`
              : engineer.fullName
          }
          disabled={assign.isPending}
          onClick={() => void choose(engineer.id)}
        >
          {shortName(engineer.fullName)}
        </button>
      ))}
    </div>
  );
}
