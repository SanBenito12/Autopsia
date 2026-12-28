import { t } from './index';

const KINDS = ['blocks', 'review', 'later'] as const;

/** «2 impiden publicar, 3 por revisar, 5 pueden esperar», sin nombrar lo que no hay. */
export const countsText = (counts: Record<(typeof KINDS)[number], number>): string =>
  KINDS.filter((kind) => counts[kind] > 0).map((kind) => t(`count.${kind}`, { p0: counts[kind] })).join(', ');
