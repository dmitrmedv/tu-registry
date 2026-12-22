import type { ApplicationDto } from '@tu-registry/shared';
import { useState } from 'react';
import { Link } from 'react-router';
import { useDepartments } from '@/features/departments';
import { useEngineerOptions } from '@/features/engineers';
import { toApiError } from '@/shared/api/apiError';
import { notifyError, notifySuccess } from '@/shared/lib/notify';
import { Button, Dialog, SelectField, Spinner } from '@/shared/ui';
import { useAssignApplication } from './queries';

/** What the dialog needs: the card's application or a dashboard row (2026-12-19). */
type Props = {
  app: Pick<ApplicationDto, 'id' | 'regNumber' | 'department' | 'version'> & {
    assignment: { engineerId: string } | null;
  };
  onClose: () => void;
};
type ServerErrorDetails = { fieldErrors?: Record<string, string[] | undefined> };

/**
 * The head of the ВТВ chooses who prepares the TU and the response (2026-12-19): an engineer of
 * the application's department, or no one.
 */
export function AssignDialog({ app, onClose }: Props) {
  const assign = useAssignApplication(app.id);
  const current = app.assignment?.engineerId ?? '';
  const { query, options } = useEngineerOptions(app.department, current || undefined);
  const { nameOf } = useDepartments();
  // Engineers belong to a department (2026-12-19): none in the application's — say where to add.
  const noEngineers = !query.isPending && options.length === 1;
  const [engineerId, setEngineerId] = useState(current);
  const [error, setError] = useState<string>();

  const submit = async () => {
    try {
      const saved = await assign.mutateAsync({
        engineerId: engineerId || null,
        version: app.version,
      });
      notifySuccess(
        saved.assignment
          ? `Виконавця призначено: ${saved.assignment.engineerName}`
          : 'Виконавця знято',
      );
      onClose();
    } catch (e) {
      const apiError = toApiError(e);
      const message = (apiError.details as ServerErrorDetails | undefined)?.fieldErrors
        ?.engineerId?.[0];
      if (message) setError(message);
      else notifyError(apiError.message);
    }
  };

  return (
    <Dialog
      busy={assign.isPending}
      open
      title={`Виконавець заяви ${app.regNumber}`}
      onClose={onClose}
      footer={
        <Button
          variant="primary"
          onClick={submit}
          loading={assign.isPending}
          disabled={engineerId === current}
        >
          Зберегти
        </Button>
      }
    >
      {query.isPending ? (
        <Spinner label="Завантаження інженерів…" />
      ) : (
        <SelectField
          label="Інженер"
          hint="Готує технічні умови й відповідь; бачить заяву у своєму кабінеті"
          options={[{ value: '', label: 'Не призначено' }, ...options.slice(1)]}
          value={engineerId}
          error={error}
          onChange={(e) => {
            setEngineerId(e.target.value);
            setError(undefined);
          }}
        />
      )}
      {noEngineers && (
        <p role="status">
          В управлінні заяви ({nameOf(app.department)}) ще немає інженерів — додайте їх у розділі{' '}
          <Link to={`/engineers?department=${app.department}`}>«Інженери»</Link>.
        </p>
      )}
    </Dialog>
  );
}
