import { type AuditLogDto, type CalendarDayKind, formatMonth } from '@tu-registry/shared';
import { formatCalendarDate } from '@/shared/lib/format';
import {
  CALENDAR_DAY_KIND_LABELS,
  DOCUMENT_FIELD_LABELS,
  CONTRACT_FIELD_LABELS,
  INVOICE_FIELD_LABELS,
  PAYMENT_FIELD_LABELS,
  ESTIMATE_FIELD_LABELS,
  PROJECT_FIELD_LABELS,
  TU_VALUE_LABELS,
} from '@/shared/lib/labels';

const LOGIN_FAILURE_REASONS: Record<string, string> = {
  UNKNOWN_LOGIN: 'невідомий логін',
  WRONG_PASSWORD: 'невірний пароль',
  INACTIVE_USER: 'обліковий запис деактивовано',
};

const USER_FIELD_LABELS: Record<string, string> = {
  fullName: 'ПІБ',
  department: 'управління',
  role: 'роль',
  canManageRegistration: 'уповноважений',
  canManageSigners: 'змінює підписантів',
  isActive: 'активний',
};

const ENGINEER_FIELD_LABELS: Record<string, string> = { fullName: 'ПІБ' };

const DEPARTMENT_FIELD_LABELS: Record<string, string> = { name: 'назва', code: 'код' };

const SUPPLIER_FIELD_LABELS: Record<string, string> = {
  name: 'назва',
  iban: 'IBAN',
  bank: 'банк',
  edrpou: 'код ЄДРПОУ',
  taxNumber: 'ІПН',
  address: 'адреса',
};

/** Fields of the documents whose values stay out of the audit. */
const UNJOURNALLED_FIELDS = new Set([
  'customer',
  'address',
  'emailSentTo',
  'description',
  'clarificationNote',
]);

const text = (value: unknown) => (value === null || value === undefined ? '' : String(value));

