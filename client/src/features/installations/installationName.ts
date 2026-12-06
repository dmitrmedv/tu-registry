import { INSTALLATION_KIND_LABELS, type InstallationDto } from '@tu-registry/shared';

/** «Монтаж (зовнішні мережі, СВП)»: the kind and the organization, as the history names it. */
export const installationName = (
  installation: Pick<InstallationDto, 'kind' | 'organization'>,
  word = 'Монтаж',
) =>
  `${word} (${INSTALLATION_KIND_LABELS[installation.kind].toLowerCase()}, ${installation.organization.shortName})`;
