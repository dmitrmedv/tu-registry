import type { ReactNode } from 'react';
import { useCurrentUser } from '@/features/auth';
import { RegistryPage } from '@/pages/RegistryPage';

/**
 * «На головну» (2026-12-19): the head of the ВТВ gets their dashboard, an engineer the same with
 * their own applications; everyone else the registry, as before.
 */
export function HomePage({ dashboard }: { dashboard: ReactNode }) {
  const user = useCurrentUser();
  return user.role === 'VTV_HEAD' || user.role === 'ENGINEER' ? dashboard : <RegistryPage />;
}