/** A short, human-readable summary of an entry's details for the journal table. */
export function describeDetails(entry: AuditLogDto): string {
  const d = entry.details ?? {};
  switch (entry.action) {
    case 'LOGIN_FAILED': {
      const reason = LOGIN_FAILURE_REASONS[text(d.reason)] ?? text(d.reason);
      return `логін «${text(d.login)}», ${reason}`;
    }
    case 'REG_NUMBER_CHANGED':
      return `${text(d.from)} → ${text(d.to)}`;
    case 'REG_DATE_CHANGED':
      return `${formatCalendarDate(text(d.from))} → ${formatCalendarDate(text(d.to))}`;
    case 'USER_UPDATED':
    case 'USER_DEACTIVATED': {
      const changes = Array.isArray(d.changes) ? (d.changes as { field: string }[]) : [];
      return changes.map((c) => USER_FIELD_LABELS[c.field] ?? c.field).join(', ');
    }
    case 'DEPARTMENT_CREATED':
    case 'DEPARTMENT_ARCHIVED':
    case 'DEPARTMENT_RESTORED':
    case 'DEPARTMENT_DELETED':
      return d.code !== undefined ? `код ${text(d.code)}` : '';
    case 'DEPARTMENT_UPDATED': {
      const changes = Array.isArray(d.changes)
        ? (d.changes as { field: string; from: unknown; to: unknown }[])
        : [];
      return changes
        .map(
          (c) => `${DEPARTMENT_FIELD_LABELS[c.field] ?? c.field}: ${text(c.from)} → ${text(c.to)}`,
        )
        .join(', ');
    }
    case 'ENGINEER_UPDATED': {
      const changes = Array.isArray(d.changes)
        ? (d.changes as { field: string; from: unknown; to: unknown }[])
        : [];
      return changes
        .map((c) =>
          c.field === 'isActive'
            ? c.to
              ? 'активовано'
              : 'деактивовано'
            : `${ENGINEER_FIELD_LABELS[c.field] ?? c.field}: ${text(c.from)} → ${text(c.to)}`,
        )
        .join(', ');
    }
    case 'PRICE_PROTOCOL_CREATED':
      return `${text(d.name)}, послуг: ${text(d.items)}`;
    case 'PRICE_PROTOCOL_UPDATED': {
      // The number, the date, and a service each: «1.2 … — 2 732,64 грн» (2026-12-21).
      const changes = Array.isArray(d.changes)
        ? (d.changes as { field: string; from: unknown; to: unknown }[])
        : [];
      return [
        text(d.name),
        ...changes.map((c) =>
          c.field === 'number'
            ? `номер: ${text(c.from)} → ${text(c.to)}`
            : c.field === 'approvedDate'
              ? `дата затвердження: ${text(c.from)} → ${text(c.to)}`
              : c.from === null
                ? `додано ${text(c.to)}`
                : c.to === null
                  ? `прибрано ${text(c.from)}`
                  : `${text(c.from)} → ${text(c.to)}`,
        ),
      ].join('; ');
    }
    case 'SUPPLIER_UPDATED': {
      const changes = Array.isArray(d.changes) ? (d.changes as { field: string }[]) : [];
      return changes.map((c) => SUPPLIER_FIELD_LABELS[c.field] ?? c.field).join(', ');
    }
    case 'CALENDAR_DAY_CREATED':
    case 'CALENDAR_DAY_DELETED':
      return `${CALENDAR_DAY_KIND_LABELS[d.kind as CalendarDayKind] ?? text(d.kind)}: ${text(d.description)}`;
    case 'CALENDAR_DAY_UPDATED': {
      const changes = Array.isArray(d.changes)
        ? (d.changes as { field: string; from: unknown; to: unknown }[])
        : [];
      const show = (field: string, value: unknown) =>
        field === 'kind'
          ? (CALENDAR_DAY_KIND_LABELS[value as CalendarDayKind] ?? text(value))
          : text(value);
      return changes.map((c) => `${show(c.field, c.from)} → ${show(c.field, c.to)}`).join(', ');
    }
    case 'RESPONSE_CREATED':
      return d.responseDate ? `від ${formatCalendarDate(text(d.responseDate))}` : '';
    case 'TU_CREATED':
      return d.preparedDate ? `від ${formatCalendarDate(text(d.preparedDate))}` : '';
    case 'RESPONSE_UPDATED':
    case 'TU_UPDATED': {
      const changes = Array.isArray(d.changes)
        ? (d.changes as { field: string; from: unknown; to: unknown }[])
        : [];
      const show = (field: string, value: unknown) =>
        value === null || value === undefined
          ? '—'
          : /^\d{4}-\d{2}-\d{2}$/.test(text(value))
            ? formatCalendarDate(text(value))
            : (TU_VALUE_LABELS[field]?.[text(value)] ?? text(value));
      return changes
        .map((c) =>
          c.field === 'scan'
            ? c.from
              ? 'замінено скан'
              : 'додано скан'
            : // Customer data is not journalled: only that it changed.
              UNJOURNALLED_FIELDS.has(c.field)
              ? `${DOCUMENT_FIELD_LABELS[c.field]}: змінено`
              : `${DOCUMENT_FIELD_LABELS[c.field] ?? c.field}: ${show(c.field, c.from)} → ${show(c.field, c.to)}`,
        )
        .join(', ');
    }
    case 'TU_PAYMENT_CREATED':
      return [
        d.invoiceDate ? `від ${formatCalendarDate(text(d.invoiceDate))}` : '',
        d.amount ? text(d.amount) : '',
      ]
        .filter(Boolean)
        .join(', ');
    case 'TU_PAYMENT_FORMED':
      return d.invoiceNumber ? `№ ${text(d.invoiceNumber)}` : '';
    case 'TU_PAYMENT_UPDATED': {
      const changes = Array.isArray(d.changes)
        ? (d.changes as { field: string; from: unknown; to: unknown }[])
        : [];
      const show = (value: unknown) =>
        value === null || value === undefined
          ? '—'
          : /^\d{4}-\d{2}-\d{2}$/.test(text(value))
            ? formatCalendarDate(text(value))
            : /^\d{4}-\d{2}$/.test(text(value))
              ? formatMonth(text(value))
              : text(value);
      const files = ['invoiceScan', 'receiptScan', 'actScan', 'contractScan', 'contractDocument'];
      return changes
        .map((c) => {
          const label = PAYMENT_FIELD_LABELS[c.field] ?? c.field;
          if (files.includes(c.field)) {
            return `${label}: ${!c.from ? 'додано' : c.to ? 'замінено' : 'видалено'}`;
          }
          return `${label}: ${show(c.from)} → ${show(c.to)}`;
        })
        .join(', ');
    }
    case 'CONTRACT_CREATED':
      return d.contractDate ? `від ${formatCalendarDate(text(d.contractDate))}` : '';
    case 'CONTRACT_UPDATED': {
      const changes = Array.isArray(d.changes)
        ? (d.changes as { field: string; from?: unknown; to?: unknown }[])
        : [];
      return changes
        .map((c) => {
          const label = CONTRACT_FIELD_LABELS[c.field] ?? c.field;
          if (c.field === 'document' || c.field === 'scan') {
            return `${label}: ${!c.from ? 'додано' : c.to ? 'замінено' : 'видалено'}`;
          }
          // Customer data is not journalled: only that it changed.
          if (!('to' in c)) return `${label}: змінено`;
          const show = (value: unknown) =>
            value === null || value === undefined
              ? '—'
              : /^\d{4}-\d{2}-\d{2}$/.test(text(value))
                ? formatCalendarDate(text(value))
                : text(value);
          return `${label}: ${show(c.from)} → ${show(c.to)}`;
        })
        .join(', ');
    }
    case 'PROJECT_CREATED':
      return d.approvalDate ? `від ${formatCalendarDate(text(d.approvalDate))}` : '';
    case 'PROJECT_UPDATED': {
      const changes = Array.isArray(d.changes)
        ? (d.changes as { field: string; from: unknown; to: unknown }[])
        : [];
      const files = ['scan', 'estimateScan', 'estimateImd'];
      const show = (value: unknown) =>
        value === null || value === undefined
          ? '—'
          : /^\d{4}-\d{2}-\d{2}$/.test(text(value))
            ? formatCalendarDate(text(value))
            : text(value);
      return changes
        .map((c) => {
          const label = PROJECT_FIELD_LABELS[c.field] ?? c.field;
          if (files.includes(c.field)) {
            return `${label}: ${!c.from ? 'додано' : c.to ? 'замінено' : 'видалено'}`;
          }
          return `${label}: ${show(c.from)} → ${show(c.to)}`;
        })
        .join(', ');
    }
    case 'ESTIMATE_CREATED':
      return [
        d.recalculated ? 'перерахунок' : '',
        d.checkDate ? `перевірено ${formatCalendarDate(text(d.checkDate))}` : '',
        d.amount ? text(d.amount) : '',
      ]
        .filter(Boolean)
        .join(', ');
    case 'ESTIMATE_UPDATED': {
      const changes = Array.isArray(d.changes)
        ? (d.changes as { field: string; from: unknown; to: unknown }[])
        : [];
      const show = (value: unknown) =>
        value === null || value === undefined
          ? '—'
          : /^\d{4}-\d{2}-\d{2}$/.test(text(value))
            ? formatCalendarDate(text(value))
            : text(value);
      return changes
        .map((c) => {
          const label = ESTIMATE_FIELD_LABELS[c.field] ?? c.field;
          if (c.field === 'scan' || c.field === 'imd') {
            return `${label}: ${!c.from ? 'додано' : c.to ? 'замінено' : 'видалено'}`;
          }
          return `${label}: ${show(c.from)} → ${show(c.to)}`;
        })
        .join(', ');
    }
    case 'INVOICE_CREATED':
      return [
        d.invoiceDate ? `від ${formatCalendarDate(text(d.invoiceDate))}` : '',
        d.total ? text(d.total) : '',
      ]
        .filter(Boolean)
        .join(', ');
    case 'INVOICE_UPDATED': {
      const changes = Array.isArray(d.changes)
        ? (d.changes as { field: string; from: unknown; to: unknown }[])
        : [];
      const show = (value: unknown) =>
        value === null || value === undefined
          ? '—'
          : /^\d{4}-\d{2}-\d{2}$/.test(text(value))
            ? formatCalendarDate(text(value))
            : text(value);
      return changes
        .map((c) => {
          const label = INVOICE_FIELD_LABELS[c.field] ?? c.field;
          if (c.field === 'scan' || c.field === 'basis') {
            return `${label}: ${!c.from ? 'додано' : c.to ? 'замінено' : 'видалено'}`;
          }
          return `${label}: ${show(c.from)} → ${show(c.to)}`;
        })
        .join(', ');
    }
    case 'APPLICATION_DELETED':
      return d.regDate ? `заява від ${formatCalendarDate(text(d.regDate))}` : '';
    case 'ACCESS_DENIED':
      return `${text(d.method)} ${text(d.path)}`.trim();
    case 'USER_CREATED':
      return d.via === 'seed' ? 'початкове налаштування' : '';
    default:
      return '';
  }
}
