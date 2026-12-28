import { acceptedOf, FindingGroup, groupFindings, publishingFindings, Weight } from '../../domain/verdict';
import { ScanResult } from '../../domain/types';
import { MessageKey, present, t, titleOf } from '../../shared/i18n';
import { quickJudgement, sharedAdvice } from '../report/summary';
import { reasonText, sourceText, stackText } from '../verdict-text';

interface Place {
  file: string;
  line?: number;
  message: string;
  /** Solo cuando no es el mismo en todos los sitios */
  advice?: string;
}
interface Group {
  title: string;
  rule: string;
  advice?: string;
  places: Place[];
}
export interface Section {
  id: Weight | 'accepted';
  title: string;
  groups: Group[];
}

function groupView({ code, rule, violations }: FindingGroup): Group {
  const advice = sharedAdvice(violations);
  const places = violations.map((violation) => {
    const { file, line, message, detail } = present(violation);
    return { file, line, message, ...(!advice && detail && { advice: detail }) };
  });
  return { title: titleOf(code, places[0].message), rule, places, ...(advice && { advice }) };
}

const TITLES: Record<Weight, MessageKey> = { blocks: 'section.blocks', review: 'section.review', later: 'section.later' };

/** Los hallazgos en el orden de la app, ya traducidos. */
export function sectionsOf(result: ScanResult): Section[] {
  const groups = groupFindings(publishingFindings(result));
  const weights: Weight[] = ['blocks', 'review', 'later'];
  return [
    ...weights.map((id): Section => ({ id, title: t(TITLES[id]), groups: groups.filter(({ weight }) => weight === id).map(groupView) })),
    { id: 'accepted' as const, title: t('section.accepted'), groups: groupFindings(acceptedOf(result)).map(groupView) },
  ].filter((section) => section.groups.length > 0);
}

/** Lo que se lee antes que nada. */
export function openingOf(result: ScanResult): { state: string; verdict: string; reason: string; about: string[] } {
  const judged = quickJudgement(result);
  const { state } = judged.verdict;
  return { state, verdict: t(`verdict.${state}`), reason: reasonText(judged), about: [stackText(judged), sourceText(judged)].filter(Boolean) };
}
