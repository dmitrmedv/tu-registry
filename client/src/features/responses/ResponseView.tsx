import type { ResponseDto } from '@tu-registry/shared';
import { formatCalendarDate, formatDateTime, shortName } from '@/shared/lib/format';
import { DataList, DataRow } from '@/shared/ui';
import styles from './ResponseView.module.scss';

/** The response itself: the left part of the «Відповідь» tab, «Загальна інформація». */
export function ResponseInfo({ response }: { response: ResponseDto }) {
  return (
    <DataList labels="fixed">
      <DataRow label="Відповідь">№ {response.outgoingNumber}</DataRow>
      <DataRow label="Дата реєстрації">{formatCalendarDate(response.responseDate)}</DataRow>
      <DataRow label="Виконавець">
        <span title={response.engineer.fullName}>{shortName(response.engineer.fullName)}</span>
      </DataRow>
      <DataRow label="Перелік зауважень">
        {response.description && <span className={styles.lines}>{response.description}</span>}
      </DataRow>
      <DataRow label="Фактична дата отримання">{formatDateTime(response.createdAt)}</DataRow>
    </DataList>
  );
}

/**
 * What happened after the response (2026-12-11): how it reached the customer and when the
 * missing documents came — the right part of the tab, «Статус відповіді». Rows not entered hide.
 */
export function ResponseStatus({ response }: { response: ResponseDto }) {
  return (
    <DataList labels="fixed">
      <DataRow label="Дата відправки">
        {response.emailSentAt && (
          <>
            {formatCalendarDate(response.emailSentAt)}
            {response.emailSentTo && (
              // Under the date, broken after «@» if the part is narrow; copied whole.
              <>
                <br />
                {response.emailSentTo.split('@')[0]}@
                <wbr />
                {response.emailSentTo.split('@').slice(1).join('@')}
              </>
            )}
          </>
        )}
      </DataRow>
      <DataRow label="Отримано особисто">
        {response.handedOverAt && formatCalendarDate(response.handedOverAt)}
      </DataRow>
      <DataRow label="Документи надійшли">
        {response.documentsReceivedAt && formatCalendarDate(response.documentsReceivedAt)}
      </DataRow>
      {/* Given after its term (2026-12-19). */}
      {response.overdueReason && (
        <DataRow label="Причина прострочення">{response.overdueReason}</DataRow>
      )}
    </DataList>
  );
}
