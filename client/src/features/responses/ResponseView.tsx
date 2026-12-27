import type { ResponseDto } from '@tu-registry/shared';
import { formatCalendarDate, formatDateTime, shortName } from '@/shared/lib/format';
import { DataList, DataRow } from '@/shared/ui';
import { clarificationMethod, clarificationTitle } from './responseTitle';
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
 * What happened after the response (2026-12-11): how it reached the customer and what they
 * clarified (2026-12-27) — the right part of the tab, «Статус відповіді». Rows not entered hide.
 * Cancelled clarifications stay under the rows, with the reason.
 */
export function ResponseStatus({ response }: { response: ResponseDto }) {
  const { clarification } = response;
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
      {clarification && (
        <>
          <DataRow label="Уточнення">{clarificationMethod(clarification)}</DataRow>
          <DataRow label="Дата уточнення">{formatCalendarDate(clarification.date)}</DataRow>
          <DataRow label="Зміст уточнення">
            {clarification.note && <span className={styles.lines}>{clarification.note}</span>}
          </DataRow>
          {/* Beside its date: a late entry is seen. */}
          <DataRow label="Уточнення внесено">
            {clarification.enteredAt && formatDateTime(clarification.enteredAt)}
          </DataRow>
        </>
      )}
      {/* Given after its term (2026-12-19). */}
      {response.overdueReason && (
        <DataRow label="Причина прострочення">{response.overdueReason}</DataRow>
      )}
    </DataList>
  );
}

/** Clarifications entered by mistake (2026-12-27): struck through, who cancelled them and why. */
export function CancelledClarifications({ response }: { response: ResponseDto }) {
  if (response.cancelledClarifications.length === 0) return null;
  return (
    <ul className={styles.cancelled} aria-label="Скасовані уточнення">
      {response.cancelledClarifications.map((item) => (
        <li key={item.cancellation.at}>
          Уточнення: <s>{clarificationTitle(item)}</s> — скасовано{' '}
          {formatDateTime(item.cancellation.at)}, {shortName(item.cancellation.by.fullName)}:{' '}
          {item.cancellation.reason}
        </li>
      ))}
    </ul>
  );
}
