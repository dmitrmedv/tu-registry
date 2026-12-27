import {
  billLineName,
  type ApplicationChangeAction,
  type ApplicationStatus,
  AREA_TYPE_LABELS,
  type AreaType,
  SUBMISSION_METHOD_LABELS,
  type SubmissionMethod,
  CONNECTION_POINT_LABELS,
  INSTALLATION_KIND_LABELS,
  type InstallationKind,
  CLARIFICATION_METHOD_LABELS,
  CONNECTION_TYPE_LABELS,
  CONNECTION_TYPE_TITLES,
  GAS_PRESSURE_LABELS,
  type AuditAction,
  type CalendarDayKind,
  formatMonth,
  formatPhone,
  GASIFICATION_TYPE_LABELS,
  type HistoryDocumentKind,
  type InvoiceWorkGroup,
  type GasificationType,
  OBJECT_CATEGORY_LABELS,
  OBJECT_TYPE_LABELS,
  PROCESSING_STAGE_LABELS,
  REGISTRY_STAGE_LABELS,
  RESPONSIBILITY_FIELD_LABELS,
  RESPONSIBLE_PARTY_LABELS,
  type ResponsibleParty,
  type ObjectCategory,
  type ObjectType,
  type Role,
} from '@tu-registry/shared';
import { formatCalendarDate } from './format';

// Enum names live in @tu-registry/shared (the server sorts by them); re-exported for the UI.
export {
  AREA_TYPE_LABELS,
  SUBMISSION_METHOD_LABELS,
  GASIFICATION_TYPE_LABELS,
  CONNECTION_POINT_LABELS,
  INSTALLATION_KIND_LABELS,
  CONNECTION_TYPE_LABELS,
  CONNECTION_TYPE_TITLES,
  GAS_PRESSURE_LABELS,
  OBJECT_CATEGORY_LABELS,
  OBJECT_TYPE_LABELS,
  PROCESSING_STAGE_LABELS,
  REGISTRY_STAGE_LABELS,
  RESPONSIBILITY_FIELD_LABELS,
  RESPONSIBLE_PARTY_LABELS,
};

export const ROLE_LABELS: Record<Role, string> = {
  USER: 'Користувач',
  VTV_HEAD: 'Начальник ВТВ',
  ENGINEER: 'Інженер ВТВ',
  ADMIN: 'Адміністратор',
};

/**
 * One field, named by the object type (agreed 2026-11-18): a domestic object has a personal
 * account, a non-domestic one a contract.
 */
export function accountNumberLabel(objectType: ObjectType | '' | undefined) {
  if (objectType === 'DOMESTIC') return 'Особовий рахунок';
  if (objectType === 'NON_DOMESTIC') return '№ договору';
  return 'Особовий рахунок / № договору';
}

/** "Інше: котельня" for OTHER with wording, otherwise the category's name. */
export function formatObjectCategory(category: ObjectCategory, other: string | null) {
  return category === 'OTHER' && other ? `Інше: ${other}` : OBJECT_CATEGORY_LABELS[category];
}

export const STATUS_LABELS: Record<ApplicationStatus, string> = {
  ACTIVE: 'Активна',
  ANNULLED: 'Анульовано',
};

export const CHANGE_ACTION_LABELS: Record<ApplicationChangeAction, string> = {
  CREATED: 'Зареєстровано',
  UPDATED: 'Змінено',
  ANNULLED: 'Анульовано',
  RESTORED: 'Відновлено',
  CANCELLED: 'Скасовано',
  DELETED: 'Видалено',
};

