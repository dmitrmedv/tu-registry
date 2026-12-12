import type { ApplicationDto, TimelineEventDto } from '@tu-registry/shared';
import type { ComponentType } from 'react';
import { BillTab, useBills } from '@/features/bills';
import { ContractTab, useContracts } from '@/features/contracts';
import { InstallationTab, useInstallations } from '@/features/installations';
import { InvoiceTab, useInvoices } from '@/features/invoices';
import { ProjectTab, useProjects } from '@/features/projects';
import { ResponsesTab, useResponses } from '@/features/responses';
import { SubcontractTab, useSubcontracts } from '@/features/subcontracts';
import { TechnicalConditionsTab, useTechnicalConditions } from '@/features/technicalConditions';
import { TieInTab, useTieIns } from '@/features/tieIns';
import {
  type AddDialogProps,
  AddBillDialog,
  AddInstallationDialog,
  AddInvoiceDialog,
  AddProjectDialog,
  AddResponseDialog,
  AddSubcontractDialog,
  AddTieInDialog,
} from './AddModuleDialogs';

/**
 * A module of the application card: a stage of the processing with its own documents. It gets a
 * tab once it has a document (even a cancelled one) and is added once, through «Додати модуль»;
 * more documents of the same module are added inside its tab.
 */
type CardModule = {
  id: string;
  /** The tab's name. */
  tabLabel: string;
  /** The item of «Додати модуль». */
  menuLabel: string;
  /** The timeline events that open this tab. */
  eventTypes: TimelineEventDto['type'][];
  Tab: ComponentType<{ app: ApplicationDto }>;
  /** The first document is added in a dialog over the card… */
  AddDialog?: ComponentType<AddDialogProps>;
  /** …or on a page of its own. */
  addPath?: (applicationId: string) => string;
};

/** The modules in the order of the processing: the order of the tabs. */
export const CARD_MODULES = [
  {
    id: 'response',
    tabLabel: 'Відповідь',
    menuLabel: 'Відповідь',
    eventTypes: ['RESPONSE', 'DOCUMENTS_RECEIVED'],
    Tab: ResponsesTab,
    AddDialog: AddResponseDialog,
  },
  {
    id: 'tu',
    tabLabel: 'ТУ',
    menuLabel: 'Технічні умови',
    eventTypes: ['TECHNICAL_CONDITIONS', 'TU_INVOICE', 'TU_PAID', 'TU_ACT_TRANSFERRED'],
    Tab: TechnicalConditionsTab,
    // A page like the application's (2026-12-12), as the contract's.
    addPath: (applicationId) => `/applications/${applicationId}/technical-conditions/new`,
  },
  {
    id: 'contract',
    tabLabel: 'Договір',
    menuLabel: 'Договір',
    eventTypes: ['CONTRACT', 'CONTRACT_SIGNED'],
    Tab: ContractTab,
    // A large form with two files: a page, not a dialog (agreed 2026-11-20).
    addPath: (applicationId) => `/applications/${applicationId}/contracts/new`,
  },
  {
    id: 'project',
    tabLabel: 'Проєкт',
    menuLabel: 'Проєкт',
    eventTypes: ['PROJECT'],
    Tab: ProjectTab,
    AddDialog: AddProjectDialog,
  },
  {
    id: 'invoice',
    tabLabel: 'Розрахунок',
    menuLabel: 'Розрахунок',
    eventTypes: ['INVOICE'],
    Tab: InvoiceTab,
    AddDialog: AddInvoiceDialog,
  },
  {
    id: 'bill',
    tabLabel: 'Рахунок',
    menuLabel: 'Рахунок',
    // No events in the timeline yet (2026-11-23).
    eventTypes: [],
    Tab: BillTab,
    AddDialog: AddBillDialog,
  },
  {
    id: 'subcontract',
    tabLabel: 'Субпідряд',
    menuLabel: 'Договір субпідряду',
    eventTypes: ['SUBCONTRACT'],
    Tab: SubcontractTab,
    AddDialog: AddSubcontractDialog,
  },
  {
    // Own fitters (МД or СВП) instead of a subcontractor (2026-12-02).
    id: 'installation',
    tabLabel: 'Монтаж',
    menuLabel: 'Монтаж',
    eventTypes: ['INSTALLATION'],
    Tab: InstallationTab,
    AddDialog: AddInstallationDialog,
  },
  {
    // The tie-in into the network (2026-12-06): МД, СВП — or none, for more capacity.
    id: 'tieIn',
    tabLabel: 'Врізка',
    menuLabel: 'Врізка',
    eventTypes: ['TIE_IN'],
    Tab: TieInTab,
    AddDialog: AddTieInDialog,
  },
] as const satisfies readonly CardModule[];

export type CardModuleId = (typeof CARD_MODULES)[number]['id'];
type Module = (typeof CARD_MODULES)[number];

/**
 * A standard connection (agreed 2026-12-01): after the contract its calculation (one sum) and
 * its bill, and only then the project, without an estimate.
 */
const STANDARD_ORDER: readonly CardModuleId[] = [
  'response',
  'tu',
  'contract',
  'invoice',
  'bill',
  'project',
  'subcontract',
  'installation',
  'tieIn',
];

/** The modules of the application in the order of its processing: the tabs and «Додати модуль». */
export function useCardModules(applicationId: string): readonly Module[] {
  const technicalConditions = useTechnicalConditions(applicationId);
  const standard =
    technicalConditions.data?.find((tu) => !tu.cancellation)?.connectionType === 'STANDARD';
  return standard
    ? STANDARD_ORDER.map((id) => CARD_MODULES.find((module) => module.id === id)!)
    : CARD_MODULES;
}

const moduleOf = (id: CardModuleId) =>
  (CARD_MODULES as readonly CardModule[]).find((module) => module.id === id);

/** The dialog of a module's first document, if it is added in one. */
export const addDialogOf = (id: CardModuleId) => moduleOf(id)?.AddDialog;

/** The page of a module's first document, if it is added on one. */
export const addPathOf = (id: CardModuleId, applicationId: string) =>
  moduleOf(id)?.addPath?.(applicationId);

/**
 * Whether each module has documents yet: true or false once known, undefined while loading.
 * A new module adds its own line here.
 */
export function useModulePresence(
  applicationId: string,
): Record<CardModuleId, boolean | undefined> {
  const responses = useResponses(applicationId);
  const technicalConditions = useTechnicalConditions(applicationId);
  const contracts = useContracts(applicationId);
  const projects = useProjects(applicationId);
  const invoices = useInvoices(applicationId);
  const bills = useBills(applicationId);
  const subcontracts = useSubcontracts(applicationId);
  const installations = useInstallations(applicationId);
  const tieIns = useTieIns(applicationId);
  return {
    response: responses.data && responses.data.length > 0,
    tu: technicalConditions.data && technicalConditions.data.length > 0,
    contract: contracts.data && contracts.data.length > 0,
    project: projects.data && projects.data.length > 0,
    invoice: invoices.data && invoices.data.length > 0,
    bill: bills.data && bills.data.length > 0,
    subcontract: subcontracts.data && subcontracts.data.length > 0,
    installation: installations.data && installations.data.length > 0,
    tieIn: tieIns.data && tieIns.data.length > 0,
  };
}
