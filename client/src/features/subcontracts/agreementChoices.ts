import {
  type AgreementDto,
  type EstimateDto,
  type InstallationDto,
  type InvoiceDto,
  kindExcludesSubcontract,
  type SubcontractDto,
} from '@tu-registry/shared';
import { useAgreements } from '@/features/agreements';
import { useEstimates } from '@/features/estimates';
import { useInstallations } from '@/features/installations/queries';
import { useInvoices } from '@/features/invoices';
import { formatCalendarDate } from '@/shared/lib/format';

/**
 * Queues of construction (2026-12-13): a subcontract, or the fitters' external networks, is made
 * to an additional agreement — one per calculation (its ordinary and tripartite agreements differ
 * only by the payer), a subcontractor or own fitters per queue. The subcontract's sum by default
 * is the calculation's queue estimate's «сума по кошторису (субпідряд)».
 */
export type AgreementChoice = {
  /** The calculation the agreement was made from: what the subcontract keeps. */
  invoiceId: string;
  label: string;
  /** From the current estimate of the calculation's queue; none when it has no such sum. */
  subcontractAmount: number | null;
  /** Who has its external networks already: « (є договір субпідряду)»; null when free. */
  takenBy: string | null;
};

/** The calculations whose external networks are someone's already, and whose. */
export function externalNetworksTaken(
  subcontracts: SubcontractDto[],
  installations: InstallationDto[],
  except?: string,
) {
  const taken = new Map<string, string>();
  for (const row of installations) {
    if (
      !row.cancellation &&
      row.id !== except &&
      row.invoiceId &&
      kindExcludesSubcontract(row.kind)
    ) {
      taken.set(row.invoiceId, 'монтаж власними силами');
    }
  }
  for (const row of subcontracts) {
    if (!row.cancellation && row.id !== except && row.invoiceId) {
      taken.set(row.invoiceId, 'є договір субпідряду');
    }
  }
  return taken;
}

const agreementLabel = (agreement: AgreementDto) =>
  `Дод. угода № ${agreement.agreementNumber} від ${formatCalendarDate(agreement.agreementDate)}${
    agreement.kind === 'TRIPARTITE' ? ' (тристороння)' : ''
  }`;

/** The valid calculations with a valid agreement, by the agreement's number. */
export function agreementChoices(
  agreements: AgreementDto[],
  invoices: InvoiceDto[],
  estimates: EstimateDto[],
  taken: Map<string, string>,
): AgreementChoice[] {
  return invoices
    .filter((invoice) => !invoice.cancellation && !invoice.standard)
    .flatMap((invoice) => {
      const valid = agreements
        .filter((row) => row.invoiceId === invoice.id && !row.cancellation)
        // The ordinary one names the pair when there are both.
        .sort((a, b) => (a.kind === 'REGULAR' ? -1 : 0) - (b.kind === 'REGULAR' ? -1 : 0));
      const agreement = valid[0];
      if (!agreement) return [];
      const estimate = estimates.find(
        (row) =>
          row.projectId === invoice.projectId &&
          row.queue === invoice.estimateQueue &&
          !row.superseded,
      );
      return [
        {
          number: agreement.agreementNumber,
          choice: {
            invoiceId: invoice.id,
            label: agreementLabel(agreement),
            subcontractAmount: estimate?.subcontractAmount ?? null,
            takenBy: taken.get(invoice.id) ?? null,
          },
        },
      ];
    })
    .sort((a, b) => a.number - b.number)
    .map(({ choice }) => choice);
}

/**
 * The application's agreements, calculations, estimates and installations, for the choices
 * above; `choices(subcontracts, except)` marks the ones taken by others than `except`.
 */
export function useAgreementSources(applicationId: string) {
  const agreements = useAgreements(applicationId);
  const invoices = useInvoices(applicationId);
  const estimates = useEstimates(applicationId);
  const installations = useInstallations(applicationId);
  const queries = [agreements, invoices, estimates, installations];
  return {
    isPending: queries.some((query) => query.isPending),
    failed: queries.find((query) => query.isError),
    choices: (subcontracts: SubcontractDto[], except?: string) =>
      agreementChoices(
        agreements.data ?? [],
        invoices.data ?? [],
        estimates.data ?? [],
        externalNetworksTaken(subcontracts, installations.data ?? [], except),
      ),
  };
}

/** « (є договір субпідряду)» after a taken agreement's name. */
export const choiceLabel = (choice: AgreementChoice) =>
  choice.takenBy ? `${choice.label} (${choice.takenBy})` : choice.label;

/** Why ＋ is inactive for a connection with agreements; null when a free one is there. */
export function noFreeAgreement(choices: AgreementChoice[]) {
  if (choices.length === 0) {
    return 'Спершу внесіть додаткову угоду: договір субпідряду складається до неї';
  }
  return choices.some((choice) => !choice.takenBy)
    ? null
    : 'Зовнішні мережі кожної додаткової угоди вже доручено: новий договір — до нової угоди';
}