export const AUDIT_ACTION_LABELS: Record<AuditAction, string> = {
  LOGIN_SUCCESS: 'Вхід',
  LOGIN_FAILED: 'Невдалий вхід',
  LOGOUT: 'Вихід',
  PASSWORD_CHANGED: 'Змінено пароль',
  USER_CREATED: 'Створено користувача',
  USER_UPDATED: 'Змінено користувача',
  USER_DEACTIVATED: 'Деактивовано користувача',
  PASSWORD_RESET: 'Скинуто пароль',
  SESSION_REUSE_DETECTED: 'Підозра на викрадення сесії',
  APPLICATION_CREATED: 'Зареєстровано заяву',
  APPLICATION_MANUAL_CREATED: 'Внесено заяву вручну',
  REG_NUMBER_CHANGED: 'Змінено номер заяви',
  REG_DATE_CHANGED: 'Змінено дату реєстрації',
  APPLICATION_ANNULLED: 'Анульовано заяву',
  APPLICATION_ASSIGNED: 'Призначено виконавця заяви',
  APPLICATION_RESTORED: 'Відновлено заяву',
  APPLICATION_DELETED: 'Видалено заяву',
  DEPARTMENT_CREATED: 'Створено управління',
  DEPARTMENT_UPDATED: 'Змінено управління',
  DEPARTMENT_ARCHIVED: 'Архівовано управління',
  DEPARTMENT_RESTORED: 'Відновлено управління',
  DEPARTMENT_DELETED: 'Видалено управління',
  ENGINEER_CREATED: 'Додано інженера',
  ENGINEER_UPDATED: 'Змінено інженера',
  ENGINEER_DEACTIVATED: 'Деактивовано інженера',
  SUBCONTRACTOR_CREATED: 'Додано субпідрядника',
  SUBCONTRACTOR_UPDATED: 'Змінено субпідрядника',
  SUBCONTRACTOR_DEACTIVATED: 'Деактивовано субпідрядника',
  DESIGN_ORGANIZATION_CREATED: 'Додано проєктну організацію',
  DESIGN_ORGANIZATION_UPDATED: 'Змінено проєктну організацію',
  SIGNER_CREATED: 'Додано підписанта Генпідрядника',
  SIGNER_UPDATED: 'Змінено підписанта Генпідрядника',
  SIGNER_DEACTIVATED: 'Деактивовано підписанта Генпідрядника',
  SUPERVISOR_CREATED: 'Додано відповідальну особу монтажу',
  SUPERVISOR_UPDATED: 'Змінено відповідальну особу монтажу',
  SUPERVISOR_DEACTIVATED: 'Деактивовано відповідальну особу монтажу',
  INSTALLATION_ORGANIZATION_CREATED: 'Додано монтажну організацію',
  INSTALLATION_ORGANIZATION_UPDATED: 'Змінено монтажну організацію',
  INSTALLATION_ORGANIZATION_DEACTIVATED: 'Деактивовано монтажну організацію',
  CALENDAR_DAY_CREATED: 'Додано день у календар',
  CALENDAR_DAY_UPDATED: 'Змінено день календаря',
  CALENDAR_DAY_DELETED: 'Видалено день з календаря',
  SUPPLIER_UPDATED: 'Змінено реквізити постачальника',
  PRICE_PROTOCOL_CREATED: 'Додано протокол цін',
  PRICE_PROTOCOL_UPDATED: 'Змінено протокол цін',
  PRICE_PROTOCOL_DELETED: 'Видалено протокол цін',
  RESPONSE_CREATED: 'Додано відповідь на заяву',
  RESPONSE_UPDATED: 'Змінено відповідь на заяву',
  RESPONSE_CANCELLED: 'Скасовано відповідь на заяву',
  RESPONSE_RESTORED: 'Відновлено відповідь на заяву',
  RESPONSE_DELETED: 'Видалено відповідь на заяву',
  TU_CREATED: 'Внесено технічні умови',
  TU_UPDATED: 'Змінено технічні умови',
  TU_CANCELLED: 'Скасовано технічні умови',
  TU_RESTORED: 'Відновлено технічні умови',
  TU_DELETED: 'Видалено технічні умови',
  TU_PAYMENT_CREATED: 'Внесено рахунок за технічні умови',
  TU_PAYMENT_UPDATED: 'Змінено оплату за технічні умови',
  TU_PAYMENT_DELETED: 'Видалено оплату за технічні умови',
  TU_PAYMENT_FORMED: 'Сформовано рахунок за технічні умови',
  CONTRACT_CREATED: 'Додано договір',
  CONTRACT_UPDATED: 'Змінено договір',
  CONTRACT_CANCELLED: 'Анульовано договір',
  CONTRACT_DELETED: 'Видалено договір',
  PROJECT_CREATED: 'Додано проєкт',
  PROJECT_UPDATED: 'Змінено проєкт',
  PROJECT_CANCELLED: 'Скасовано проєкт',
  PROJECT_RESTORED: 'Відновлено проєкт',
  PROJECT_DELETED: 'Видалено проєкт',
  ESTIMATE_CREATED: 'Додано кошторис',
  ESTIMATE_UPDATED: 'Змінено кошторис',
  ESTIMATE_DELETED: 'Видалено кошторис',
  INVOICE_CREATED: 'Додано розрахунок',
  INVOICE_UPDATED: 'Змінено розрахунок',
  INVOICE_CANCELLED: 'Скасовано розрахунок',
  INVOICE_RESTORED: 'Відновлено розрахунок',
  INVOICE_DELETED: 'Видалено розрахунок',
  BILL_CREATED: 'Додано рахунок',
  BILL_UPDATED: 'Змінено рахунок',
  BILL_CANCELLED: 'Скасовано рахунок',
  BILL_RESTORED: 'Відновлено рахунок',
  BILL_DELETED: 'Видалено рахунок',
  BILL_FORMED: 'Сформовано рахунок на оплату',
  AGREEMENT_CREATED: 'Додано додаткову угоду',
  AGREEMENT_UPDATED: 'Змінено додаткову угоду',
  AGREEMENT_CANCELLED: 'Скасовано додаткову угоду',
  AGREEMENT_DELETED: 'Видалено додаткову угоду',
  SUBCONTRACT_CREATED: 'Додано договір субпідряду',
  SUBCONTRACT_UPDATED: 'Змінено договір субпідряду',
  SUBCONTRACT_CANCELLED: 'Скасовано договір субпідряду',
  SUBCONTRACT_RESTORED: 'Відновлено договір субпідряду',
  SUBCONTRACT_DELETED: 'Видалено договір субпідряду',
  INSTALLATION_CREATED: 'Додано монтаж',
  INSTALLATION_UPDATED: 'Змінено монтаж',
  INSTALLATION_CANCELLED: 'Скасовано монтаж',
  INSTALLATION_RESTORED: 'Відновлено монтаж',
  INSTALLATION_DELETED: 'Видалено монтаж',
  TIE_IN_CREATED: 'Додано врізку',
  TIE_IN_UPDATED: 'Змінено врізку',
  TIE_IN_CANCELLED: 'Скасовано врізку',
  TIE_IN_RESTORED: 'Відновлено врізку',
  TIE_IN_DELETED: 'Видалено врізку',
  ACCESS_DENIED: 'Відмовлено в доступі',
};

