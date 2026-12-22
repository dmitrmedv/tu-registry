import {
  type ApplicationDto,
  formatPhone,
  fullAddress,
  RESPONSIBILITY_FIELDS,
} from '@tu-registry/shared';
import { AssigneeButtons } from './AssigneeButtons';
import { CommentBlock } from './CommentBlock';
import { PartyTag } from './PartyTag';
import { formatCalendarDate, formatDateTime, shortName } from '@/shared/lib/format';
import {
  accountNumberLabel,
  AREA_TYPE_LABELS,
  formatObjectCategory,
  SUBMISSION_METHOD_LABELS,
  GASIFICATION_TYPE_LABELS,
  OBJECT_TYPE_LABELS,
  RESPONSIBILITY_FIELD_LABELS,
} from '@/shared/lib/labels';
import { DataList, DataRow, ShortText } from '@/shared/ui';
import styles from './ApplicationDetails.module.scss';

/**
 * The «Заява» tab, as on the mock-up (2026-12-10): the registration and the object on the left,
 * the address and the customer on the right, the comment under them — only when there is one.
 * One column on narrow screens. The annulment above.
 */
type Props = {
  app: ApplicationDto;
  /** The head of the ВТВ (or an admin) chooses the engineer here (2026-12-19). */
  assignable?: boolean;
  /** «Фактично внесено»: for those who register applications (2026-12-19). */
  showEnteredAt?: boolean;
};

export function ApplicationDetails({ app, assignable = false, showEnteredAt = false }: Props) {
  return (
    <div className={styles.details}>
      {app.annulment && (
        <div className={styles.annulled}>
          <DataList labels="fixed">
            <DataRow label="Анульовано">{formatDateTime(app.annulment.at)}</DataRow>
            <DataRow label="Анулював">{shortName(app.annulment.by.fullName)}</DataRow>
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
          {/* Who does each part of the connection (2026-12-11), told apart by a pale tag:
              the operator's work green, the customer's pink; no row in older records. */}
          {RESPONSIBILITY_FIELDS.map((field) => {
            const party = app[field];
            return (
              <DataRow key={field} label={RESPONSIBILITY_FIELD_LABELS[field]}>
                {party && <PartyTag party={party} />}
              </DataRow>
            );
          })}
          {/* Who entered it and when: last (2026-12-11). */}
          <DataRow label="Зареєстрував">{shortName(app.createdBy.fullName)}</DataRow>
          {/* Only for those who register applications (2026-12-19). */}
          {showEnteredAt && (
            <DataRow label="Фактично внесено">{formatDateTime(app.createdAt)}</DataRow>
          )}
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
          {/* Under the email, with the customer's contacts (2026-12-18). */}
          <DataRow label="Спосіб надання">
            {app.submissionMethod && SUBMISSION_METHOD_LABELS[app.submissionMethod]}
          </DataRow>
          {/* Who prepares the TU and the response (2026-12-19), under the customer's data. */}
          {!assignable && (
            <DataRow label="Виконавець">{app.assignment?.engineerName ?? 'Не призначено'}</DataRow>
          )}
        </DataList>
        {/* The head chooses with a button per engineer (mock-up of 2026-12-19). */}
        {assignable && (
          <div className={styles.assigneeChoice}>
            <span className={styles.assigneeLabel}>Виконавець</span>
            <AssigneeButtons app={app} />
          </div>
        )}
        {app.comment && <CommentBlock text={app.comment} />}
      </div>
    </div>
  );
}
