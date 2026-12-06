import type { ApplicationDto } from '@tu-registry/shared';
import { BillDialog } from '@/features/bills';
import { billTitle } from '@/features/bills/billForm';
import { InvoiceDialog, invoiceName } from '@/features/invoices';
import { ProjectDialog } from '@/features/projects';
import { ResponseDialog } from '@/features/responses';
import { InstallationDialog, installationName } from '@/features/installations';
import { SubcontractDialog } from '@/features/subcontracts';
import { TechnicalConditionsDialog } from '@/features/technicalConditions';
import { TieInDialog, tieInName } from '@/features/tieIns';

export type AddDialogProps = {
  app: ApplicationDto;
  onClose: () => void;
  /** Saved: the message to show. */
  onAdded: (notice: string) => void;
};

/** «Додати модуль» → a module's first document: its own form, with the card's message. */
export function AddResponseDialog({ app, onClose, onAdded }: AddDialogProps) {
  return (
    <ResponseDialog
      app={app}
      onClose={onClose}
      onSaved={(saved) => onAdded(`Відповідь № ${saved.outgoingNumber} додано`)}
    />
  );
}

export function AddTechnicalConditionsDialog({ app, onClose, onAdded }: AddDialogProps) {
  return (
    <TechnicalConditionsDialog
      app={app}
      onClose={onClose}
      onSaved={(saved) => onAdded(`Технічні умови № ${saved.tuNumber} додано`)}
    />
  );
}

export function AddProjectDialog({ app, onClose, onAdded }: AddDialogProps) {
  return (
    <ProjectDialog
      app={app}
      onClose={onClose}
      onSaved={(saved) => onAdded(`Проєкт № ${saved.approvalNumber} додано`)}
    />
  );
}

export function AddInvoiceDialog({ app, onClose, onAdded }: AddDialogProps) {
  return (
    <InvoiceDialog
      app={app}
      onClose={onClose}
      onSaved={(saved) => onAdded(`Розрахунок ${invoiceName(saved)} додано`)}
    />
  );
}

export function AddBillDialog({ app, onClose, onAdded }: AddDialogProps) {
  return (
    <BillDialog
      app={app}
      onClose={onClose}
      onSaved={(saved) => onAdded(`Рахунок ${billTitle(saved)} додано`)}
    />
  );
}

export function AddSubcontractDialog({ app, onClose, onAdded }: AddDialogProps) {
  return (
    <SubcontractDialog
      app={app}
      onClose={onClose}
      onSaved={(saved) => onAdded(`Договір субпідряду № ${saved.contractNumber} додано`)}
    />
  );
}

export function AddInstallationDialog({ app, onClose, onAdded }: AddDialogProps) {
  return (
    <InstallationDialog
      app={app}
      onClose={onClose}
      onSaved={(saved) => onAdded(`${installationName(saved)} додано`)}
    />
  );
}

export function AddTieInDialog({ app, onClose, onAdded }: AddDialogProps) {
  return (
    <TieInDialog
      app={app}
      onClose={onClose}
      onSaved={(saved) => onAdded(`${tieInName(saved)} додано`)}
    />
  );
}