/** Names of application fields as they appear in the change history. */
export const APPLICATION_FIELD_LABELS: Record<string, string> = {
  customer: 'Замовник',
  customerRepresentative: 'Представник замовника',
  phone: 'Телефон',
  email: 'Email',
  extraPhones: 'Додаткові телефони',
  extraEmails: 'Додаткові email',
  settlement: 'Населений пункт',
  objectAddress: 'Адреса обʼєкта',
  areaType: 'Місцевість',
  submissionMethod: 'Спосіб надання заяви',
  assignment: 'Виконавець',
  gasificationType: 'Вид газифікації',
  // The field was removed in stage 12; older history entries still mention it.
  cadastralNumber: 'Кадастровий номер',
  objectType: 'Тип обʼєкта',
  objectCategory: 'Категорія обʼєкта',
  objectCategoryOther: 'Категорія (уточнення)',
  accountNumber: 'Особовий рахунок / № договору',
  inventoryNumber: 'Інвентарний номер',
  comment: 'Коментар',
  ...RESPONSIBILITY_FIELD_LABELS,
  regDate: 'Дата реєстрації',
  regNumber: 'Номер реєстрації',
  department: 'Управління',
  status: 'Статус',
  annulmentReason: 'Причина анулювання',
};

/** Fields of the TU payment, in the journal and the history. */
export const PAYMENT_FIELD_LABELS: Record<string, string> = {
  invoiceNumber: '№ рахунку',
  invoiceDate: 'дата рахунку',
  amount: 'сума',
  paidDate: 'дата оплати',
  paidAmount: 'фактична оплата',
  actTransferMonth: 'Здача акта',
  invoiceScan: 'скан рахунку',
  receiptScan: 'скан квитанції',
  actScan: 'скан акта',
  contractNumber: '№ договору',
  contractDate: 'дата договору',
  payer: 'платник',
  contractScan: 'скан договору',
  contractDocument: 'договір (DOCX)',
  // «Сформувати рахунок» (2026-12-20).
  issue: 'рахунок на оплату з QR-кодом',
};

