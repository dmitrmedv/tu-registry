import { z } from 'zod';
import { PRE_TU_STATUSES, type ProcessingStage } from '../enums';
import type { DeadlineDto } from './calendar';

/**
 * Warnings before the end of the TU's term (decision 104, stage 5, 2026-12-19): 5, 2 and 1
 * working days left. Shown in the app — on «Трекери», by its link and in the card — from the
 * first threshold until the TU is entered, at the level reached; none while paused.
 */
export const TU_WARNING_DAYS = [5, 2, 1] as const;
export type TuWarningLevel = (typeof TU_WARNING_DAYS)[number];

/** «Строк спливає»: this many working days left or fewer, the clock running (2026-12-19). */
export const DUE_SOON_DAYS = TU_WARNING_DAYS[0];

/**
 * The threshold reached by an awaited TU: 5 for 5–3 days left, 2 for 2, 1 for 1 and the last
 * day (0). Null when done, paused, overdue (shown as such) or further off.
 */
export function tuWarningLevel(
  tu: Pick<DeadlineDto, 'done' | 'paused' | 'remaining'>,
): TuWarningLevel | null {
  if (tu.done || tu.paused || tu.remaining < 0) return null;
  return [...TU_WARNING_DAYS].reverse().find((days) => tu.remaining <= days) ?? null;
}

/** An application waiting for its TU, with the TU's clock (decision 104, stage 4). */
export type WorkloadItemDto = {
  id: string;
  regNumber: string;
  regDate: string;
  department: string;
  customer: string;
  stage: ProcessingStage;
  assigneeName: string | null;
  tu: DeadlineDto;
  /** The warning threshold reached (tuWarningLevel). */
  warning: TuWarningLevel | null;
};

export type WorkloadCountsDto = {
  /** Active, registered while deadlines are tracked, without a valid TU. */
  inWork: number;
  /** Of those, no engineer assigned. */
  unassigned: number;
  /** The TU clock waits for the customer's documents. */
  paused: number;
  /** Past the TU's term, the clock running. */
  overdue: number;
  /** DUE_SOON_DAYS working days left or fewer, not overdue, not paused. */
  dueSoon: number;
  /** Valid TU dated this month (Kyiv). */
  preparedThisMonth: number;
};

/**
 * The trackers of the ВТВ (2026-12-19), computed on read by the current calendar: for an
 * engineer — the applications assigned to them; for the head of the ВТВ and admins — every
 * department, by engineer; for a registrar — their department.
 */
export type WorkloadDto = {
  counts: WorkloadCountsDto;
  byEngineer: ({ engineerId: string | null; engineerName: string | null } & WorkloadCountsDto)[];
  /** In work, the most urgent first: overdue, then by days left; paused last. */
  items: WorkloadItemDto[];
};

/**
 * The state of an application on the head of the ВТВ's dashboard (2026-12-19): «Не розписано» —
 * no TU and no engineer; «В роботі» — an engineer assigned, the clock running; «Уточнення
 * даних» — a response given, the customer's documents awaited (the clock paused, assigned or
 * not); «Прострочено» — past the term, the clock running, assigned or not (asked 2026-12-19);
 * «На узгодженні» — the TU added, without a number yet: agreed by another engineer (2026-12-20);
 * «Підготовлені» — the TU issued.
 */
export const VTV_BOARD_STATUSES = [...PRE_TU_STATUSES, 'PREPARED'] as const;
export type VtvBoardStatus = (typeof VTV_BOARD_STATUSES)[number];

export const vtvBoardQuerySchema = z.object({
  /** The year whose prepared TU are listed (Kyiv's current one by default). */
  year: z.coerce.number().int().min(2000).max(2100).optional(),
});
export type VtvBoardQuery = z.input<typeof vtvBoardQuerySchema>;

export type VtvBoardRowDto = {
  id: string;
  regNumber: string;
  regDate: string;
  department: string;
  customer: string;
  /** The settlement (older records) and the object's address, as in the card. */
  address: string;
  version: number;
  assignment: { engineerId: string; engineerName: string } | null;
  status: VtvBoardStatus;
  /**
   * The TU's clock: to today while awaited; once prepared, to the TU's date (`done`), how many
   * working days it took (2026-12-19).
   */
  tu: DeadlineDto | null;
  tuDate: string | null;
};

/**
 * The head of the ВТВ's home page (2026-12-19): the trackers' counts and every application in
 * the ВТВ's work, with the TU prepared in `year`. Annulled ones and those registered before
 * deadlines were tracked are left out.
 */
export type VtvBoardDto = {
  year: number;
  /** «всього» (2026-12-20): the applications registered in `year`, not annulled, in scope. */
  total: number;
  counts: WorkloadCountsDto;
  rows: VtvBoardRowDto[];
};
