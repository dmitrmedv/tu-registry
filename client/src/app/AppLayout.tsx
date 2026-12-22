import { NavLink, Outlet } from 'react-router';
import { CHANGE_PASSWORD_PATH, useAuth, useCurrentUser } from '@/features/auth';
import { useDepartments } from '@/features/departments';
import { useWorkload } from '@/features/processing';
import { useHeightVariable } from '@/shared/hooks/useHeightVariable';
import { ROLE_LABELS } from '@/shared/lib/labels';
import { type MenuItem, MenuButton } from '@/shared/ui';
import styles from './AppLayout.module.scss';
import { shortName } from '@/shared/lib/format';

/** «Медвідь Д.І.» → «МД»: the surname's and the first name's initials, for the avatar. */
const initialsOf = (fullName: string) =>
  fullName
    .split(/[\s.]+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part.charAt(0).toLocaleUpperCase('uk'))
    .join('');

const navLinkClass = ({ isActive }: { isActive: boolean }) =>
  isActive ? `${styles.navLink} ${styles.active}` : styles.navLink;

export function AppLayout() {
  const user = useCurrentUser();
  const { logout } = useAuth();
  // Until the temporary password is replaced, only the password page is reachable.
  const restricted = user.mustChangePassword;
  // Sticky blocks below the header (registry filters, the card's title) sit right under it.
  const headerRef = useHeightVariable<HTMLElement>('--app-header-height');
  const { nameOf } = useDepartments();
  // «Трекери»: admins only — the ВТВ's head and engineers have their dashboard (2026-12-19).
  const seesTrackers = user.role === 'ADMIN';
  const vtv = user.role === 'VTV_HEAD' || user.role === 'ENGINEER';

  const settings: MenuItem[] = [
    ...(!restricted && user.role === 'ADMIN'
      ? [
          { label: 'Користувачі', to: '/users' },
          { label: 'Журнал', to: '/audit' },
          { label: 'Управління', to: '/departments' },
          { label: 'Інженери', to: '/engineers' },
          { label: 'Субпідрядники', to: '/subcontractors' },
          { label: 'Проєктні організації', to: '/design-organizations' },
          { label: 'Відповідальні за монтаж', to: '/supervisors' },
          { label: 'Підписанти', to: '/signers' },
          { label: 'Календар', to: '/calendar' },
          { label: 'Реквізити', to: '/supplier' },
          { label: 'Протокол цін', to: '/price-protocols' },
        ]
      : []),
    // The head of the ВТВ keeps the engineers' directory (2026-12-19).
    ...(!restricted && user.role === 'VTV_HEAD' ? [{ label: 'Інженери', to: '/engineers' }] : []),
    // A responsible user changes their own department's signers (2026-12-01).
    ...(!restricted && user.role !== 'ADMIN' && user.canManageSigners
      ? [{ label: 'Підписанти', to: '/signers' }]
      : []),
    ...(!restricted ? [{ label: 'Змінити пароль', to: CHANGE_PASSWORD_PATH }] : []),
    {
      label: 'Вийти',
      // The route guard then sends the visitor to the login page.
      onSelect: () => void logout().catch(() => undefined),
    },
  ];

  return (
    <div className={styles.shell}>
      {/* As in the mock-up (2026-12-09): «На головну» on the left, the user on the right; the
          user's block opens the settings menu. */}
      <header ref={headerRef} className={styles.header}>
        <div className={styles.inner}>
          {!restricted ? (
            <nav aria-label="Основна навігація" className={styles.nav}>
              {/* Tabs, not buttons (2026-12-20): the current page underlined in blue. The ВТВ's
                  home is «Підготовка ТУ», the registry a tab of its own (2026-12-19). */}
              <NavLink to="/" end className={navLinkClass}>
                {vtv ? 'Підготовка ТУ' : 'На головну'}
              </NavLink>
              {vtv && (
                <NavLink to="/registry" className={navLinkClass}>
                  Реєстр
                </NavLink>
              )}
              {/* The ВТВ's trackers (2026-12-19): admins only. */}
              {seesTrackers && <TrackersLink />}
            </nav>
          ) : (
            <span />
          )}
          <div className={styles.account}>
            <MenuButton label="Налаштування" items={settings} className={styles.user}>
              <span aria-hidden="true" className={styles.avatar}>
                {initialsOf(user.fullName)}
              </span>
              <span className={styles.identity}>
                <span>
                  <span className={styles.userName}>{shortName(user.fullName)}</span> -{' '}
                  {ROLE_LABELS[user.role]}
                </span>
                <span>{nameOf(user.department)} управління</span>
              </span>
            </MenuButton>
          </div>
        </div>
      </header>
      <main className={styles.main}>
        <Outlet />
      </main>
    </div>
  );
}

/**
 * «Трекери» with the number of applications that need attention (stage 5, 2026-12-19): 5, 2 or
 * 1 working days left on the TU's term, or past it.
 */
function TrackersLink() {
  const { data } = useWorkload();
  const attention = data ? data.counts.dueSoon + data.counts.overdue : 0;
  return (
    <NavLink
      to="/workload"
      className={navLinkClass}
      aria-label={attention > 0 ? `Трекери, попереджень: ${attention}` : undefined}
    >
      Трекери
      {attention > 0 && (
        <span aria-hidden="true" className={styles.count}>
          {attention}
        </span>
      )}
    </NavLink>
  );
}
