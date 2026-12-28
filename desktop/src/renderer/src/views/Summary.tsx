import { besidesFindings, reasonOf, type Reason } from '@core/domain/verdict';
import { useState } from 'react';
import type { ProofId, RemedyKind, ScanOk } from '@shared/types';
import { CheckPanel, type CheckActions } from '../components/CheckPanel';
import { Disclosure } from '../components/Disclosure';
import { Icon } from '../components/Icon';
import { beatsOf, Pulse, type Beat } from '../components/Pulse';
import type { Progress } from '../hooks/useReady';
import { useApp } from '../lib/app-context';
import { sectionsOf, NO_FILTERS } from '../lib/findings';
import { listed, type T } from '../lib/i18n';
import { CHECK_LABELS, isBuildPending, todosOf, type Judgement, type Todo } from '../lib/judgement';
import { keyedText } from '../lib/keyed';
import { basename } from '../lib/layers';

interface Props {
  root: string;
  data: ScanOk;
  judgement: Judgement;
  progress: Progress | null;
  /** Lo que se está preparando en el equipo para poder comprobar */
  fixing: RemedyKind | null;
  /** La comprobación completa corre sola en este proyecto */
  isAutoCheck: boolean;
  checkActions: CheckActions;
  onCheckAll: () => void;
  onCancel: () => void;
  /** Lleva a los hallazgos, abiertos en ese grupo */
  onSelect: (key: string | null) => void;
  onPublish: () => void;
  /** Ausente al mirar otra rama: los ajustes son de la carpeta */
  onSettings?: () => void;
}

const HEADLINES = { ready: 'verdictReady', 'not-ready': 'verdictNotReady', review: 'verdictReview', unchecked: 'verdictUnchecked' } as const;

/** Una frase que explica el veredicto. Cuál, lo decide la misma función que en la terminal. */
function reasonFor(judgement: Judgement, { result }: ScanOk, { t, lang }: { t: T; lang: 'es' | 'en' }): string {
  const { state, counts, failed, missing, blindSpots, isComplete } = judgement;
  const names = (ids: typeof failed) => listed(ids.filter((id) => id !== 'scan').map((id) => t(CHECK_LABELS[id]).toLowerCase()), lang);
  const alsoFailed = besidesFindings(failed);
  const texts: Record<Reason, () => string> = {
    blocks: () => [counts.blocks === 1 ? t('whyBlocksOne') : t('whyBlocks', counts.blocks), ...(alsoFailed.length > 0 ? [t('whyAlsoFailed', names(alsoFailed))] : [])].join(' '),
    failed: () => t('whyFailed', names(failed)),
    ready: () => result.source && !result.source.isDirty ? t('whyReady', result.source.commit) : t('whyReadyDirty'),
    blind: () => t('whyBlind'),
    review: () => counts.review === 1 ? t('whyReviewOne') : t('whyReview', counts.review),
    quick: () => t('whyQuick'),
    missing: () => isBuildPending(judgement) ? t('whyBuild') : t('whyMissing', names(missing)),
  };
  return texts[reasonOf({ state, counts, failed }, { blindSpots, isComplete })]();
}

function TodoItem({ todo, titles, onSelect, onCheck }: { todo: Todo; titles: ScanOk['titles']; onSelect: Props['onSelect']; onCheck: (id: ProofId) => void }) {
  const { t } = useApp();
  if (todo.kind === 'check') {
    const { id, status, detail } = todo.check;
    return (
      <li>
        <button className="todo" onClick={() => onCheck(id)}>
          <Icon name={status === 'failed' ? 'cross' : 'alert'} />
          <span className="todo-text">{t(status === 'failed' ? 'failedCheck' : 'missingCheck', t(CHECK_LABELS[id]).toLowerCase())}</span>
          <span className="todo-where">{detail}</span>
          <Icon name="chevron" />
        </button>
      </li>
    );
  }
  const { group: { code, weight, violations } } = todo;
  const [only] = violations;
  const files = new Set(violations.map(({ file }) => file)).size;
  const isRepeated = violations.length > 1;
  const where = files === 1 ? t('inOneFile', violations.length) : t('inFiles', violations.length, files);
  return (
    <li>
      <button className="todo" onClick={() => onSelect(todo.key)}>
        <Icon name={weight === 'blocks' ? 'cross' : 'alert'} />
        <span className="todo-text">{titles[code]}</span>
        <span className="todo-where" title={isRepeated ? undefined : `${only.file}: ${only.message}`}>{isRepeated ? where : basename(only.file)}</span>
        <Icon name="chevron" />
      </button>
    </li>
  );
}

