import type { TieInDto } from '@tu-registry/shared';

/** «Врізка (СВП)» or «Врізка (без врізання)». */
export const tieInName = (tieIn: Pick<TieInDto, 'organization'>, word = 'Врізка') =>
  `${word} (${tieIn.organization?.shortName ?? 'без врізання'})`;
