import { useNavigate, useParams } from 'react-router';
import { canManageDocuments, ScanPanel, useApplication } from '@/features/applications';
import { useCurrentUser } from '@/features/auth';
import {
  downloadTechnicalConditionsDocument,
  TechnicalConditionsForm,
  useTechnicalConditions,
  useTechnicalConditionsDocumentChange,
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
  const documentChange = useTechnicalConditionsDocumentChange(id, tid);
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
        Редагування ТУ{tu.tuNumber ? ` № ${tu.tuNumber}` : ''} · заява {app.regNumber}
      </h1>
      <TechnicalConditionsForm
        // A new version (saved fields, then a failed scan) rebuilds the form from fresh data.
        key={tu.version}
        app={app}
        technicalConditions={tu}
        documentChanged={documentChange.changed}
        applyDocument={documentChange.apply}
        cancelTo={tabPath}
        onSaved={({ fields }) => {
          notifySuccess(
            fields || !documentChange.changed
              ? tu.tuNumber
                ? `Технічні умови № ${tu.tuNumber} збережено`
                : 'Технічні умови збережено'
              : documentChange.change.kind === 'remove'
                ? 'Документ ТУ видалено'
                : 'Документ ТУ збережено',
          );
          navigate(tabPath, { replace: true });
        }}
        document={
          <ScanPanel
            // Optional (2026-12-19): added, replaced or removed on «Зберегти».
            title={
              tu.document || documentChange.changed
                ? 'Документ ТУ додано'
                : 'Додати документ ТУ (.docx)'
            }
            fileType="docx"
            scan={tu.document}
            scanChange={documentChange}
            onView={() => downloadTechnicalConditionsDocument(app.id, tu)}
            wordy
            noReplace
            trashIcon
          />
        }
      />
    </section>
  );
}
