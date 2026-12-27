// Enums are declared as const tuples so the same source feeds TypeScript types,
// Zod schemas (z.enum(ROLES)) and Mongoose schema `enum` validators.

/**
 * USER registers applications of their department; VTV_HEAD (начальник ВТВ) sees every
 * department and assigns the engineers; ENGINEER prepares technical conditions and responses
 * (2026-12-19, decision 104); ADMIN does everything.
 */
export const ROLES = ['USER', 'VTV_HEAD', 'ENGINEER', 'ADMIN'] as const;
export type Role = (typeof ROLES)[number];

/** Applications of every department: an admin and the head of the ВТВ (2026-12-19). */
export const seesAllDepartments = (role: Role) => role === 'ADMIN' || role === 'VTV_HEAD';

/** Who chooses an application's engineer (2026-12-19). */
export const canAssignEngineers = (role: Role) => role === 'ADMIN' || role === 'VTV_HEAD';

/**
 * Who gives a response (2026-12-26): the engineer the application is assigned to — an engineer
 * sees no others — and the head of the ВТВ or an admin, who alone may give one past its term;
 * never a registrar, who still marks how it was delivered and enters what the customer clarified.
 */
export const canCreateResponses = (role: Role) => role !== 'USER';

/**
 * Who marks how a response reached the customer (2026-12-27): the registrar tells the customer
 * about it, so never an engineer.
 */
export const marksResponseDelivery = (role: Role) => role !== 'ENGINEER';

/**
 * Who registers applications and so edits and annuls them, sees «Фактично внесено» (2026-12-19):
 * registrars and admins; never the ВТВ's engineers or head.
 */
export const canRegisterApplications = (role: Role) => role === 'USER' || role === 'ADMIN';

/**
 * Who enters, makes and deletes the invoice for technical conditions (2026-12-22): registrars and
 * admins; never the ВТВ's engineers or head.
 */
export const entersTuInvoices = (role: Role) => role === 'USER' || role === 'ADMIN';

/** Who sets the price of technical conditions (2026-12-22): the ВТВ and admins, not registrars. */
export const setsTuPrice = (role: Role) => role !== 'USER';

export const OBJECT_TYPES = ['DOMESTIC', 'NON_DOMESTIC'] as const;
export type ObjectType = (typeof OBJECT_TYPES)[number];

/** Urban or rural locality of the object. */
export const AREA_TYPES = ['URBAN', 'RURAL'] as const;
export type AreaType = (typeof AREA_TYPES)[number];

/** How the application came in: in person or through the online service (2026-12-17). */
export const SUBMISSION_METHODS = ['IN_PERSON', 'SERVICE'] as const;
export type SubmissionMethod = (typeof SUBMISSION_METHODS)[number];

/** How the customer clarified the data a response asked for (2026-12-27). */
export const CLARIFICATION_METHODS = ['LETTER', 'ORAL'] as const;
export type ClarificationMethod = (typeof CLARIFICATION_METHODS)[number];

/** New gasification, or reconstruction of a connection that exists (agreed 2026-11-18). */
export const GASIFICATION_TYPES = ['NEW', 'RECONSTRUCTION'] as const;
export type GasificationType = (typeof GASIFICATION_TYPES)[number];

/** What is being connected. `OTHER` comes with the user's own wording (objectCategoryOther). */
export const OBJECT_CATEGORIES = [
  'LAND_PLOT',
  'RESIDENTIAL_HOUSE',
  'APARTMENT',
  'NON_RESIDENTIAL',
  'BIOGAS_PRODUCER',
  'OTHER',
] as const;
export type ObjectCategory = (typeof OBJECT_CATEGORIES)[number];

/**
 * Who takes on a part of the connection (2026-12-11): the customer or the gas distribution
 * system operator. Asked for four parts, see `RESPONSIBILITY_FIELDS`.
 */
export const RESPONSIBLE_PARTIES = ['CUSTOMER', 'GRM_OPERATOR'] as const;
export type ResponsibleParty = (typeof RESPONSIBLE_PARTIES)[number];

/** The parts of the connection whose doer the application names (2026-12-11). */
export const RESPONSIBILITY_FIELDS = [
  'projectDeveloper',
  'connectionContractor',
  'meterInstaller',
  'equipmentSupplier',
] as const;
export type ResponsibilityField = (typeof RESPONSIBILITY_FIELDS)[number];

export const REGISTRATION_MODES = ['AUTO', 'MANUAL'] as const;
export type RegistrationMode = (typeof REGISTRATION_MODES)[number];

export const APPLICATION_STATUSES = ['ACTIVE', 'ANNULLED'] as const;
export type ApplicationStatus = (typeof APPLICATION_STATUSES)[number];

