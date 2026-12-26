import { entersTuInvoices, kyivCalendarDate, setsTuPrice } from '@tu-registry/shared';
import { useNavigate, useParams } from 'react-router';
import { canManageDocuments, useApplication } from '@/features/applications';
import { useCurrentUser } from '@/features/auth';
import { usePriceProtocolInForce } from '@/features/priceProtocols';
import { useTechnicalConditions } from '@/features/technicalConditions';
import { TuInvoiceForm } from '@/features/tuPayments';
import { notifySuccess } from '@/shared/lib/notify';
import { LinkButton, LoadFailed, Spinner } from '@/shared/ui';
import pageStyles from '../page.module.scss';

/**
 * The invoice for technical conditions (Figma 301:839, 2026-12-23), the registrar's and an
 * admin's; the price is chosen before it, in a dialog.
 */
export function TuInvoicePage() {
  const { id = '', tid = '' } = useParams();
  const user = useCurrentUser();
  const navigate = useNavigate();
  const application = useApplication(id);
  const list = useTechnicalConditions(id);
  const tu = list.data?.find((item) => item.id === tid);
  const protocol = usePriceProtocolInForce(tu?.preparedDate ?? kyivCalendarDate());
  const tabPath = `/applications/${id}?tab=tu`;

  const failure = application.error ?? list.error ?? protocol.error;
  if (failure) {
    return (
      <LoadFailed
        error={failure}
        onRetry={() => {
          if (application.isError) void application.refetch();
          if (list.isError) void list.refetch();
          if (protocol.isError) void protocol.refetch();
        }}
      />
    );
  }
  if (application.isPending || list.isPending || protocol.isPending) {
    return <Spinner label="Завантаження рахунку…" />;
  }

  const app = application.data!;
  // The invoice waits for the price while a protocol is in force (the server's rule too).
  const priceMissing = !!tu && !tu.price && !tu.payment && !!protocol.data;
  const unavailable = !tu
    ? 'Таких технічних умов у заяві немає.'
    : !canManageDocuments(app, user)
      ? 'Змінювати рахунок можна лише в активних заявах свого управління.'
      : tu.cancellation
        ? 'Скасовані технічні умови не редагуються.'
        : !entersTuInvoices(user.role)
          ? 'Рахунок за ТУ вносить і формує користувач або адміністратор.'
          : tu.connectionType === 'STANDARD' && !tu.payment
            ? 'Для стандартного приєднання оплата за ТУ не вноситься.'
            : priceMissing
              ? 'Спершу потрібно визначити вартість ТУ за протоколом цін.'
              : null;
  if (!tu || unavailable) {
    return (
      <section className={pageStyles.narrow}>
        <h1>Редагування недоступне</h1>
        <p className={pageStyles.muted}>{unavailable}</p>
        <div>
          <LinkButton to={tabPath}>До заяви {app.regNumber}</LinkButton>
        </div>
      </section>
    );
  }

  return (
    <section className={pageStyles.wide}>
      {/* The mock-up shows no title; the page keeps its h1 for screen readers. */}
      <h1 className="visually-hidden">
        Рахунок за ТУ
        {tu.tuNumber ? ` № ${tu.tuNumber}` : ''} · заява {app.regNumber}
      </h1>
      <TuInvoiceForm
        applicationId={app.id}
        tu={tu}
        changesPrice={setsTuPrice(user.role) && !!protocol.data && !tu.payment?.paidDate}
        cancelTo={tabPath}
        onDone={(payment, formed) => {
          notifySuccess(
            `Рахунок № ${payment.invoiceNumber} ${formed ? 'сформовано' : 'збережено'}`,
          );
          navigate(tabPath, { replace: true });
        }}
      />
    </section>
  );
}
