import { describe, expect, it, vi } from 'vitest';
import { en as appEn } from '../desktop/src/renderer/src/lib/i18n/en';
import { es as appEs } from '../desktop/src/renderer/src/lib/i18n/es';
import { format } from '../src/shared/i18n';
import { makeT } from '../desktop/src/renderer/src/lib/i18n';
import { verdictEn } from '../src/shared/i18n/verdict-en';
import { verdictEs } from '../src/shared/i18n/verdict-es';

vi.mock('../desktop/src/renderer/src/platform/api', () => ({ isMac: false, api: {} }));

/** Quien ve el mismo resultado en la app, la terminal y GitHub tiene que leer lo mismo. */
const SAME = {
  verdictReady: 'verdict.ready', verdictNotReady: 'verdict.not-ready', verdictReview: 'verdict.review', verdictUnchecked: 'verdict.unchecked',
  whyBlocks: 'verdict.why.blocks', whyBlocksOne: 'verdict.why.blocksOne', whyFailed: 'verdict.why.failed', whyAlsoFailed: 'verdict.why.alsoFailed', whyQuick: 'verdict.why.quick',
  whyBlind: 'verdict.why.blind', whyReview: 'verdict.why.review', whyReviewOne: 'verdict.why.reviewOne', whyMissing: 'verdict.why.missing',
  whyReady: 'verdict.why.ready', whyReadyDirty: 'verdict.why.readyDirty', noGuarantee: 'verdict.promise', limitsTitle: 'verdict.limits',
  fixFirst: 'todo.title', moreToFix: 'todo.more', blindTodo: 'todo.blind', failedCheck: 'todo.failed', missingCheck: 'todo.missing',
  sectionBlocks: 'section.blocks', sectionReview: 'section.review', sectionLater: 'section.later', sectionAccepted: 'section.accepted', strengthsTitle: 'section.strengths',
} as const;

describe('las mismas palabras en todas partes', () => {
  it.each([['es', appEs, verdictEs], ['en', appEn, verdictEn]] as const)('%s', (_, app, core) => {
    const words = Object.keys(SAME) as (keyof typeof SAME)[];
    const inApp = words.map((key) => app[key].replace(/\{(\d)(?=[}|])/g, '{p$1'));
    expect(inApp).toEqual(words.map((key) => core[SAME[key]]));
  });
});

describe('singular y plural', () => {
  it('la palabra concuerda con el número en la terminal y en la app', () => {
    expect([1, 3].map((count) => format('release.incoming', { p0: count }, 'es'))).toEqual(['Se publicaría 1 cambio', 'Se publicarían 3 cambios']);
    expect([1, 3].map((count) => format('release.incoming', { p0: count }, 'en'))).toEqual(['1 change would be published', '3 changes would be published']);
    expect([1, 3].map((count) => makeT('es')('reviewAdded', count))).toEqual(['1 posible fallo nuevo por revisar.', '3 posibles fallos nuevos por revisar.']);
  });

  it('ningún texto se queda con las llaves a medias', () => {
    const texts = [appEs, appEn, verdictEs, verdictEn].flatMap((dictionary) => Object.values(dictionary));
    for (const text of texts) expect(text.replace(/\{p?\d(\|[^|{}]*\|[^|{}]*)?\}/g, '').replace('{{current}}', '').replace('{{total}}', '')).not.toMatch(/[{}|]/);
  });
});
