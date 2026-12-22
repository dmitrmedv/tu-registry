import {
  formatHryvnias,
  kyivCalendarDate,
  priceItemRef,
  type TechnicalConditionsDto,
  type TuPriceDto,
} from '@tu-registry/shared';
import clsx from 'clsx';
import { useState } from 'react';
import { usePriceProtocolInForce } from '@/features/priceProtocols';
import { toApiError } from '@/shared/api/apiError';
import { formatCalendarDate } from '@/shared/lib/format';
import { notifyError } from '@/shared/lib/notify';
import { Button, Dialog, LoadFailed, Spinner } from '@/shared/ui';
import styles from './TuPriceDialog.module.scss';
import { useSetTuPrice } from './queries';

const MONTHS = [
  'січня',
  'лютого',
  'березня',
  'квітня',
  'травня',
  'червня',
  'липня',
  'серпня',
  'вересня',
  'жовтня',
  'листопада',
  'грудня',
];

/** «26 травня 2025 року», as the protocol is headed. */
const protocolDateInWords = (iso: string) => {
  const [year, month, day] = iso.split('-');
  return `${Number(day)} ${MONTHS[Number(month) - 1]} ${year} року`;
};

type Props = {
  applicationId: string;
  tu: TechnicalConditionsDto;
  onClose: () => void;
  onSaved: (price: TuPriceDto) => void;
};

/**
 * «Вартість ТУ» (Figma 2026-12-21, 285:566): the items of the price protocol in force on the
 * conditions' date (today's, not dated yet) as cards — «п. 1.2», the service, its price; one is
 * chosen and saved.
 */
export function TuPriceDialog({ applicationId, tu, onClose, onSaved }: Props) {
  const date = tu.preparedDate ?? kyivCalendarDate();
  const protocol = usePriceProtocolInForce(date);
  const save = useSetTuPrice(applicationId, tu.id);
  const [chosen, setChosen] = useState(
    tu.price ? priceItemRef(tu.price.protocolId, tu.price.itemId) : '',
  );
  const data = protocol.data ?? null;

  const submit = async () => {
    try {
      const saved = await save.mutateAsync({ version: tu.version, priceItem: chosen });
      onSaved(saved.price!);
    } catch (error) {
      notifyError(toApiError(error).message);
    }
  };

  return (
    <Dialog
      busy={save.isPending}
      open
      size="xl"
      title="Вартість ТУ"
      onClose={onClose}
      footer={
        data && (
          <Button
            variant="primary"
            disabled={!chosen}
            loading={save.isPending}
            onClick={() => void submit()}
          >
            Зберегти
          </Button>
        )
      }
    >
      {protocol.isPending ? (
        <Spinner label="Завантаження протоколу цін…" />
      ) : protocol.isError ? (
        <LoadFailed error={protocol.error} onRetry={() => protocol.refetch()} />
      ) : !data ? (
        <p className={styles.none}>
          На {formatCalendarDate(date)} протоколу цін немає: протокол діє з дати затвердження, його
          вносить адміністратор (Налаштування → Протокол цін).
        </p>
      ) : (
        <div className={styles.body}>
          <p className={styles.title} id="tu-price-protocol">
            Протокол цін №{data.number} на видачу технічних умов та погодження проектної
            документації від {protocolDateInWords(data.approvedDate)}
          </p>
          <div role="radiogroup" aria-labelledby="tu-price-protocol" className={styles.items}>
            {data.items.map((item) => {
              const value = priceItemRef(data.id, item.id);
              return (
                <label
                  key={item.id}
                  className={clsx(styles.item, chosen === value && styles.chosen)}
                >
                  <input
                    type="radio"
                    name="priceItem"
                    value={value}
                    checked={chosen === value}
                    onChange={() => setChosen(value)}
                    className="visually-hidden"
                  />
                  <span className={styles.code}>п. {item.code}</span>
                  <span className={styles.name}>{item.name}</span>
                  <span className={styles.price}>{formatHryvnias(item.price)}.</span>
                </label>
              );
            })}
          </div>
        </div>
      )}
    </Dialog>
  );
}
