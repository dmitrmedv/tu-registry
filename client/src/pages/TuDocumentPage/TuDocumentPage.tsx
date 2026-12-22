import { useEffect } from 'react';
import { useParams } from 'react-router';
import {
  downloadTechnicalConditionsDocument,
  TuDocumentPages,
  tuTitle,
  useTechnicalConditions,
} from '@/features/technicalConditions';
import { toApiError } from '@/shared/api/apiError';
import { notifyError } from '@/shared/lib/notify';
import { IconButton, LoadFailed, Spinner } from '@/shared/ui';
import styles from './TuDocumentPage.module.scss';

/**
 * «Перегляд» of the conditions' Word document in a tab of its own (2026-12-21, decision 107):
 * the pages, 🖨 «Друк» (the browser prints it or saves it as a PDF) and ⬇ «Завантажити» the
 * Word document itself.
 */
export function TuDocumentPage() {
  const { id = '', tid = '' } = useParams();
  const list = useTechnicalConditions(id);
  const tu = list.data?.find((item) => item.id === tid);
  const title = tu ? `ТУ ${tuTitle(tu)}` : 'Технічні умови';

  useEffect(() => {
    const previous = document.title;
    document.title = title;
    return () => {
      document.title = previous;
    };
  }, [title]);

  if (list.isPending) return <Spinner label="Завантаження ТУ…" />;
  if (list.isError) return <LoadFailed error={list.error} onRetry={() => list.refetch()} />;

  return (
    <main className={styles.page}>
      <header className={styles.toolbar}>
        <h1 className={styles.title}>
          {title}
          {tu?.document && <span className={styles.file}>{tu.document.name}</span>}
        </h1>
        {tu?.document && (
          <div className={styles.actions}>
            <IconButton icon="printer" label="Друк" onClick={() => window.print()} />
            <IconButton
              icon="download"
              label={`Завантажити ${tu.document.name}`}
              onClick={() =>
                void downloadTechnicalConditionsDocument(id, tu).catch((error: unknown) =>
                  notifyError(toApiError(error).message),
                )
              }
            />
          </div>
        )}
      </header>
      {!tu ? (
        <p className={styles.none}>Таких технічних умов у заяві немає.</p>
      ) : !tu.document ? (
        <p className={styles.none}>Документа ТУ (Word) не завантажено.</p>
      ) : (
        <TuDocumentPages applicationId={id} tu={tu} />
      )}
    </main>
  );
}