/** Fields of the contract, in the journal and the history. */
export const CONTRACT_FIELD_LABELS: Record<string, string> = {
  contractNumber: '№ договору',
  contractDate: 'дата договору',
  department: 'управління',
  customer: 'замовник',
  address: 'адреса обʼєкта',
  signedDate: 'дата укладання',
  representative: 'представник замовника',
  comment: 'коментар',
  // A non-standard connection's contract (2026-12-16).
  customerPerson: 'в особі',
  customerBasis: 'підстава для підписання',
  capacityLocation: 'місце забезпечення потужності',
  connectionLocation: 'точка приєднання обʼєкта',
  meteringLocation: 'прогнозована точка вимірювання',
  projectDeveloper: 'розробник проєкту',
  meterInstaller: 'облаштування ВОГ',
  document: 'документ договору',
  scan: 'скан укладеного договору',
  handoverDate: 'передано замовнику на ознайомлення',
  handoverEmail: 'адреса надсилання договору',
};

/**
 * Fields of the project in the journal and the history; the estimate's ones stay for the entries
 * made before it became a document of its own (2026-11-21).
 */
export const PROJECT_FIELD_LABELS: Record<string, string> = {
  approvalNumber: '№ узгодження',
  approvalDate: 'дата узгодження',
  designOrganization: 'проєктна організація',
  engineer: 'виконавець',
  scan: 'скан проєкту',
  estimateCheckDate: 'дата перевірки кошторису',
  estimateScan: 'скан кошторису',
  estimateImd: 'файл перевірки кошторису (IMD)',
};

/** Fields of the estimate (2026-11-21), in the journal and the history. */
export const ESTIMATE_FIELD_LABELS: Record<string, string> = {
  checkDate: 'дата перевірки',
  amount: 'сума кошторису',
  subcontractAmount: 'сума по кошторису (субпідряд)',
  scan: 'скан кошторису',
  imd: 'файл перевірки (IMD)',
  superseded: 'стан',
};

/** Fields of the invoice for the connection, in the journal and the history. */
export const INVOICE_FIELD_LABELS: Record<string, string> = {
  invoiceNumber: '№ розрахунку',
  agreementNumber: '№ додаткової угоди',
  // The queue whose estimate it is made from (2026-12-13).
  estimateQueue: 'черга (кошторис)',
  invoiceDate: 'дата розрахунку',
  comment: 'коментар',
  works: 'загальна вартість робіт',
  // A standard connection's one sum (2026-12-01).
  amount: 'вартість приєднання',
  // Dropped 2026-11-22: kept for the history.
  scan: 'скан рахунку',
  basis: 'підстава розрахунку',
};

/** The invoice's groups of works (2026-11-21). */
export const INVOICE_WORK_GROUP_LABELS: Record<InvoiceWorkGroup, string> = {
  CONSTRUCTION: 'Будівельно-монтажні роботи',
  TIE_IN: 'Врізання',
  WORK_PLAN: 'ПВР',
  EARTHWORKS: 'Дозволи на земляні роботи',
};

