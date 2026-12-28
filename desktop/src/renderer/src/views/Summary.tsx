import { besidesFindings, reasonOf, type Reason } from '@core/domain/verdict';
import type { ScanOk } from '@shared/types';
import { Disclosure } from '../components/Disclosure';
import { Icon } from '../components/Icon';
import { beatsOf, Pulse, type Beat } from '../components/Pulse';
import type { Progress } from '../hooks/useReady';
import { useApp } from '../lib/app-context';
import { sectionsOf, NO_FILTERS } from '../lib/findings';
import { listed, type T } from '../lib/i18n';
import { CHECK_LABELS, todosOf, type Judgement, type Todo } from '../lib/judgement';
import { keyedText } from '../lib/keyed';
import { basename } from '../lib/layers';

interface Props {
  data: ScanOk;
  judgement: Judgement;
  progress: Progress | null;
  onCheckAll: () => void;
  onCancel: () => void;
  /** Lleva a los hallazgos, abiertos en ese grupo */
  onSelect: (key: string | null) => void;
  onPublish: () => void;
  onSettings: () => void;
}

const HEADLINES = { ready: 'verdictReady', 'not-ready': 'verdictNotReady', unchecked: 'verdictUnchecked' } as const;

/** Una frase que explica el veredicto. Cuál, lo decide la misma función que en la terminal. */
function reasonFor({ state, counts, failed, missing, blindSpots, isComplete }: Judgement, { result }: ScanOk, { t, lang }: { t: T; lang: 'es' | 'en' }): string {
  const names = (ids: typeof failed) => listed(ids.filter((id) => id !== 'scan').map((id) => t(CHECK_LABELS[id]).toLowerCase()), lang);
  const alsoFailed = besidesFindings(failed);
  const texts: Record<Reason, () => string> = {
    blocks: () => [counts.blocks === 1 ? t('whyBlocksOne') : t('whyBlocks', counts.blocks), ...(alsoFailed.length > 0 ? [t('whyAlsoFailed', names(alsoFailed))] : [])].join(' '),
    failed: () => t('whyFailed', names(failed)),
    ready: () => result.source && !result.source.isDirty ? t('whyReady', result.source.commit) : t('whyReadyDirty'),
    blind: () => t('whyBlind'),
    review: () => counts.review === 1 ? t('whyReviewOne') : t('whyReview', counts.review),
    quick: () => t('whyQuick'),
    missing: () => t('whyMissing', names(missing)),
  };
  return texts[reasonOf({ state, counts, failed }, { blindSpots, isComplete })]();
}

