import {
  AFTER_TU_STAGES,
  type ProcessingDto,
  RESPONSE_DEADLINE_DAYS,
  type TimelineEventDto,
  type TimelineEventType,
  TU_DEADLINE_DAYS,
  INVOICE_DEADLINE_DAYS,
  invoiceTermApplies,
} from '@tu-registry/shared';
import { fromIsoDate, kyivToday, toIsoDate } from '../../utils/kyivDate';
import type { Actor } from '../applications/application.access';
import { loadApplication } from '../applications/application.edit.service';
import { loadExceptions } from '../calendar/calendar.service';
import {
  countWorkingDays,
  countWorkingDaysInclusive,
  deadline,
  clockPauses,
  tuClock,
} from '../calendar/workingDays';
import { regNumberOf } from '../documents/document.rules';
import { ApplicationResponse } from '../responses/response.model';
import type { ResponseRecord } from '../responses/response.service';
import { Contract } from '../contracts/contract.model';
import type { ContractRecord } from '../contracts/contract.dto';
import { Invoice } from '../invoices/invoice.model';
import type { InvoiceRecord } from '../invoices/invoice.service';
import { Project } from '../projects/project.model';
import { Installation } from '../installations/installation.model';
import type { InstallationRecord } from '../installations/installation.service';
import { TieIn } from '../tieIns/tieIn.model';
import type { TieInRecord } from '../tieIns/tieIn.service';
import { Subcontract } from '../subcontracts/subcontract.model';
import type { SubcontractRecord } from '../subcontracts/subcontract.service';
import type { ProjectRecord } from '../projects/project.service';
import { TechnicalConditions } from '../technicalConditions/technicalConditions.model';
import type { TechnicalConditionsRecord } from '../technicalConditions/technicalConditions.service';
import type { TuPaymentRecord } from '../tuPayments/tuPayment.dto';
import { TuPayment } from '../tuPayments/tuPayment.model';
import { findUserSummaries } from '../users/user.service';
import { deadlinesTracked } from './deadlinesTracked';
import { handoverState } from './handover';
import { preTuStatusOf } from './preTuStatus';
import { byResponseOrder, stageOf } from './processing.summary';

function actTransferPlace(payment: TuPaymentRecord) {
  const monthStart = fromIsoDate(`${payment.actTransferMonth}-01`);
  return payment.paidDate && payment.paidDate > monthStart ? payment.paidDate : monthStart;
}

/** Events of one day: registration, then responses, the documents they asked for, then TU. */
const TYPE_ORDER: Record<TimelineEventType, number> = {
  REGISTERED: 0,
  RESPONSE: 1,
  DOCUMENTS_RECEIVED: 2,
  TECHNICAL_CONDITIONS: 3,
  TU_INVOICE: 4,
  TU_PAID: 5,
  TU_ACT_TRANSFERRED: 6,
  CONTRACT: 7,
  CONTRACT_SIGNED: 8,
  PROJECT: 9,
  INVOICE: 10,
  SUBCONTRACT: 11,
  INSTALLATION: 12,
  TIE_IN: 13,
};

/**
 * The processing of a visible application: its stage, its deadlines and the timeline of what
 * happened. Every number is computed here, by the current calendar, so all users see the same.
 */
