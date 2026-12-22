import type { TechnicalConditionsDto } from '@tu-registry/shared';
import { useQuery } from '@tanstack/react-query';
import { useEffect, useRef, useState } from 'react';
import { LoadFailed, Spinner } from '@/shared/ui';
import { technicalConditionsApi } from './api';
import styles from './TuDocumentPages.module.scss';
import { technicalConditionsKeys } from './queries';

type Props = {
  applicationId: string;
  tu: TechnicalConditionsDto;
};

/**
 * The conditions' Word document page by page, as Word lays it out (2026-12-21, decision 107):
 * rendered in the browser by docx-preview, loaded with the page only. Not a PDF: printing it
 * («Зберегти як PDF») gives one.
 */
export function TuDocumentPages({ applicationId, tu }: Props) {
  const file = useQuery({
    queryKey: [
      ...technicalConditionsKeys.list(applicationId),
      tu.id,
      'document',
      tu.document?.uploadedAt,
    ],
    queryFn: () => technicalConditionsApi.documentFile(applicationId, tu.id),
    staleTime: Infinity,
  });
  const pages = useRef<HTMLDivElement>(null);
  const [rendered, setRendered] = useState<'pending' | 'done' | Error>('pending');

  useEffect(() => {
    const target = pages.current;
    if (!file.data || !target) return;
    let current = true;
    void import('docx-preview')
      .then(({ renderAsync }) =>
        renderAsync(file.data, target, undefined, {
          className: 'docx',
          inWrapper: true,
          breakPages: true,
          ignoreLastRenderedPageBreak: true,
          experimental: true,
        }),
      )
      .then(
        () => current && setRendered('done'),
        (error: unknown) =>
          current &&
          setRendered(error instanceof Error ? error : new Error('Не вдалося показати документ')),
      );
    return () => {
      current = false;
      target.replaceChildren();
    };
  }, [file.data]);

  return (
    <>
      {file.isError ? (
        <LoadFailed error={file.error} onRetry={() => file.refetch()} />
      ) : rendered instanceof Error ? (
        <p role="alert" className={styles.failed}>
          Не вдалося показати документ ТУ: {rendered.message}
        </p>
      ) : (
        rendered === 'pending' && <Spinner label="Відкриваємо документ…" />
      )}
      <div
        ref={pages}
        className={styles.pages}
        aria-label="Документ ТУ"
        role="document"
        hidden={rendered !== 'done'}
      />
    </>
  );
}