/** Código que nadie leyó: sin saber qué es, no se puede decir «Listo». */
function BlindItem({ count, onSettings }: { count: number; onSettings?: () => void }) {
  const { t } = useApp();
  const text = <><Icon name="alert" /><span className="todo-text">{t('blindTodo')}</span><span className="todo-where">{count}</span></>;
  return <li>{onSettings ? <button className="todo" onClick={onSettings}>{text}<Icon name="chevron" /></button> : <div className="todo">{text}</div>}</li>;
}

type ActionProps = Pick<Props, 'data' | 'judgement' | 'isAutoCheck' | 'checkActions' | 'onCheckAll' | 'onSelect' | 'onPublish'>;

/** Lo siguiente que conviene hacer. Mientras no se haya corrido todo, es correrlo. */
function MainAction({ data, judgement, isAutoCheck, checkActions, onCheckAll, onSelect, onPublish }: ActionProps) {
  const { t } = useApp();
  const { state, counts, isComplete } = judgement;
  const primary = (label: string, run: () => void) => <button className="btn large primary" onClick={run}>{label}</button>;
  const quiet = (label: string, run: () => void) => <button className="btn large quiet" onClick={run}>{label}</button>;
  const problems = counts.blocks > 0 ? t('seeBlocking') : counts.review > 0 ? t('seeReview') : null;
  const see = () => onSelect(null);
  // Otra rama solo se lee: correrla exige tener sus archivos en la carpeta
  if (data.version) return <>{problems && primary(problems, see)}<p className="hint">{t('viewingLimits')}</p></>;
  if (!isComplete) return <>
    {primary(t('checkAll'), onCheckAll)}
    {problems && quiet(problems, see)}
    <p className="hint">{t(isAutoCheck ? 'checkAllHint' : 'checkAllFirst')}</p>
  </>;
  const again = quiet(t('checkAgain'), onCheckAll);
  if (state === 'ready') return <>{primary(t('goPublish'), onPublish)}{again}</>;
  if (problems) return <>{primary(problems, see)}{again}</>;
  if (isBuildPending(judgement)) return <>{primary(t('buildNow'), () => checkActions.run('build'))}<p className="hint">{t('buildHint')}</p></>;
  return primary(t('checkAgain'), onCheckAll);
}

/** Los pasos que ya terminaron, los que corren y los que esperan su turno. */
function beatsDuring({ running, done }: Progress, { checks }: Judgement): Beat[] {
  const finished = new Map(beatsOf(done).map((beat) => [beat.id, beat]));
  return checks.map(({ id }) => finished.get(id) ?? { id, status: running.includes(id) ? 'running' : 'missing' });
}

function Limits({ limits }: Pick<Judgement, 'limits'>) {
  const { t } = useApp();
  return <>
    {limits.length > 0 && <ul className="plain-list">{limits.map((limit) => <li key={limit}>{limit}</li>)}</ul>}
    <p className="hint">{t('noGuarantee')}</p>
  </>;
}

function Later({ data, onSelect }: Pick<Props, 'data' | 'onSelect'>) {
  const { t } = useApp();
  const later = sectionsOf(data, NO_FILTERS).find(({ id }) => id === 'later');
  if (!later) return null;
  return (
    <Disclosure title={t('laterTitle')} count={later.total}>
      <ul className="plain-list">
        {later.rows.slice(0, 5).map(({ key, title, group }) => (
          <li key={key}><button className="link-row" onClick={() => onSelect(key)}><span>{title}</span><span className="count">{group.violations.length}</span></button></li>
        ))}
      </ul>
      {later.rows.length > 5 && <button className="btn" onClick={() => onSelect(later.rows[0].key)}>{t('seeAll')}</button>}
    </Disclosure>
  );
}

