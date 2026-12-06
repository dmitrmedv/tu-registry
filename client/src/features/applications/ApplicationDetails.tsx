import { type ApplicationDto, formatPhone } from '@tu-registry/shared';
import clsx from 'clsx';
import { useId } from 'react';
import { formatCalendarDate, formatDateTime } from '@/shared/lib/format';
import {
  accountNumberLabel,
  AREA_TYPE_LABELS,
  formatObjectCategory,
  GASIFICATION_TYPE_LABELS,
  OBJECT_TYPE_LABELS,
} from '@/shared/lib/labels';
import { DataList, DataRow, ShortText } from '@/shared/ui';
import styles from './ApplicationDetails.module.scss';

/**
 * The «Заява» tab, as on the mock-up (2026-11-20): the registration and the customer side by
 * side, under them the object and, beside it, the comment: its title over a box as tall as the
 * object — only when there is a comment. One column on narrow screens. The annulment above.
 */
export function ApplicationDetails({ app }: { app: ApplicationDto }) {
  const commentId = useId();
  return (
    <div className={clsx(styles.details, app.annulment && styles.withAnnulment)}>
      {app.annulment && (
        <div className={styles.annulled}>
          <DataList labels="fixed">
            <DataRow label="Анульовано">{formatDateTime(app.annulment.at)}</DataRow>
            <DataRow label="Анулював">{app.annulment.by.fullName}</DataRow>
            <DataRow label="Причина">{app.annulment.reason}</DataRow>
          </DataList>
        </div>
      )}
      <div className={styles.registration}>
        <DataList labels="fixed">
          <DataRow label="Номер реєстрації">{app.regNumber}</DataRow>
          <DataRow label="Дата реєстрації">{formatCalendarDate(app.regDate)}</DataRow>
          <DataRow label="Зареєстрував">{app.createdBy.fullName}</DataRow>
          <DataRow label="Фактично внесено">{formatDateTime(app.createdAt)}</DataRow>
        </DataList>
      </div>
      <div className={styles.customer}>
        <DataList labels="fixed">
          <DataRow label="Замовник">{app.customer}</DataRow>
          <DataRow label="Представник замовника">{app.customerRepresentative}</DataRow>
          {/* The main one first, the others after it, one per line (2026-11-26). */}
          <DataRow label={app.extraPhones.length > 0 ? 'Телефони' : 'Телефон'}>
            <span className={styles.contactList}>
              {[app.phone, ...app.extraPhones].map((phone) => (
                <a key={phone} href={`tel:${phone}`}>
                  {formatPhone(phone)}
                </a>
              ))}
            </span>
          </DataRow>
          <DataRow label="Email">
            {(app.email || app.extraEmails.length > 0) && (
              <span className={styles.contactList}>
                {[...(app.email ? [app.email] : []), ...app.extraEmails].map((email) => (
                  <a key={email} href={`mailto:${email}`}>
                    {email}
                  </a>
                ))}
              </span>
            )}
          </DataRow>
        </DataList>
      </div>
      <div className={styles.object}>
        <DataList labels="fixed">
          <DataRow label="Населений пункт">{app.settlement}</DataRow>
          <DataRow label="Адреса">
            <ShortText text={app.objectAddress} />
          </DataRow>
          <DataRow label="Вид газифікації">
            {app.gasificationType && GASIFICATION_TYPE_LABELS[app.gasificationType]}
          </DataRow>
          <DataRow label="Місцевість">{app.areaType && AREA_TYPE_LABELS[app.areaType]}</DataRow>
          <DataRow label="Тип обʼєкта">{OBJECT_TYPE_LABELS[app.objectType]}</DataRow>
          <DataRow label="Категорія">
            {formatObjectCategory(app.objectCategory, app.objectCategoryOther)}
          </DataRow>
          {(app.gasificationType !== 'NEW' || app.accountNumber) && (
            <DataRow label={accountNumberLabel(app.objectType)}>{app.accountNumber}</DataRow>
          )}
        </DataList>
      </div>
      {app.comment && (
        <section className={styles.comment} aria-labelledby={commentId}>
          <h3 id={commentId} className={styles.commentTitle}>
            Коментар
          </h3>
          <p className={styles.commentText}>{app.comment}</p>
        </section>
      )}
    </div>
  );
}