/** CANCELLED and DELETED: of the application's documents (an application is annulled). */
export const APPLICATION_CHANGE_ACTIONS = [
  'CREATED',
  'UPDATED',
  'ANNULLED',
  'RESTORED',
  'CANCELLED',
  'DELETED',
] as const;
export type ApplicationChangeAction = (typeof APPLICATION_CHANGE_ACTIONS)[number];

/**
 * The documents whose changes the application's «Історія змін» shows besides its own fields
 * (agreed 2026-11-19). A new module of the card adds its kind here.
 */
export const HISTORY_DOCUMENT_KINDS = [
  'RESPONSE',
  'TECHNICAL_CONDITIONS',
  'TU_PAYMENT',
  'CONTRACT',
  'PROJECT',
  'ESTIMATE',
  'INVOICE',
  'BILL',
  'AGREEMENT',
  'SUBCONTRACT',
  'INSTALLATION',
  'TIE_IN',
] as const;
export type HistoryDocumentKind = (typeof HISTORY_DOCUMENT_KINDS)[number];

/**
 * Where the processing of an application stands (stage 17.5), derived from its documents.
 * Annulment is the application's own `status`, shown instead of this. New stages go here.
 */
/**
 * After the TU (2026-11-26): the contract, the project, the bill and its payment — each stage
 * the furthest document in force reached.
 */
export const PROCESSING_STAGES = [
  'REGISTERED',
  'IN_PROGRESS',
  'RESPONDED',
  'TU_PREPARED',
  'CONTRACT_SIGNED',
  'PROJECT_APPROVED',
  'BILL_ISSUED',
  'PAID',
  // The works handed to Odesagaz's own fitters (2026-12-02): the installation in force.
  'INSTALLATION',
  // The tie-in done (2026-12-06): a valid tie-in with its date.
  'TIED_IN',
] as const;
export type ProcessingStage = (typeof PROCESSING_STAGES)[number];

/** Before the TU: the application is in the ВТВ's work. */
export const TU_PENDING_STAGES = [
  'REGISTERED',
  'IN_PROGRESS',
  'RESPONDED',
] as const satisfies readonly ProcessingStage[];
/** From the TU on: the furthest document in force. */
export const AFTER_TU_STAGES = [
  'TU_PREPARED',
  'CONTRACT_SIGNED',
  'PROJECT_APPROVED',
  'BILL_ISSUED',
  'PAID',
  'INSTALLATION',
  'TIED_IN',
] as const satisfies readonly ProcessingStage[];

/**
 * Where an application in the ВТВ's work stands (2026-12-19/20), as the dashboard and the
 * registry show it: counted now by the TU clock, never stored. «Не розписано» — no engineer;
 * «В роботі» — an engineer assigned; «На узгодженні» — the TU added, no number yet;
 * «Прострочено» — past the term, the clock running; «Уточнення даних» — a response given, the
 * customer's documents awaited (the clock paused).
 */
export const PRE_TU_STATUSES = [
  'UNASSIGNED',
  'IN_WORK',
  'AGREEMENT',
  'OVERDUE',
  'CLARIFICATION',
] as const;
export type PreTuStatus = (typeof PRE_TU_STATUSES)[number];

/** The registry's «Стан» (2026-12-20): the ВТВ's statuses before the TU, then the stages. */
export const REGISTRY_STAGES = [...PRE_TU_STATUSES, ...AFTER_TU_STAGES, 'ANNULLED'] as const;
export type RegistryStage = (typeof REGISTRY_STAGES)[number];

/**
 * «Монтаж»: which networks Odesagaz's own fitters build (2026-12-02) — the external or the
 * internal ones; a reconstruction is a kind of its own, with no choice.
 */
export const INSTALLATION_KINDS = ['EXTERNAL', 'INTERNAL', 'RECONSTRUCTION'] as const;
export type InstallationKind = (typeof INSTALLATION_KINDS)[number];

/** Technical conditions (stage 17.4): how the object is connected. */
export const CONNECTION_TYPES = [
  'STANDARD',
  'NON_STANDARD',
  'NON_STANDARD_CAPACITY',
  'RECONSTRUCTION',
] as const;
export type ConnectionType = (typeof CONNECTION_TYPES)[number];

/**
 * The additional agreement's kind, chosen before it is made (2026-11-29): an ordinary one, or a
 * tripartite one, when the customer has a third party pay for the connection.
 */
export const AGREEMENT_KINDS = ['REGULAR', 'TRIPARTITE'] as const;
export type AgreementKind = (typeof AGREEMENT_KINDS)[number];

export const GAS_PRESSURES = ['LOW', 'MEDIUM', 'HIGH'] as const;
export type GasPressure = (typeof GAS_PRESSURES)[number];

export const CONNECTION_POINTS = ['ABOVE_GROUND', 'UNDERGROUND'] as const;
export type ConnectionPoint = (typeof CONNECTION_POINTS)[number];

