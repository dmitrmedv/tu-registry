import { Link, Outlet } from 'react-router';
import { CHANGE_PASSWORD_PATH, useAuth, useCurrentUser } from '@/features/auth';
import { useDepartments } from '@/features/departments';
import { useHeightVariable } from '@/shared/hooks/useHeightVariable';
import { ROLE_LABELS } from '@/shared/lib/labels';
import { type MenuItem, MenuButton } from '@/shared/ui';
import styles from './AppLayout.module.scss';

/** «Медвідь Д.І.» → «МД»: the surname's and the first name's initials, for the avatar. */
const initialsOf = (fullName: string) =>
  fullName
    .split(/[\s.]+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part.charAt(0).toLocaleUpperCase('uk'))
    .join('');

export function AppLayout() {
  const user = useCurrentUser();
  const { logout } = useAuth();
  // Until the temporary password is replaced, only the password page is reachable.
  const restricted = user.mustChangePassword;
  // Sticky blocks below the header (registry filters, the card's title) sit right under it.
  const headerRef = useHeightVariable<HTMLElement>('--app-header-height');
  const { nameOf } = useDepartments();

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
        ]
      : []),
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
              <Link to="/" className={styles.home}>
                На головну
              </Link>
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
                  <span className={styles.userName}>{user.fullName}</span> -{' '}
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
