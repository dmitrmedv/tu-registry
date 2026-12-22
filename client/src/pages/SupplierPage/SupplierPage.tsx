import { SupplierForm, useSupplier } from '@/features/supplier';
import { Alert, LoadFailed, Spinner } from '@/shared/ui';
import styles from '../page.module.scss';

/** «Реквізити» (agreed 2026-12-20): the supplier's details on the bills, for the admin. */
export function SupplierPage() {
  const supplier = useSupplier();
  return (
    <section className={styles.wide}>
      <h1>Реквізити постачальника</h1>
      <p>
        Їх друкує рахунок на оплату й містить QR-код для оплати. Уже сформовані рахунки зберігають
        реквізити, з якими їх сформовано.
      </p>
      {supplier.isPending ? (
        <Spinner label="Завантаження реквізитів…" />
      ) : supplier.isError ? (
        <LoadFailed error={supplier.error} onRetry={() => supplier.refetch()} />
      ) : (
        <>
          {!supplier.data.details && (
            <Alert variant="warning">
              Реквізити ще не внесено: доки їх немає, рахунки на оплату не формуються.
            </Alert>
          )}
          <SupplierForm supplier={supplier.data} />
        </>
      )}
    </section>
  );
}
