import type { ApplicationDto, TieInDto } from '@tu-registry/shared';
import { ScanPanel, useScanChange } from '@/features/applications';
import { DateEventDialog } from '@/features/documents';
import { openPdf } from '@/shared/lib/pdf';
import { tieInsApi } from './api';
import { useRemoveTieInFile, useUpdateTieIn, useUploadTieInFile } from './queries';
import { tieInName } from './tieInName';

type Props = {
  app: ApplicationDto;
  /** With its organization: a tie-in «Без врізання» has no such event. */
  tieIn: TieInDto;
  onClose: () => void;
  onSaved: () => void;
};

/**
 * «Врізання виконано» (decision 90, 2026-12-11): the day of the tie-in (the work order) with the
 * act of the connection service — a later event, its own action; the tie-in's ✏️ keeps who does
 * it and the scheme with the form N. The act goes with the date: a new one after it, a removed
 * one before (the server keeps the date while the act is there).
 */
export function TieInDoneDialog({ app, tieIn, onClose, onSaved }: Props) {
  const update = useUpdateTieIn(app.id);
  const upload = useUploadTieInFile(app.id);
  const remove = useRemoveTieInFile(app.id);
  const act = useScanChange({
    upload: (file, onProgress) =>
      upload.mutateAsync({ id: tieIn.id, kind: 'act', file, onProgress }),
    remove: () => remove.mutateAsync({ id: tieIn.id, kind: 'act' }),
  });

  return (
    <DateEventDialog
      title={tieInName(tieIn)}
      label="Дата фактичного врізання (наряд на врізання)"
      initial={tieIn.tieInDate}
      field="tieInDate"
      changed={act.changed}
      onClose={onClose}
      onSave={async (tieInDate, dateChanged) => {
        try {
          if (act.change.kind === 'remove') await act.apply();
        } catch {
          return;
        }
        if (dateChanged) {
          await update.mutateAsync({
            id: tieIn.id,
            input: { organizationId: tieIn.organization!.id, tieInDate, version: tieIn.version },
          });
        }
        try {
          if (tieInDate) await act.apply();
        } catch {
          // The failed act says why in a notification; the date is saved.
          return;
        }
        onSaved();
      }}
    >
      <ScanPanel
        title="Скан акта надання послуги з приєднання"
        scan={tieIn.act}
        scanChange={act}
        onView={() =>
          openPdf(() => tieInsApi.file(app.id, tieIn.id, 'act'), tieIn.act?.name ?? 'скан.pdf')
        }
      />
    </DateEventDialog>
  );
}