function TodoItem({ todo, titles, onSelect }: { todo: Todo; titles: ScanOk['titles']; onSelect: Props['onSelect'] }) {
  const { t } = useApp();
  if (todo.kind === 'check') {
    const { id, status, detail, output } = todo.check;
    return (
      <li>
        <details className="todo">
          <summary>
            <Icon name={status === 'failed' ? 'cross' : 'alert'} />
            <span className="todo-text">{t(status === 'failed' ? 'failedCheck' : 'missingCheck', t(CHECK_LABELS[id]).toLowerCase())}</span>
            <span className="todo-where">{detail}</span>
          </summary>
          {output && <pre className="output selectable">{output}</pre>}
        </details>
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
function BlindItem({ count, onSettings }: { count: number; onSettings: () => void }) {
  const { t } = useApp();
  return (
    <li>
      <button className="todo" onClick={onSettings}><Icon name="alert" /><span className="todo-text">{t('blindTodo')}</span><span className="todo-where">{count}</span><Icon name="chevron" /></button>
    </li>
  );
}

function MainAction({ judgement: { state, counts, isComplete }, onCheckAll, onSelect, onPublish }: Pick<Props, 'judgement' | 'onCheckAll' | 'onSelect' | 'onPublish'>) {
  const { t } = useApp();
  const again = <button className="btn large quiet" onClick={onCheckAll}>{t(isComplete ? 'checkAgain' : 'checkAll')}</button>;
  if (counts.blocks > 0) return <><button className="btn large primary" onClick={() => onSelect(null)}>{t('seeBlocking')}</button>{again}</>;
  if (state === 'ready') return <><button className="btn large primary" onClick={onPublish}>{t('goPublish')}</button>{again}</>;
  if (isComplete && counts.review > 0) return <><button className="btn large primary" onClick={() => onSelect(null)}>{t('seeReview')}</button>{again}</>;
  return <>
    <button className="btn large primary" onClick={onCheckAll}>{t(isComplete ? 'checkAgain' : 'checkAll')}</button>
    <p className="hint">{t('checkAllHint')}</p>
  </>;
}

/** Los pasos que ya terminaron, los que corren y los que esperan su turno. */
function beatsDuring({ running, done }: Progress, { checks }: Judgement): Beat[] {
  const finished = new Map(beatsOf(done).map((beat) => [beat.id, beat]));
  return checks.map(({ id }) => finished.get(id) ?? { id, status: running.includes(id) ? 'running' : 'missing' });
}

function CheckList({ checks, limits }: Pick<Judgement, 'checks' | 'limits'>) {
  const { t } = useApp();
  const icons = { passed: 'check', failed: 'cross', missing: 'wait', 'not-applicable': 'wait' } as const;
  return <>
    <ul className="plain-list">
      {checks.map(({ id, status, detail }) => (
        <li key={id} className={`check ${status}`}><Icon name={icons[status]} /><strong>{t(CHECK_LABELS[id])}</strong><span>{detail || (status === 'missing' ? t('checkNotRun') : '')}</span></li>
      ))}
    </ul>
    {limits.length > 0 && <><h3>{t('limitsTitle')}</h3><ul className="plain-list">{limits.map((limit) => <li key={limit}>{limit}</li>)}</ul></>}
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

export function Summary({ data, judgement, progress, onCheckAll, onCancel, onSelect, onPublish, onSettings }: Props) {
  const { t, lang } = useApp();
  const { first, rest } = todosOf(data, judgement);
  const { strengths, proposal } = data;
  const isRunning = progress !== null;
  return (
    <div className="page">
      <div className="summary">
        <section data-tour="verdict" aria-live="polite">
          <h2 className={`verdict ${isRunning ? 'running' : judgement.state}`}>{t(isRunning ? 'verdictRunning' : HEADLINES[judgement.state])}</h2>
          <p className="reason">{isRunning ? t('whyRunning') : reasonFor(judgement, data, { t, lang })}</p>
        </section>
        <Pulse beats={isRunning ? beatsDuring(progress, judgement) : beatsOf(judgement.checks)} />
        {!isRunning && (first.length > 0 || judgement.blindSpots > 0) && (
          <section className="todos">
            <h3>{t('fixFirst')}</h3>
            <ol>{first.map((todo) => <TodoItem key={todo.key} todo={todo} titles={data.titles} onSelect={onSelect} />)}{judgement.blindSpots > 0 && <BlindItem count={judgement.blindSpots} onSettings={onSettings} />}</ol>
            {rest > 0 && <button className="link more-todos" onClick={() => onSelect(null)}>{t('moreToFix', rest)}</button>}
          </section>
        )}
        <div className="main-action">
          {isRunning
            ? <button className="btn large" onClick={onCancel}>{t('cancel')}</button>
            : <MainAction judgement={judgement} onCheckAll={onCheckAll} onSelect={onSelect} onPublish={onPublish} />}
        </div>
        <div className="extras">
          {strengths.length > 0 && (
            <Disclosure title={t('strengthsTitle')} count={strengths.length}>
              <ul className="plain-list good">{keyedText(strengths).map(({ key, item }) => <li key={key}><Icon name="check" />{item}</li>)}</ul>
            </Disclosure>
          )}
          <Later data={data} onSelect={onSelect} />
          <Disclosure title={t('checksTitle')}><CheckList checks={judgement.checks} limits={judgement.limits} /></Disclosure>
        </div>
        {proposal && (
          <p className="notice">
            {t(proposal === 'detected' ? 'proposalDetected' : 'proposalNone')} <button className="link" onClick={onSettings}>{t('proposalAction')}</button>
          </p>
        )}
      </div>
    </div>
  );
}
