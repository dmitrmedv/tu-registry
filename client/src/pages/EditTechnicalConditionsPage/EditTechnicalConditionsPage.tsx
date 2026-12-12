import { useNavigate, useParams } from 'react-router';
import {
  canManageDocuments,
  ScanPanel,
  scanChangeMessage,
  useApplication,
} from '@/features/applications';
import { useCurrentUser } from '@/features/auth';
import {
  openTechnicalConditionsScan,
  TechnicalConditionsForm,
  useTechnicalConditions,
  useTechnicalConditionsScanChange,
} from '@/features/technicalConditions';
import { notifySuccess } from '@/shared/lib/notify';
import { LinkButton, LoadFailed, Spinner } from '@/shared/ui';
import pageStyles from '../page.module.scss';

/**
 * Editing saved technical conditions: a page like the application's (agreed 2026-11-17; three
 * cards by the mock-up of 2026-12-12).
 */
export function EditTechnicalConditionsPage() {
  const { id = '', tid = '' } = useParams();
  const user = useCurrentUser();
  const navigate = useNavigate();
  const application = useApplication(id);
  const list = useTechnicalConditions(id);
  const scanChange = useTechnicalConditionsScanChange(id, tid);
  const tabPath = `/applications/${id}?tab=tu`;

  if (application.isPending || list.isPending) return <Spinner label="Завантаження ТУ…" />;
  const failure = application.error ?? list.error;
  if (failure) {
    return (
      <LoadFailed
        error={failure}
        onRetry={() => {
          if (application.isError) void application.refetch();
          if (list.isError) void list.refetch();
        }}
      />
    );
  }

  const app = application.data!;
  const tu = list.data!.find((item) => item.id === tid);
  const unavailable = !tu
    ? 'Таких технічних умов у заяві немає.'
    : !canManageDocuments(app, user)
      ? 'Змінювати ТУ можна лише в активних заявах свого управління.'
      : tu.cancellation
        ? 'Скасовані технічні умови не редагуються.'
        : null;
  if (!tu || unavailable) {
    return (
      <section className={pageStyles.narrow}>
        <h1>Редагування недоступне</h1>
        <p className={pageStyles.muted}>{unavailable}</p>
        <div>
          <LinkButton to={tabPath}>До заяви {app.regNumber}</LinkButton>
        </div>
      </section>
    );
  }

  return (
    <section className={pageStyles.wide}>
      {/* The mock-up shows no title; the page keeps its h1 for screen readers. */}
      <h1 className="visually-hidden">
        Редагування ТУ № {tu.tuNumber} · заява {app.regNumber}
      </h1>
      <TechnicalConditionsForm
        // A new version (saved fields, then a failed scan) rebuilds the form from fresh data.
        key={tu.version}
        app={app}
        technicalConditions={tu}
        scanChanged={scanChange.changed}
        applyScan={scanChange.apply}
        cancelTo={tabPath}
        onSaved={({ fields }) => {
          notifySuccess(
            fields
              ? `Технічні умови № ${tu.tuNumber} збережено`
              : scanChangeMessage(scanChange.change, tu.scan !== null),
          );
          navigate(tabPath, { replace: true });
        }}
        scan={
          <ScanPanel
            // Whether a scan is there once saved: the stored one kept, or a new one chosen.
            title={
              scanChange.change.kind === 'replace' || (tu.scan && scanChange.change.kind === 'keep')
                ? 'Скан додано'
                : 'Додати скан'
            }
            scan={tu.scan}
            scanChange={scanChange}
            onView={() => openTechnicalConditionsScan(app.id, tu)}
            wordy
          />
        }
      />
    </section>
  );
}
