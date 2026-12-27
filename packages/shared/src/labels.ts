import type {
  AgreementKind,
  AreaType,
  ClarificationMethod,
  SubmissionMethod,
  ConnectionPoint,
  ConnectionType,
  GasificationType,
  GasPressure,
  InstallationKind,
  ObjectCategory,
  ObjectType,
  ProcessingStage,
  ResponsibilityField,
  ResponsibleParty,
  PreTuStatus,
  RegistryStage,
} from './enums';

// Names of enum values as people read them. Shared: the client shows them and the server
// sorts the registry by them (alphabetical order of the names, not of the codes).

export const OBJECT_TYPE_LABELS: Record<ObjectType, string> = {
  DOMESTIC: 'Побутовий',
  NON_DOMESTIC: 'Непобутовий',
};

export const OBJECT_CATEGORY_LABELS: Record<ObjectCategory, string> = {
  LAND_PLOT: 'Земельна ділянка',
  RESIDENTIAL_HOUSE: 'Житловий будинок',
  APARTMENT: 'Квартира',
  NON_RESIDENTIAL: 'Нежитлове приміщення',
  BIOGAS_PRODUCER: 'Виробник біогазу',
  OTHER: 'Інше',
};

export const RESPONSIBLE_PARTY_LABELS: Record<ResponsibleParty, string> = {
  CUSTOMER: 'Замовник',
  GRM_OPERATOR: 'Оператор ГРМ',
};

/**
 * The four parts of the connection, as the form, the card and the history name them: the short
 * names of the form's mock-up (2026-12-11; ВОГ — вузол обліку газу).
 */
export const RESPONSIBILITY_FIELD_LABELS: Record<ResponsibilityField, string> = {
  projectDeveloper: 'Розробник проєкту',
  connectionContractor: 'Виконавець робіт',
  meterInstaller: 'Облаштування ВОГ',
  equipmentSupplier: 'Поставка обладнання',
};

export const SUBMISSION_METHOD_LABELS: Record<SubmissionMethod, string> = {
  IN_PERSON: 'Особисто',
  SERVICE: 'Через сервіс',
};

export const CLARIFICATION_METHOD_LABELS: Record<ClarificationMethod, string> = {
  LETTER: 'Лист',
  ORAL: 'Усно',
};

export const AREA_TYPE_LABELS: Record<AreaType, string> = {
  URBAN: 'Міська',
  RURAL: 'Сільська',
};

export const GASIFICATION_TYPE_LABELS: Record<GasificationType, string> = {
  NEW: 'Нова газифікація',
  RECONSTRUCTION: 'Реконструкція',
};

export const PROCESSING_STAGE_LABELS: Record<ProcessingStage, string> = {
  REGISTERED: 'Зареєстрована',
  IN_PROGRESS: 'На опрацюванні',
  RESPONDED: 'Відповідь надана',
  TU_PREPARED: 'ТУ підготовлені',
  CONTRACT_SIGNED: 'Договір укладено',
  PROJECT_APPROVED: 'Проєкт узгоджено',
  BILL_ISSUED: 'Рахунок виставлено',
  PAID: 'Сплачено',
  INSTALLATION: 'Передано на монтаж',
  TIED_IN: 'Врізку виконано',
};

export const INSTALLATION_KIND_LABELS: Record<InstallationKind, string> = {
  EXTERNAL: 'Зовнішні мережі',
  INTERNAL: 'Внутрішні мережі',
  RECONSTRUCTION: 'Реконструкція',
};

export const PRE_TU_STATUS_LABELS: Record<PreTuStatus, string> = {
  UNASSIGNED: 'Не розписано',
  IN_WORK: 'В роботі',
  AGREEMENT: 'На узгодженні',
  OVERDUE: 'Прострочено',
  CLARIFICATION: 'Уточнення даних',
};

/**
 * The registry's «Стан»: an annulled application shows as annulled, whatever its stage; before
 * the TU — the ВТВ's status, as on the dashboard (2026-12-20).
 */
export const REGISTRY_STAGE_LABELS: Record<RegistryStage, string> = {
  ...PRE_TU_STATUS_LABELS,
  TU_PREPARED: PROCESSING_STAGE_LABELS.TU_PREPARED,
  CONTRACT_SIGNED: PROCESSING_STAGE_LABELS.CONTRACT_SIGNED,
  PROJECT_APPROVED: PROCESSING_STAGE_LABELS.PROJECT_APPROVED,
  BILL_ISSUED: PROCESSING_STAGE_LABELS.BILL_ISSUED,
  PAID: PROCESSING_STAGE_LABELS.PAID,
  INSTALLATION: PROCESSING_STAGE_LABELS.INSTALLATION,
  TIED_IN: PROCESSING_STAGE_LABELS.TIED_IN,
  ANNULLED: 'Анульована',
};

export const CONNECTION_TYPE_LABELS: Record<ConnectionType, string> = {
  STANDARD: 'Стандартне',
  NON_STANDARD: 'Нестандартне',
  NON_STANDARD_CAPACITY: 'Нестандартне (збільшення потужності)',
  RECONSTRUCTION: 'Реконструкція',
};

/** The connection as the card's header names it (mock-up of 2026-11-20). */
export const CONNECTION_TYPE_TITLES: Record<ConnectionType, string> = {
  STANDARD: 'Стандартне приєднання',
  NON_STANDARD: 'Нестандартне приєднання',
  NON_STANDARD_CAPACITY: 'Нестандартне приєднання (збільшення потужності)',
  RECONSTRUCTION: 'Реконструкція',
};

export const GAS_PRESSURE_LABELS: Record<GasPressure, string> = {
  LOW: 'Низький',
  MEDIUM: 'Середній',
  HIGH: 'Високий',
};

export const CONNECTION_POINT_LABELS: Record<ConnectionPoint, string> = {
  ABOVE_GROUND: 'Надземний газопровід',
  UNDERGROUND: 'Підземний газопровід',
};

const ukrainian = new Intl.Collator('uk');

/** The codes of an enum ordered by their names, e.g. for sorting a column alphabetically. */
export function codesByLabel<Code extends string>(labels: Record<Code, string>): Code[] {
  return (Object.keys(labels) as Code[]).sort((a, b) => ukrainian.compare(labels[a], labels[b]));
}

/** The additional agreement's kind (2026-11-29). */
export const AGREEMENT_KIND_LABELS: Record<AgreementKind, string> = {
  REGULAR: 'Звичайна',
  TRIPARTITE: 'Тристороння',
};