/** Fields of the bill (2026-11-23); its lines come as «line:<key>» and «scan:<key>». */
export const BILL_FIELD_LABELS: Record<string, string> = {
  invoice: 'додаткова угода',
  contract: 'договір',
};

/** Fields of the additional agreement (2026-11-27). */
export const AGREEMENT_FIELD_LABELS: Record<string, string> = {
  contract: 'договір',
  invoice: 'розрахунок',
  agreementNumber: '№ додаткової угоди',
  agreementDate: 'дата додаткової угоди',
  amount: 'вартість приєднання',
  term: 'строк приєднання',
  customerParty: 'в особі',
  customerDetails: 'реквізити замовника',
  // A tripartite agreement's payer (2026-11-29).
  payer: 'платник',
  payerParty: 'платник в особі',
  payerDetails: 'реквізити платника',
  // The operator's signer, a copy of the department's (2026-11-27).
  'signer.person': 'підписант: в особі',
  'signer.basis': 'підписант: на підставі',
  'signer.position': 'підписант: посада',
  'signer.name': 'підписант: підпис',
  'signer.city': 'місто укладання',
};

/** Fields of responses and technical conditions, in the journal and the history. */
/** Fields of the subcontract (2026-12-01). */
export const SUBCONTRACT_FIELD_LABELS: Record<string, string> = {
  // The additional agreement it is made to (2026-12-13).
  agreement: 'додаткова угода',
  contractNumber: '№ договору',
  contractDate: 'дата договору',
  amount: 'сума договору',
  workDays: 'кількість днів на виконання робіт',
  subcontractor: 'субпідрядник',
  scan: 'скан договору',
  estimate: 'кошторис (.imd)',
  estimateScan: 'скан кошторису',
};

/** Fields of the installation (2026-12-02). */
export const INSTALLATION_FIELD_LABELS: Record<string, string> = {
  // The additional agreement it is made to (2026-12-13).
  agreement: 'додаткова угода',
  kind: 'вид монтажу',
  organization: 'монтажна організація',
  transferDate: 'дата передачі проєктної документації',
  supervisor: 'відповідальна особа',
  workDays: 'кількість днів на виконання робіт',
};

/** Fields of the tie-in (2026-12-06). */
export const TIE_IN_FIELD_LABELS: Record<string, string> = {
  organization: 'хто виконує врізання',
  tieInDate: 'дата фактичного врізання',
  scheme: 'скан схеми',
  formN: 'скан форми Н',
  act: 'скан акта надання послуги з приєднання',
};

export const DOCUMENT_FIELD_LABELS: Record<string, string> = {
  outgoingNumber: 'номер',
  responseDate: 'дата',
  engineer: 'інженер',
  // The clarification (2026-12-27).
  documentsReceivedAt: 'дата уточнення',
  clarificationMethod: 'спосіб уточнення',
  incomingNumber: 'вхідний № уточнення',
  clarificationNote: 'зміст уточнення',
  emailSentAt: 'Дата відправки',
  emailSentTo: 'адреса надсилання',
  handedOverAt: 'отримано особисто',
  tuNumber: 'номер',
  preparedDate: 'дата',
  gasFlow: 'потужність',
  connectionType: 'тип приєднання',
  gasPressure: 'тиск',
  connectionPoint: 'точка приєднання',
  customer: 'замовник за ТУ',
  address: 'місце розташування',
  objectName: 'назва',
  functionalPurpose: 'функціональне призначення',
  // Where the capacity is provided, the connection and metering points; the Word document
  // (2026-12-19).
  capacityLocation: 'місце забезпечення потужності',
  objectConnectionPoint: 'точка приєднання обʼєкта',
  meteringPoint: 'прогнозована точка вимірювання',
  document: 'документ (.docx)',
  // What the customer is asked for (2026-12-26).
  description: 'перелік зауважень',
  // Who does what and the comment by the conditions (2026-12-12).
  projectDeveloper: 'розробник проєкту',
  meterInstaller: 'облаштування ВОГ',
  comment: 'коментар',
  // Why it was dated after its term (2026-12-19).
  overdueReason: 'причина прострочення',
  // The work of the price protocol and its price (2026-12-21).
  price: 'вартість за протоколом цін',
  scan: 'скан',
};

