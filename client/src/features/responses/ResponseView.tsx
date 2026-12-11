import type { ResponseDto } from '@tu-registry/shared';
import { formatCalendarDate, formatDateTime, shortName } from '@/shared/lib/format';
import { DataList, DataRow } from '@/shared/ui';

/** The response itself: the left part of the «Відповідь» tab, «Загальна інформація». */
export function ResponseInfo({ response }: { response: ResponseDto }) {
  return (
    <DataList>
      <DataRow label="Відповідь">№ {response.outgoingNumber}</DataRow>
      <DataRow label="Дата реєстрації">{formatCalendarDate(response.responseDate)}</DataRow>
      <DataRow label="Виконавець">
        <span title={response.engineer.fullName}>{shortName(response.engineer.fullName)}</span>
      </DataRow>
      <DataRow label="Фактична дата отримання відповіді">
        {formatDateTime(response.createdAt)}
      </DataRow>
    </DataList>
  );
}

/**
 * What happened after the response (2026-12-11): how it reached the customer and when the
 * missing documents came — the right part of the tab, «Статус відповіді». Rows not entered hide.
 */
export function ResponseStatus({ response }: { response: ResponseDto }) {
  return (
    <DataList>
      <DataRow label="Надіслано на email">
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
    </DataList>
  );
}
