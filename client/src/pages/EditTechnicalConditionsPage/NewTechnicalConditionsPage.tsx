import { useState } from 'react';
import { useNavigate, useParams } from 'react-router';
import { canManageDocuments, ScanDropzone, useApplication } from '@/features/applications';
import { useCurrentUser } from '@/features/auth';
import {
  TechnicalConditionsForm,
  useTechnicalConditions,
  useUploadTechnicalConditionsScan,
} from '@/features/technicalConditions';
import { toApiError } from '@/shared/api/apiError';
import { notifyError, notifySuccess } from '@/shared/lib/notify';
import { LinkButton, LoadFailed, Spinner } from '@/shared/ui';
import pageStyles from '../page.module.scss';

/**
 * ＋ in the TU tab (2026-12-12, was a dialog): a page like the new application's. The chosen
 * scan goes up after the conditions are saved; if it fails they stay saved (two notifications).
 */
export function NewTechnicalConditionsPage() {
  const { id = '' } = useParams();
  const user = useCurrentUser();
  const navigate = useNavigate();
  const application = useApplication(id);
  const list = useTechnicalConditions(id);
  const uploadScan = useUploadTechnicalConditionsScan(id);
  const [file, setFile] = useState<File | null>(null);
  const tabPath = `/applications/${id}?tab=tu`;

  if (application.isPending || list.isPending) return <Spinner label="Завантаження заяви…" />;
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
  const unavailable = !canManageDocuments(app, user)
    ? 'Додавати ТУ можна лише в активних заявах свого управління.'
    : list.data!.some((tu) => !tu.cancellation)
      ? 'У заяви вже є чинні технічні умови. Нові можна внести лише після скасування попередніх.'
      : null;
  if (unavailable) {
    return (
      <section className={pageStyles.narrow}>
        <h1>Технічні умови недоступні</h1>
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
      <h1 className="visually-hidden">Нові технічні умови · заява {app.regNumber}</h1>
      <TechnicalConditionsForm
        app={app}
        cancelTo={tabPath}
        scan={
          <ScanDropzone
            title={file ? 'Скан додано' : 'Додати скан'}
            file={file}
            onChange={setFile}
            disabled={uploadScan.isPending}
            wordy
          />
        }
        onCreated={async (tu) => {
          notifySuccess(`Технічні умови № ${tu.tuNumber} додано`);
          if (file) {
            try {
              await uploadScan.mutateAsync({ id: tu.id, file });
            } catch (error) {
              notifyError(
                `Скан не завантажено: ${toApiError(error).message} Додайте його в редагуванні ТУ.`,
              );
            }
          }
          navigate(tabPath, { replace: true });
        }}
      />
    </section>
  );
}
