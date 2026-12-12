import type { ResponsibleParty } from '@tu-registry/shared';
import { RESPONSIBLE_PARTY_LABELS } from '@/shared/lib/labels';
import styles from './ApplicationDetails.module.scss';

/**
 * Who does a part of the connection, as a pale tag (2026-12-12): the operator green, the
 * customer pink. The application's card and the TU's.
 */
export function PartyTag({ party }: { party: ResponsibleParty }) {
  return (
    <span className={party === 'GRM_OPERATOR' ? styles.operator : styles.customerParty}>
      {RESPONSIBLE_PARTY_LABELS[party]}
    </span>
  );
}