/** A calendar exception: a weekday off, or a Saturday/Sunday worked (stage 17.2). */
export const CALENDAR_DAY_KINDS = ['NON_WORKING', 'WORKING'] as const;
export type CalendarDayKind = (typeof CALENDAR_DAY_KINDS)[number];

export const AUDIT_ACTIONS = [
  'LOGIN_SUCCESS',
  'LOGIN_FAILED',
  'LOGOUT',
  'PASSWORD_CHANGED',
  'USER_CREATED',
  'USER_UPDATED',
  'USER_DEACTIVATED',
  'PASSWORD_RESET',
  'SESSION_REUSE_DETECTED',
  'APPLICATION_CREATED',
  'APPLICATION_MANUAL_CREATED',
  'REG_NUMBER_CHANGED',
  'REG_DATE_CHANGED',
  'APPLICATION_ANNULLED',
  'APPLICATION_ASSIGNED',
  'APPLICATION_RESTORED',
  'APPLICATION_DELETED',
  'DEPARTMENT_CREATED',
  'DEPARTMENT_UPDATED',
  'DEPARTMENT_ARCHIVED',
  'DEPARTMENT_RESTORED',
  'DEPARTMENT_DELETED',
  'ENGINEER_CREATED',
  'ENGINEER_UPDATED',
  'ENGINEER_DEACTIVATED',
  'SUBCONTRACTOR_CREATED',
  'SUBCONTRACTOR_UPDATED',
  'SUBCONTRACTOR_DEACTIVATED',
  'DESIGN_ORGANIZATION_CREATED',
  'DESIGN_ORGANIZATION_UPDATED',
  'SIGNER_CREATED',
  'SIGNER_UPDATED',
  'SIGNER_DEACTIVATED',
  'SUPERVISOR_CREATED',
  'SUPERVISOR_UPDATED',
  'SUPERVISOR_DEACTIVATED',
  'INSTALLATION_ORGANIZATION_CREATED',
  'INSTALLATION_ORGANIZATION_UPDATED',
  'INSTALLATION_ORGANIZATION_DEACTIVATED',
  'CALENDAR_DAY_CREATED',
  'CALENDAR_DAY_UPDATED',
  'CALENDAR_DAY_DELETED',
  'SUPPLIER_UPDATED',
  'PRICE_PROTOCOL_CREATED',
  'PRICE_PROTOCOL_UPDATED',
  'PRICE_PROTOCOL_DELETED',
  'RESPONSE_CREATED',
  'RESPONSE_UPDATED',
  'RESPONSE_CANCELLED',
  'RESPONSE_RESTORED',
  'RESPONSE_DELETED',
  'TU_CREATED',
  'TU_UPDATED',
  'TU_CANCELLED',
  'TU_RESTORED',
  'TU_DELETED',
  'TU_PAYMENT_CREATED',
  'TU_PAYMENT_UPDATED',
  'TU_PAYMENT_DELETED',
  'TU_PAYMENT_FORMED',
  'CONTRACT_CREATED',
  'CONTRACT_UPDATED',
  'CONTRACT_CANCELLED',
  'CONTRACT_DELETED',
  'PROJECT_CREATED',
  'PROJECT_UPDATED',
  'PROJECT_CANCELLED',
  'PROJECT_RESTORED',
  'PROJECT_DELETED',
  'ESTIMATE_CREATED',
  'ESTIMATE_UPDATED',
  'ESTIMATE_DELETED',
  'INVOICE_CREATED',
  'INVOICE_UPDATED',
  'INVOICE_CANCELLED',
  'INVOICE_RESTORED',
  'INVOICE_DELETED',
  'BILL_CREATED',
  'BILL_UPDATED',
  'BILL_CANCELLED',
  'BILL_RESTORED',
  'BILL_DELETED',
  'BILL_FORMED',
  'AGREEMENT_CREATED',
  'AGREEMENT_UPDATED',
  'AGREEMENT_CANCELLED',
  'AGREEMENT_DELETED',
  'SUBCONTRACT_CREATED',
  'SUBCONTRACT_UPDATED',
  'SUBCONTRACT_CANCELLED',
  'SUBCONTRACT_RESTORED',
  'SUBCONTRACT_DELETED',
  'INSTALLATION_CREATED',
  'INSTALLATION_UPDATED',
  'INSTALLATION_CANCELLED',
  'INSTALLATION_RESTORED',
  'INSTALLATION_DELETED',
  'TIE_IN_CREATED',
  'TIE_IN_UPDATED',
  'TIE_IN_CANCELLED',
  'TIE_IN_RESTORED',
  'TIE_IN_DELETED',
  'ACCESS_DENIED',
] as const;
export type AuditAction = (typeof AUDIT_ACTIONS)[number];
