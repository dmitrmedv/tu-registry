import { kyivCalendarDate, type PriceProtocolDto } from '@tu-registry/shared';
import { useState } from 'react';
import {
  PriceProtocolDialog,
  PriceProtocolsTable,
  useDeletePriceProtocol,
  usePriceProtocols,
} from '@/features/priceProtocols';
import { toApiError } from '@/shared/api/apiError';
import { formatCalendarDate } from '@/shared/lib/format';
import { notifyError, notifySuccess } from '@/shared/lib/notify';
import { Button, ConfirmDialog, LoadFailed, Spinner } from '@/shared/ui';
import pageStyles from '../page.module.scss';

type DialogState =
  | { kind: 'none' }
  | { kind: 'create' }
  | { kind: 'edit'; protocol: PriceProtocolDto }
  | { kind: 'delete'; protocol: PriceProtocolDto };

const nameOf = (protocol: PriceProtocolDto) =>
  `№ ${protocol.number} від ${formatCalendarDate(protocol.approvedDate)}`;

/** «Протокол цін» (2026-12-21): the cost of the technical conditions, an admin's only. */
export function PriceProtocolsPage() {
  const list = usePriceProtocols();
  const remove = useDeletePriceProtocol();
  const [dialog, setDialog] = useState<DialogState>({ kind: 'none' });
  const close = () => setDialog({ kind: 'none' });

  return (
    <section className={pageStyles.wide}>
      <div className={pageStyles.header}>
        <h1>Протокол цін</h1>
        <Button variant="primary" onClick={() => setDialog({ kind: 'create' })}>
          Додати протокол
        </Button>
      </div>
      <p className={pageStyles.muted}>
        Інженер у вкладці ТУ («Вартість ТУ») обирає пункт протоколу, чинного на дату ТУ, і його ціна
        стає сумою рахунку за ТУ. Зміна цін у цьому протоколі перераховує вартість ТУ, ще не
        сплачених (без дати оплати). Коли ціни затверджують наново, додайте новий протокол із новою
        датою затвердження: він створюється як копія останнього.
      </p>

      {list.isPending ? (
        <Spinner label="Завантаження протоколів цін…" />
      ) : list.isError ? (
        <LoadFailed error={list.error} onRetry={() => list.refetch()} />
      ) : list.data.length === 0 ? (
        <p className={pageStyles.muted}>Протоколів цін ще не додано.</p>
      ) : (
        <PriceProtocolsTable
          protocols={list.data}
          today={kyivCalendarDate()}
          onEdit={(protocol) => setDialog({ kind: 'edit', protocol })}
          onDelete={(protocol) => setDialog({ kind: 'delete', protocol })}
        />
      )}

      {(dialog.kind === 'create' || dialog.kind === 'edit') && (
        <PriceProtocolDialog
          protocol={dialog.kind === 'edit' ? dialog.protocol : undefined}
          basis={dialog.kind === 'create' ? list.data?.[0] : undefined}
          onClose={close}
          onSaved={(saved) => {
            notifySuccess(
              dialog.kind === 'edit'
                ? `Протокол цін ${nameOf(saved)} збережено`
                : `Протокол цін ${nameOf(saved)} додано`,
            );
            close();
          }}
        />
      )}
      {dialog.kind === 'delete' && (
        <ConfirmDialog
          open
          danger
          title={`Видалити протокол цін ${nameOf(dialog.protocol)}?`}
          confirmLabel="Видалити"
          loading={remove.isPending}
          onCancel={close}
          onConfirm={async () => {
            const { protocol } = dialog;
            try {
              await remove.mutateAsync({ id: protocol.id, version: protocol.version });
              close();
              notifySuccess(`Протокол цін ${nameOf(protocol)} видалено`);
            } catch (error) {
              notifyError(toApiError(error).message);
            }
          }}
        >
          <p>За цим протоколом ще не визначено вартість жодних ТУ. Видалення не можна скасувати.</p>
        </ConfirmDialog>
      )}
    </section>
  );
}