/** Values of the technical conditions' enum fields. */
export const TU_VALUE_LABELS: Record<string, Record<string, string>> = {
  connectionType: CONNECTION_TYPE_LABELS,
  gasPressure: GAS_PRESSURE_LABELS,
  connectionPoint: CONNECTION_POINT_LABELS,
  projectDeveloper: RESPONSIBLE_PARTY_LABELS,
  meterInstaller: RESPONSIBLE_PARTY_LABELS,
  kind: INSTALLATION_KIND_LABELS,
  clarificationMethod: CLARIFICATION_METHOD_LABELS,
};

/** The documents in «Історія змін» (with their number after «№»). */
export const HISTORY_DOCUMENT_LABELS: Record<HistoryDocumentKind, string> = {
  RESPONSE: 'Відповідь',
  TECHNICAL_CONDITIONS: 'Технічні умови',
  TU_PAYMENT: 'Рахунок за ТУ',
  CONTRACT: 'Договір',
  PROJECT: 'Проєкт',
  ESTIMATE: 'Кошторис до проєкту',
  INVOICE: 'Розрахунок',
  // «Рахунок до дод. угоди № 2»: the number is the agreement's (2026-11-23).
  BILL: 'Рахунок до дод. угоди',
  AGREEMENT: 'Додаткова угода',
  SUBCONTRACT: 'Договір субпідряду',
  // «Монтаж — Служба врізок та підключень (СВП)»: the organization in place of a number.
  INSTALLATION: 'Монтаж',
  // «Врізка (СВП)» or «Врізка (без врізання)».
  TIE_IN: 'Врізка',
};

/** What was done to a document: added rather than registered. */
export const DOCUMENT_CHANGE_ACTION_LABELS: Record<ApplicationChangeAction, string> = {
  CREATED: 'додано',
  UPDATED: 'змінено',
  ANNULLED: 'анульовано',
  RESTORED: 'відновлено',
  CANCELLED: 'скасовано',
  DELETED: 'видалено',
};

const FIELD_LABELS: Partial<Record<HistoryDocumentKind, Record<string, string>>> = {
  TU_PAYMENT: PAYMENT_FIELD_LABELS,
  CONTRACT: CONTRACT_FIELD_LABELS,
  PROJECT: PROJECT_FIELD_LABELS,
  ESTIMATE: ESTIMATE_FIELD_LABELS,
  INVOICE: INVOICE_FIELD_LABELS,
  BILL: BILL_FIELD_LABELS,
  AGREEMENT: AGREEMENT_FIELD_LABELS,
  SUBCONTRACT: SUBCONTRACT_FIELD_LABELS,
  INSTALLATION: INSTALLATION_FIELD_LABELS,
  TIE_IN: TIE_IN_FIELD_LABELS,
};
const DOCUMENT_SCAN_FIELDS = new Set([
  'scan',
  'invoiceScan',
  'receiptScan',
  'actScan',
  'contractScan',
  'contractDocument',
  'estimateScan',
  'estimateImd',
  'imd',
  'basis',
  // The tie-in's scans (2026-12-06).
  'scheme',
  'formN',
  'act',
]);

/** «line:EARTHWORKS:Дозвіл» → [«line», «EARTHWORKS:Дозвіл»]; no key without «:». */
function splitOnce(field: string): [string, string | null] {
  const at = field.indexOf(':');
  return at < 0 ? [field, null] : [field.slice(0, at), field.slice(at + 1)];
}

/**
 * A changed field of a document in the history: «Номер: 125/01 → 126/01», «Скан: додано».
 * `departmentName`: a contract's department is stored by id.
 */