export async function getProcessing(applicationId: string, actor: Actor): Promise<ProcessingDto> {
  const app = await loadApplication(applicationId, actor);
  const regDate = toIsoDate(app.regDate);
  const [
    responses,
    tus,
    payments,
    contracts,
    projects,
    invoices,
    subcontracts,
    installations,
    tieIns,
    exceptions,
    regNumber,
    names,
  ] = await Promise.all([
    ApplicationResponse.find({ applicationId: app._id }).lean<ResponseRecord[]>(),
    TechnicalConditions.find({ applicationId: app._id }).lean<TechnicalConditionsRecord[]>(),
    TuPayment.find({ applicationId: app._id }).lean<TuPaymentRecord[]>(),
    Contract.find({ applicationId: app._id }).lean<ContractRecord[]>(),
    Project.find({ applicationId: app._id }).lean<ProjectRecord[]>(),
    Invoice.find({ applicationId: app._id }).lean<InvoiceRecord[]>(),
    Subcontract.find({ applicationId: app._id }).lean<SubcontractRecord[]>(),
    Installation.find({ applicationId: app._id }).lean<InstallationRecord[]>(),
    TieIn.find({ applicationId: app._id }).lean<TieInRecord[]>(),
    loadExceptions(regDate),
    regNumberOf(app),
    findUserSummaries([String(app.createdBy)]),
  ]);
  const days = (date: Date) => countWorkingDays(regDate, toIsoDate(date), exceptions);
  const inForce = responses.filter((r) => !r.cancellation).sort(byResponseOrder);
  // Prepared once dated (2026-12-19): an undated set neither stops the term nor shows a date.
  const validTu = tus.find((tu) => !tu.cancellation && tu.preparedDate) ?? null;
  const today = kyivToday().iso;

  const event = (
    type: TimelineEventType,
    date: Date,
    fields: Partial<TimelineEventDto> & { createdAt: Date },
  ) => {
    const { createdAt, ...rest } = fields;
    return {
      createdAt,
      dto: {
        type,
        date: toIsoDate(date),
        number: null,
        person: null,
        documentId: null,
        scanName: null,
        workingDays: days(date),
        norm: null,
        overdueBy: 0,
        sinceDocumentsReceived: null,
        cancelled: false,
        month: null,
        overdueReason: null,
        ...rest,
      } satisfies TimelineEventDto,
    };
  };
  const withNorm = (date: Date, norm: number) => ({
    norm,
    overdueBy: Math.max(0, days(date) - norm),
  });
  // The last time documents came before `date`, among responses in force.
  const documentsCameBefore = (date: Date) =>
    inForce
      .map((r) => r.documentsReceivedAt)
      .filter((received): received is Date => !!received && received <= date)
      .sort((a, b) => a.getTime() - b.getTime())
      .at(-1);

  // The TU clock by the responses in force (2026-12-19), to a date or to today.
  const clockAt = (doneOn: string | null) =>
    tuClock(
      { regDate, responses: clockPauses(inForce), doneOn, norm: TU_DEADLINE_DAYS, today },
      exceptions,
    );

  const events = [
    event('REGISTERED', app.regDate, {
      number: regNumber,
      person: names.get(String(app.createdBy))?.fullName ?? null,
      createdAt: app.get('createdAt') as Date,
    }),
    ...responses.flatMap((r) => [
      event('RESPONSE', r.responseDate, {
        number: r.outgoingNumber,
        person: r.engineerName,
        documentId: String(r._id),
        scanName: r.scan?.name ?? null,
        cancelled: !!r.cancellation,
        createdAt: r.createdAt,
        ...withNorm(r.responseDate, RESPONSE_DEADLINE_DAYS),
        overdueReason: r.overdueReason ?? null,
      }),
      ...(r.documentsReceivedAt
        ? [
            event('DOCUMENTS_RECEIVED', r.documentsReceivedAt, {
              // The letter's (2026-12-27).
              number: r.incomingNumber ?? null,
              documentId: String(r._id),
              cancelled: !!r.cancellation,
              createdAt: r.createdAt,
            }),
          ]
        : []),
    ]),
    ...tus.flatMap((tu) => {
      if (!tu.preparedDate) return [];
      const preparedDate = tu.preparedDate;
      const received = documentsCameBefore(preparedDate);
      return event('TECHNICAL_CONDITIONS', preparedDate, {
        number: tu.tuNumber,
        person: tu.engineerName,
        documentId: String(tu._id),
        scanName: tu.scan?.name ?? null,
        cancelled: !!tu.cancellation,
        createdAt: tu.createdAt,
        sinceDocumentsReceived: received
          ? countWorkingDays(toIsoDate(received), toIsoDate(preparedDate), exceptions)
          : null,
        // The TU's term stops while a response waits for documents (2026-12-19).
        norm: TU_DEADLINE_DAYS,
        overdueBy: clockAt(toIsoDate(preparedDate)).overdueBy,
        overdueReason: tu.overdueReason ?? null,
      });
    }),
    // The payment's steps follow its technical conditions, struck through with them.
    ...payments.flatMap((payment) => {
      const tu = tus.find((row) => row._id.equals(payment.technicalConditionsId));
      const common = {
        documentId: String(payment.technicalConditionsId),
        cancelled: !!tu?.cancellation,
        createdAt: payment.createdAt,
      };
      return [
        event('TU_INVOICE', payment.invoiceDate, {
          ...common,
          number: payment.invoiceNumber,
          scanName: payment.invoiceScan?.name ?? null,
        }),
        ...(payment.paidDate
          ? [
              event('TU_PAID', payment.paidDate, {
                ...common,
                scanName: payment.receiptScan?.name ?? null,
              }),
            ]
          : []),
        ...(payment.actTransferMonth
          ? [
              // A month, shown as such; placed at its start, or after the payment that month.
              event('TU_ACT_TRANSFERRED', actTransferPlace(payment), {
                month: payment.actTransferMonth,
                ...common,
                scanName: payment.actScan?.name ?? null,
              }),
            ]
          : []),
      ];
    }),
    // The contract on its date, and again when signed; annulled, both are struck through.
    ...contracts.flatMap((contract) => {
      const common = {
        number: contract.contractNumber,
        documentId: String(contract._id),
        cancelled: !!contract.cancellation,
        createdAt: contract.createdAt,
      };
      return [
        event('CONTRACT', contract.contractDate, common),
        ...(contract.signedDate
          ? [
              event('CONTRACT_SIGNED', contract.signedDate, {
                ...common,
                scanName: contract.scan?.name ?? null,
              }),
            ]
          : []),
      ];
    }),
    // The project on its approval date; cancelled, struck through.
    ...projects.map((project) =>
      event('PROJECT', project.approvalDate, {
        number: project.approvalNumber,
        person: project.engineerName,
        documentId: String(project._id),
        scanName: project.scan?.name ?? null,
        cancelled: !!project.cancellation,
        createdAt: project.createdAt,
      }),
    ),
    // The invoice, with its term counted from its project's approval.
    ...invoices.map((invoice) => {
      const project = projects.find((row) => row._id.equals(invoice.projectId));
      // The term is agreement № 1's only (2026-11-29).
      const counted = invoiceTermApplies(invoice.agreementNumber ?? null);
      const used =
        counted && project
          ? countWorkingDaysInclusive(
              toIsoDate(project.approvalDate),
              toIsoDate(invoice.invoiceDate),
              exceptions,
            )
          : 0;
      return event('INVOICE', invoice.invoiceDate, {
        number: invoice.invoiceNumber,
        documentId: String(invoice._id),
        scanName: null,
        cancelled: !!invoice.cancellation,
        createdAt: invoice.createdAt,
        norm: counted ? INVOICE_DEADLINE_DAYS : null,
        overdueBy: Math.max(0, used - INVOICE_DEADLINE_DAYS),
      });
    }),
    // The subcontract on its date, with its subcontractor (2026-12-01); no stage of its own.
    ...subcontracts.map((subcontract) =>
      event('SUBCONTRACT', subcontract.contractDate, {
        number: subcontract.contractNumber,
        person: subcontract.subcontractor.name,
        documentId: String(subcontract._id),
        scanName: subcontract.scan?.name ?? null,
        cancelled: !!subcontract.cancellation,
        createdAt: subcontract.createdAt,
      }),
    ),
    // The works handed to МД or СВП on the day the project documents were (2026-12-02).
    ...installations.map((installation) =>
      event('INSTALLATION', installation.transferDate, {
        // «СВП, Тімофєєв С.О.»: to whom, and who answers for the works.
        person: `${installation.organizationShortName}, ${installation.supervisorName}`,
        documentId: String(installation._id),
        cancelled: !!installation.cancellation,
        createdAt: installation.createdAt,
      }),
    ),
    // The tie-in on the day it was done (2026-12-06), by whom; none without a date.
    ...tieIns.flatMap((tieIn) =>
      tieIn.tieInDate
        ? [
            event('TIE_IN', tieIn.tieInDate, {
              person: tieIn.organizationShortName,
              documentId: String(tieIn._id),
              scanName: tieIn.act?.name ?? null,
              cancelled: !!tieIn.cancellation,
              createdAt: tieIn.createdAt,
            }),
          ]
        : [],
    ),
  ]
    .sort(
      (a, b) =>
        a.dto.date.localeCompare(b.dto.date) ||
        TYPE_ORDER[a.dto.type] - TYPE_ORDER[b.dto.type] ||
        a.createdAt.getTime() - b.createdAt.getTime(),
    )
    .map(({ dto }) => dto);

  const firstResponse = inForce[0];
  const stage = stageOf(inForce, validTu);
  const tracked = deadlinesTracked(app.regDate);
  const tuDeadline = clockAt(validTu?.preparedDate ? toIsoDate(validTu.preparedDate) : null);
  // The summary knows the later documents too; without one yet, the TU decide.
  const reached = app.processing?.stage ?? stage;
  const afterTu = AFTER_TU_STAGES.find((item) => item === reached);
  return {
    stage,
    status:
      afterTu ??
      preTuStatusOf(
        // Not tracked: never told to be overdue (decision 28).
        { ...tuDeadline, overdueBy: tracked ? tuDeadline.overdueBy : 0 },
        Boolean(app.assignment),
        tus.some((tu) => !tu.cancellation && !tu.tuNumber),
      ),
    deadlines: {
      tracked,
      // Technical conditions without any response: no response was due.
      response:
        validTu && !firstResponse
          ? null
          : deadline(
              {
                regDate,
                doneOn: firstResponse ? toIsoDate(firstResponse.responseDate) : null,
                norm: RESPONSE_DEADLINE_DAYS,
                today,
              },
              exceptions,
            ),
      tu: tuDeadline,
    },
    // Told next to «ТУ підготовлені» only: a later document says more (2026-12-27).
    handover:
      reached === 'TU_PREPARED' ? (handoverState(contracts, payments, validTu)?.dto ?? null) : null,
    events,
  };
}
