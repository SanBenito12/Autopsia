import { describe, expect, it, vi } from 'vitest';
import { en as appEn } from '../desktop/src/renderer/src/lib/i18n/en';
import { es as appEs } from '../desktop/src/renderer/src/lib/i18n/es';
import { verdictEn } from '../src/shared/i18n/verdict-en';
import { verdictEs } from '../src/shared/i18n/verdict-es';

vi.mock('../desktop/src/renderer/src/platform/api', () => ({ isMac: false, api: {} }));

/** Quien ve el mismo resultado en la app, la terminal y GitHub tiene que leer lo mismo. */
const SAME = {
  verdictReady: 'verdict.ready', verdictNotReady: 'verdict.not-ready', verdictUnchecked: 'verdict.unchecked',
  whyBlocks: 'verdict.why.blocks', whyBlocksOne: 'verdict.why.blocksOne', whyFailed: 'verdict.why.failed', whyQuick: 'verdict.why.quick',
  whyBlind: 'verdict.why.blind', whyReview: 'verdict.why.review', whyReviewOne: 'verdict.why.reviewOne', whyMissing: 'verdict.why.missing',
  whyReady: 'verdict.why.ready', whyReadyDirty: 'verdict.why.readyDirty', noGuarantee: 'verdict.promise', limitsTitle: 'verdict.limits',
  fixFirst: 'todo.title', moreToFix: 'todo.more', blindTodo: 'todo.blind', failedCheck: 'todo.failed', missingCheck: 'todo.missing',
  sectionBlocks: 'section.blocks', sectionReview: 'section.review', sectionLater: 'section.later', sectionAccepted: 'section.accepted', strengthsTitle: 'section.strengths',
} as const;

describe('las mismas palabras en todas partes', () => {
  it.each([['es', appEs, verdictEs], ['en', appEn, verdictEn]] as const)('%s', (_, app, core) => {
    const words = Object.keys(SAME) as (keyof typeof SAME)[];
    const inApp = words.map((key) => app[key].replace(/\{(\d)\}/g, '{p$1}'));
    expect(inApp).toEqual(words.map((key) => core[SAME[key]]));
  });
});
