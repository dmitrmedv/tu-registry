import type { ProcessingStage, RegistryStage } from '../enums';
import type { DeadlineDto } from './calendar';

/** What happened in the processing of an application, in the order it happened. */
export const TIMELINE_EVENT_TYPES = [
  'REGISTERED',
  'RESPONSE',
  'DOCUMENTS_RECEIVED',
  'TECHNICAL_CONDITIONS',
  // The payment for the valid or cancelled TU (agreed 2026-11-19).
  'TU_INVOICE',
  'TU_PAID',
  'TU_ACT_TRANSFERRED',
  // The contract made up, then signed (2026-11-20); an annulled one is struck through.
  'CONTRACT',
  'CONTRACT_SIGNED',
  // The project approved (2026-11-21); a cancelled one is struck through.
  'PROJECT',
  // The invoice for the connection (2026-11-21), with its term from the project's approval.
  'INVOICE',
  // The subcontract (2026-12-01): chronology only, no stage of its own.
  'SUBCONTRACT',
  // The works handed to МД or СВП (2026-12-02), on the day the project documents were.
  'INSTALLATION',
  // The tie-in on the day it was done (2026-12-06).
  'TIE_IN',
] as const;
export type TimelineEventType = (typeof TIMELINE_EVENT_TYPES)[number];

export type TimelineEventDto = {
  type: TimelineEventType;
  date: string;
  /** The registration, response or technical conditions number; none for documents received. */
  number: string | null;
  /** Who registered it, or the engineer of the document. */
  person: string | null;
  /** The response or technical conditions it belongs to (their scan opens through it). */
  documentId: string | null;
  scanName: string | null;
  /** Working days from the registration date (not counted) to this event. */
  workingDays: number;
  /** The term for this kind of document, if it has one. */
  norm: number | null;
  /** Working days past the term; 0 when within it or without one. */
  overdueBy: number;
  /** For technical conditions after the documents came: working days since they came. */
  sinceDocumentsReceived: number | null;
  /** A cancelled document stays where it was, struck through. */
  cancelled: boolean;
  /** An event known by its month only ("YYYY-MM"): the act handed to accounting. */
  month: string | null;
  /** A response or TU dated after its term: why (2026-12-19). */
  overdueReason: string | null;
};

/** The contract, with the invoice for the TU, ready for the customer to read (2026-12-27). */
export type HandoverDto = {
  contractId: string;
  contractVersion: number;
  /** False for a standard connection: it has no invoice for the TU. */
  withInvoice: boolean;
  /** Not handed over before the documents were made. */
  earliest: string;
  /** When it was handed over; null — not yet. */
  date: string | null;
  /** The address it was sent to; null when received in person. */
  email: string | null;
};

export type ProcessingDto = {
  stage: ProcessingStage;
  /**
   * The state shown in the card's title (2026-12-26), by the registry's rule: the ВТВ's status
   * before the TU, then the furthest stage. An annulled application is told by its own status.
   */
  status: Exclude<RegistryStage, 'ANNULLED'>;
  deadlines: {
    /** False for applications registered before deadlines were tracked: no warnings. */
    tracked: boolean;
    /** None once technical conditions came without any response: no response was needed. */
    response: DeadlineDto | null;
    tu: DeadlineDto;
  };
  /** Null when nothing waits: not ready yet, or the contract is concluded. */
  handover: HandoverDto | null;
  events: TimelineEventDto[];
};