/** Lo que se dice arriba. Una comprobación en marcha no esconde lo que ya se sabe que impide publicar. */
function Headline({ data, judgement, isRunning }: Pick<Props, 'data' | 'judgement'> & { isRunning: boolean }) {
  const { t, lang } = useApp();
  const isWaiting = isRunning && judgement.state !== 'not-ready';
  return (
    <section data-tour="verdict" aria-live="polite">
      <h2 className={`verdict ${isWaiting ? 'running' : judgement.state}`}>{t(isWaiting ? 'verdictRunning' : HEADLINES[judgement.state])}</h2>
      <p className="reason">{isWaiting ? t('whyRunning') : reasonFor(judgement, data, { t, lang })}</p>
    </section>
  );
}

/** El pulso y, debajo, lo que pasó con el latido que se abrió. */
function Checks({ root, data, judgement, progress, fixing, checkActions, opened, onOpen }: Pick<Props, 'root' | 'data' | 'judgement' | 'progress' | 'fixing' | 'checkActions'> & { opened: ProofId | null; onOpen: (id: ProofId | null) => void }) {
  const isToReview = judgement.counts.review > 0 && judgement.blindSpots === 0;
  const beats = (progress ? beatsDuring(progress, judgement) : beatsOf(judgement.checks))
    .map((beat): Beat => isToReview && beat.id === 'scan' && beat.status === 'missing' ? { ...beat, status: 'review' } : beat);
  const check = progress?.done.find(({ id }) => id === opened) ?? judgement.checks.find(({ id }) => id === opened);
  return <>
    <Pulse beats={beats} selected={check?.id ?? null} onSelect={onOpen} />
    {check && <CheckPanel key={check.id} root={root} check={check} isBusy={progress !== null || fixing !== null} isReadOnly={data.version !== undefined} fixing={fixing} actions={checkActions} />}
  </>;
}

export function Summary({ root, data, judgement, progress, fixing, isAutoCheck, checkActions, onCheckAll, onCancel, onSelect, onPublish, onSettings }: Props) {
  const { t } = useApp();
  const [opened, setOpened] = useState<ProofId | null>(null);
  const { first, rest } = todosOf(data, judgement);
  const { strengths, proposal } = data;
  return (
    <div className="page">
      <div className="summary">
        <Headline data={data} judgement={judgement} isRunning={progress !== null} />
        <Checks root={root} data={data} judgement={judgement} progress={progress} fixing={fixing} checkActions={checkActions} opened={opened} onOpen={setOpened} />
        {(first.length > 0 || judgement.blindSpots > 0) && (
          <section className="todos">
            <h3>{t('fixFirst')}</h3>
            <ol>{first.map((todo) => <TodoItem key={todo.key} todo={todo} titles={data.titles} onSelect={onSelect} onCheck={setOpened} />)}{judgement.blindSpots > 0 && <BlindItem count={judgement.blindSpots} onSettings={onSettings} />}</ol>
            {rest > 0 && <button className="link more-todos" onClick={() => onSelect(null)}>{t('moreToFix', rest)}</button>}
          </section>
        )}
        <div className="main-action">
          {progress
            ? <><button className="btn large" onClick={onCancel}>{t('cancel')}</button><p className="hint">{t('whyRunning')}</p></>
            : <MainAction data={data} judgement={judgement} isAutoCheck={isAutoCheck} checkActions={checkActions} onCheckAll={onCheckAll} onSelect={onSelect} onPublish={onPublish} />}
        </div>
        <div className="extras">
          {strengths.length > 0 && (
            <Disclosure title={t('strengthsTitle')} count={strengths.length}>
              <ul className="plain-list good">{keyedText(strengths).map(({ key, item }) => <li key={key}><Icon name="check" />{item}</li>)}</ul>
            </Disclosure>
          )}
          <Later data={data} onSelect={onSelect} />
          {judgement.isComplete && <Disclosure title={t('limitsTitle')}><Limits limits={judgement.limits} /></Disclosure>}
        </div>
        {proposal && onSettings && (
          <p className="notice">
            {t(proposal === 'detected' ? 'proposalDetected' : 'proposalNone')} <button className="link" onClick={onSettings}>{t('proposalAction')}</button>
          </p>
        )}
      </div>
    </div>
  );
}