export function describeDocumentChange(
  kind: HistoryDocumentKind,
  { field, oldValue, newValue }: { field: string; oldValue: unknown; newValue: unknown },
  departmentName?: (id: string) => string,
) {
  const labels = FIELD_LABELS[kind] ?? DOCUMENT_FIELD_LABELS;
  // A bill's line, by its key: «Врізання», «Скан рахунку: Врізання», «Скан квитанції: Врізання».
  const [part, key] = kind === 'BILL' ? splitOnce(field) : [field, null];
  const lineScan = key !== null && (part === 'scan' || part === 'receipt');
  const name =
    key === null
      ? (labels[field] ?? field)
      : lineScan
        ? `${part === 'scan' ? 'скан рахунку' : 'скан квитанції'}: ${billLineName(key)}`
        : // The bill on payment made again with the changes (2026-12-20).
          part === 'issue'
          ? `рахунок на оплату: ${billLineName(key)}`
          : billLineName(key);
  const label = name.charAt(0).toUpperCase() + name.slice(1);
  if (lineScan || DOCUMENT_SCAN_FIELDS.has(part) || (kind === 'CONTRACT' && field === 'document')) {
    // Never a file name: only what happened to the scan.
    return {
      label,
      oldValue: null,
      newValue: !oldValue ? 'додано' : newValue ? 'замінено' : 'видалено',
    };
  }
  const show = (value: unknown) => {
    if (value === null || value === undefined || value === '') return '—';
    const text = String(value);
    if (field === 'department') return departmentName?.(text) || text;
    if (/^\d{4}-\d{2}-\d{2}$/.test(text)) return formatCalendarDate(text);
    if (/^\d{4}-\d{2}$/.test(text)) return formatMonth(text);
    return TU_VALUE_LABELS[field]?.[text] ?? text;
  };
  return { label, oldValue: oldValue === null ? null : show(oldValue), newValue: show(newValue) };
}

/** A stored history value, shown the way people read it ("—" for empty). */
/** `departmentName`: departments live in the database, so their names come from the caller. */
export function formatFieldValue(
  field: string,
  value: unknown,
  departmentName?: (id: string) => string,
): string {
  if (value === null || value === undefined || value === '') return '—';
  // The lists of contacts (2026-11-26): one after another; an emptied list shows as «—».
  if (Array.isArray(value)) {
    if (value.length === 0) return '—';
    return value
      .map((item) => (field === 'extraPhones' ? formatPhone(String(item)) : String(item)))
      .join(', ');
  }
  const text = String(value);
  switch (field) {
    case 'phone':
      return formatPhone(text);
    case 'regDate':
      return formatCalendarDate(text);
    case 'objectType':
      return OBJECT_TYPE_LABELS[text as ObjectType] ?? text;
    case 'projectDeveloper':
    case 'connectionContractor':
    case 'meterInstaller':
    case 'equipmentSupplier':
      return RESPONSIBLE_PARTY_LABELS[text as ResponsibleParty] ?? text;
    case 'department':
      return departmentName?.(text) || text;
    case 'areaType':
      return AREA_TYPE_LABELS[text as AreaType] ?? text;
    case 'submissionMethod':
      return SUBMISSION_METHOD_LABELS[text as SubmissionMethod] ?? text;
    case 'objectCategory':
      return OBJECT_CATEGORY_LABELS[text as ObjectCategory] ?? text;
    case 'gasificationType':
      return GASIFICATION_TYPE_LABELS[text as GasificationType] ?? text;
    case 'status':
      return STATUS_LABELS[text as ApplicationStatus] ?? text;
    // The installation's kind (2026-12-02); other kinds show as they are.
    case 'kind':
      return INSTALLATION_KIND_LABELS[text as InstallationKind] ?? text;
    default:
      return text;
  }
}

export const CALENDAR_DAY_KIND_LABELS: Record<CalendarDayKind, string> = {
  NON_WORKING: 'Неробочий',
  WORKING: 'Робочий',
};
