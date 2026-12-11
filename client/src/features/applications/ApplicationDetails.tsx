import {
  type ApplicationDto,
  formatPhone,
  fullAddress,
  RESPONSIBILITY_FIELDS,
} from '@tu-registry/shared';
import { useId } from 'react';
import { formatCalendarDate, formatDateTime } from '@/shared/lib/format';
import {
  accountNumberLabel,
  AREA_TYPE_LABELS,
  formatObjectCategory,
  GASIFICATION_TYPE_LABELS,
  OBJECT_TYPE_LABELS,
  RESPONSIBILITY_FIELD_LABELS,
  RESPONSIBLE_PARTY_LABELS,
} from '@/shared/lib/labels';
import { DataList, DataRow, ShortText } from '@/shared/ui';
import styles from './ApplicationDetails.module.scss';

/**
 * The «Заява» tab, as on the mock-up (2026-12-10): the registration and the object on the left,
 * the address and the customer on the right, the comment under them — only when there is one.
 * One column on narrow screens. The annulment above.
 */
export function ApplicationDetails({ app }: { app: ApplicationDto }) {
  const commentId = useId();
  return (
    <div className={styles.details}>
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
          <DataRow label="Вид газифікації">
            {app.gasificationType && GASIFICATION_TYPE_LABELS[app.gasificationType]}
          </DataRow>
          <DataRow label="Місцевість">{app.areaType && AREA_TYPE_LABELS[app.areaType]}</DataRow>
          <DataRow label="Тип обʼєкта">{OBJECT_TYPE_LABELS[app.objectType]}</DataRow>
          <DataRow label="Категорія">
            {formatObjectCategory(app.objectCategory, app.objectCategoryOther)}
          </DataRow>
          <DataRow label={accountNumberLabel(app.objectType)}>{app.accountNumber}</DataRow>
          {/* Who does each part of the connection (2026-12-11), told apart by the text's colour:
              the operator's work blue, the customer's amber; no row in older records. */}
          {RESPONSIBILITY_FIELDS.map((field) => {
            const party = app[field];
            return (
              <DataRow key={field} label={RESPONSIBILITY_FIELD_LABELS[field]}>
                {party && (
                  <span
                    className={party === 'GRM_OPERATOR' ? styles.operator : styles.customerParty}
                  >
                    {RESPONSIBLE_PARTY_LABELS[party]}
                  </span>
                )}
              </DataRow>
            );
          })}
          {/* Who entered it and when: last (2026-12-11). */}
          <DataRow label="Зареєстрував">{app.createdBy.fullName}</DataRow>
          <DataRow label="Фактично внесено">{formatDateTime(app.createdAt)}</DataRow>
        </DataList>
      </div>
      <div className={styles.customer}>
        <DataList labels="fixed">
          {/* The settlement and the address on one line (mock-up of 2026-12-10). */}
          <DataRow label="Адреса">
            <ShortText text={fullAddress(app.settlement, app.objectAddress)} />
          </DataRow>
          <DataRow label="Замовник">{app.customer}</DataRow>
          <DataRow label="Представник замовника">{app.customerRepresentative}</DataRow>
          {/* The main one first, the others after it, one per line (2026-11-26). */}
          <DataRow label={app.extraPhones.length > 0 ? 'Телефони' : 'Телефон'}>
            <span className={styles.contactList}>
              {[app.phone, ...app.extraPhones].map((phone) => (
                <a key={phone} href={`tel:${phone}`} className={styles.phone}>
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
        {app.comment && (
          <section className={styles.comment} aria-labelledby={commentId}>
            <h3 id={commentId} className={styles.commentTitle}>
              Коментар
            </h3>
            <p className={styles.commentText}>{app.comment}</p>
          </section>
        )}
      </div>
    </div>
  );
}
