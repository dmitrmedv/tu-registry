import type { UserOptionDto } from '@tu-registry/shared';
import { useCurrentUser } from '@/features/auth';
import { useEngineers } from '@/features/engineers';
import type { RegistryParams } from './registryParams';
import { shortName } from '@/shared/lib/format';

/**
 * The engineers and the users to filter by, and their names for the chips: shared by the
 * column headers' filters and the chips of what is set.
 */
export function useFilterOptions(
  params: RegistryParams,
  showDepartment: boolean,
  users: UserOptionDto[] | undefined,
) {
  const me = useCurrentUser();
  // A user's engineers are their department's (the server decides); an admin's — of the
  // department chosen, or all.
  const engineers = useEngineers({
    department: showDepartment && params.department !== 'all' ? params.department : undefined,
  });
  const engineerList = engineers.data ?? [];
  const engineerOptions = [
    { value: '', label: 'Усі інженери' },
    ...engineerList.map((e) => ({
      value: e.id,
      label: e.isActive ? e.fullName : `${e.fullName} (неактивний)`,
    })),
  ];
  const engineerName = (id: string) => engineerList.find((e) => e.id === id)?.fullName ?? 'обраний';

  // An old link may carry the signed-in user's id instead of "mine".
  const user = params.user === me.id ? 'mine' : params.user;
  // "Мої заяви" already means the signed-in user: their own name would be the same filter twice.
  const others = (users ?? []).filter((u) => u.id !== me.id);
  const userOptions = [
    { value: 'all', label: 'Усі користувачі' },
    { value: 'mine', label: 'Мої заяви' },
    ...others.map((u) => ({
      value: u.id,
      label: u.isActive ? shortName(u.fullName) : `${shortName(u.fullName)} (деактивований)`,
    })),
  ];
  const userName = (id: string) => {
    if (id === 'mine') return 'Мої заяви';
    const found = others.find((u) => u.id === id);
    return found ? shortName(found.fullName) : 'обраний';
  };

  return { engineerOptions, engineerName, user, userOptions, userName };
}
