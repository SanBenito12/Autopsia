import { besidesFindings, ProofId, Reason, reasonOf, Verdict } from '../domain/verdict';
import { AnalysisIssue, SourceVersion, Technology } from '../domain/types';
import { getLocale, MessageKey, t } from '../shared/i18n';

const MAIN_TECHNOLOGIES = 4;

/** Un veredicto y lo que hace falta para contarlo. */
export interface Judged {
  verdict: Verdict;
  source?: SourceVersion;
  technologies?: Technology[];
  /** Partes del código que no se pudieron leer */
  blindSpots: AnalysisIssue[];
  /** Ya se corrieron los tests y demás con este código */
  isComplete: boolean;
}

export const listed = (items: string[]): string => new Intl.ListFormat(getLocale(), { type: 'conjunction' }).format(items);

export const checkName = (id: ProofId): string => t(`verify.step.${id}`);
const checkNames = (ids: ProofId[]): string => listed(ids.map((id) => checkName(id).toLowerCase()));

const isSaved = (source: SourceVersion | undefined): source is SourceVersion => source !== undefined && !source.isDirty;

/** Una frase que explica el veredicto. */
export function reasonText({ verdict, source, blindSpots, isComplete }: Judged): string {
  const { counts, failed, missing } = verdict;
  const alsoFailed = besidesFindings(failed);
  const amount = (code: MessageKey, one: MessageKey, count: number) => count === 1 ? t(one) : t(code, { p0: count });
  const sentences: Record<Reason, () => string> = {
    blocks: () => [amount('verdict.why.blocks', 'verdict.why.blocksOne', counts.blocks), ...(alsoFailed.length > 0 ? [t('verdict.why.alsoFailed', { p0: checkNames(alsoFailed) })] : [])].join(' '),
    failed: () => t('verdict.why.failed', { p0: checkNames(failed) }),
    ready: () => isSaved(source) ? t('verdict.why.ready', { p0: source.commit }) : t('verdict.why.readyDirty'),
    blind: () => t('verdict.why.blind'),
    review: () => amount('verdict.why.review', 'verdict.why.reviewOne', counts.review),
    quick: () => t('verdict.why.quick'),
    missing: () => t('verdict.why.missing', { p0: checkNames(missing) }),
  };
  return sentences[reasonOf(verdict, { blindSpots: blindSpots.length, isComplete })]();
}

const technologyName = ({ name, version }: Technology): string => version ? `${name} ${version}` : name;

/** Con qué está hecho el proyecto. */
export const stackText = ({ technologies = [] }: Pick<Judged, 'technologies'>): string => listed(technologies.slice(0, MAIN_TECHNOLOGIES).map(technologyName));

/** Qué versión del código se miró. */
export function sourceText({ source }: Pick<Judged, 'source'>): string {
  if (!source) return '';
  const { branch, commit, isDirty } = source;
  const place = branch ? t('verdict.branch', { p0: branch, p1: commit }) : t('verdict.commit', { p0: commit });
  return isDirty ? `${place}, ${t('verdict.dirty')}` : place;
}
