import {
  CLARIFICATION_METHOD_LABELS,
  type ClarificationDto,
  type ResponseDto,
} from '@tu-registry/shared';
import { formatCalendarDate } from '@/shared/lib/format';

/** «№ 125/01-15 від 16.03.2026». */
export const titleOf = (response: ResponseDto) =>
  `№ ${response.outgoingNumber} від ${formatCalendarDate(response.responseDate)}`;

/** Whether it was entered how the response reached the customer. */
export const hasStatus = (response: ResponseDto) =>
  Boolean(response.emailSentAt || response.handedOverAt);

/** «Лист № 123», «Усно»; from before 2026-12-27 — nothing. */
export const clarificationMethod = ({ method, incomingNumber }: ClarificationDto) =>
  method &&
  CLARIFICATION_METHOD_LABELS[method] + (method === 'LETTER' ? ` № ${incomingNumber}` : '');

/** In a line, for a cancelled one: «Лист № 123, 27.12.2026». */
export const clarificationTitle = (clarification: ClarificationDto) =>
  [clarificationMethod(clarification), formatCalendarDate(clarification.date)]
    .filter(Boolean)
    .join(', ');
