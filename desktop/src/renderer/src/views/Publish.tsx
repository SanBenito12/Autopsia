import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import type { BranchPair, CommitSummary, ReleaseResponse, ReleaseView } from '@shared/types';
import { Disclosure } from '../components/Disclosure';
import { Icon } from '../components/Icon';
import { useApp } from '../lib/app-context';
import { keyed, keyedText } from '../lib/keyed';
import { api } from '../platform/api';
import { readPreference, savePreference } from '../platform/preferences';
import { Loading, Problem } from './states';

const LISTED = 30;
const OLD_FETCH_DAYS = 3;
/** Nada va en verde: comparar ramas no demuestra que lo que se publica funcione. */
const TONES = { nothing: 'unchecked', clear: 'unchecked', behind: 'unchecked', conflicts: 'not-ready', problems: 'not-ready' } as const;

const preferenceOf = (root: string): string => `branches:${root}`;

function savedBranches(root: string): BranchPair {
  try {
    return JSON.parse(readPreference(preferenceOf(root)) ?? '{}') as BranchPair;
  } catch {
    return {}; // una preferencia rota vale lo mismo que ninguna
  }
}

/** Compara las ramas al abrir la pantalla y cada vez que se eligen otras. */
function useRelease(root: string) {
  const { lang, report } = useApp();
  const [branches, setBranches] = useState<BranchPair>(() => savedBranches(root));
  const [response, setResponse] = useState<ReleaseResponse | null>(null);
  const latest = useRef(0);

  const run = useCallback(() => {
    const request = ++latest.current;
    setResponse(null);
    api.release(root, branches, lang).then((answer) => {
      if (latest.current !== request) return;
      setResponse(answer.ok ? answer.value : { ok: false, error: answer.message, branches: [] });
    }).catch(report);
  }, [root, branches, lang, report]);
  useEffect(run, [run]);

  const choose = (next: BranchPair) => {
    savePreference(preferenceOf(root), JSON.stringify(next));
    setBranches(next);
  };
  return { branches, response, run, choose };
}

function BranchSelect({ label, value, names, onChange }: { label: string; value: string; names: string[]; onChange: (name: string) => void }) {
  return (
    <label>{label}
      <select value={value} onChange={(event) => onChange(event.target.value)}>
        {!names.includes(value) && <option value={value}>{value || '—'}</option>}
        {names.map((name) => <option key={name}>{name}</option>)}
      </select>
    </label>
  );
}

function Steps({ steps }: Pick<ReleaseView, 'steps'>) {
  const { t, toast, report } = useApp();
  if (steps.length === 0) return null;
  const copy = (commands: string[]) => { navigator.clipboard.writeText(commands.join('\n')).then(() => toast(t('copiedCommands'))).catch(report); };
  return (
    <section>
      <h3>{t('steps')}</h3>
      <ol className="steps">
        {steps.map(({ text, commands, link }) => (
          <li key={text}>
            <p>{text}</p>
            {commands.length > 0 && <div className="commands"><pre className="code selectable">{commands.join('\n')}</pre><button className="btn" onClick={() => copy(commands)}>{t('copyCommands')}</button></div>}
            {link && <a className="link" href={link} target="_blank" rel="noreferrer">{t('openLink')}</a>}
          </li>
        ))}
      </ol>
    </section>
  );
}

function Listed({ title, items }: { title: string; items: { key: string; content: ReactNode }[] }) {
  const { t } = useApp();
  if (items.length === 0) return null;
  return (
    <Disclosure title={title} count={items.length}>
      <ul className="plain-list selectable">{items.slice(0, LISTED).map(({ key, content }) => <li key={key}>{content}</li>)}</ul>
      {items.length > LISTED && <p className="hint">{t('andMore', items.length - LISTED)}</p>}
    </Disclosure>
  );
}

const texts = (items: string[]) => keyedText(items).map(({ key, item }) => ({ key, content: <code>{item}</code> }));
const commits = (items: CommitSummary[]) => items.map(({ hash, title }) => ({ key: hash, content: title }));

function Details({ release, root }: { release: ReleaseView; root: string }) {
  const { t, report } = useApp();
  const { from, to, conflicts, blocking, incoming, missing, preparation } = release;
  return (
    <div className="extras">
      <Listed title={t('conflictsTitle')} items={conflicts.map(({ file, incoming: mine, existing }) => ({
        key: file,
        content: <><code>{file}</code>{existing && <span className="hint">{t('inBranch', to, existing.title)}</span>}{mine && <span className="hint">{t('inBranch', from, mine.title)}</span>}</>,
      }))} />
      <Listed title={t('blockingTitle')} items={keyed(blocking, ({ file, line, message }) => `${file}:${line}:${message}`).map(({ key, item: { file, line, message } }) => ({
        key, content: <>{message}<button className="link hint" onClick={() => { api.openInEditor(root, file, line).catch(report); }}>{file}{line ? `:${line}` : ''}</button></>,
      }))} />
      <Listed title={t('variablesTitle')} items={texts(preparation.variables)} />
      <Listed title={t('migrationsTitle')} items={texts(preparation.migrations)} />
      <Listed title={t('routesTitle')} items={texts(preparation.removedRoutes)} />
      <Listed title={t('missingTitle', to)} items={commits(missing)} />
      <Listed title={t('incomingTitle')} items={commits(incoming)} />
    </div>
  );
}

function Outcome({ release, root }: { release: ReleaseView; root: string }) {
  const { t } = useApp();
  const { state, headline, isEmpty, blocking, review, later, resolved, onlyMerges, daysSinceFetch = 0, steps } = release;
  const effects = isEmpty ? [] : [
    ...(blocking.length === 0 ? [t('noneAdded')] : []),
    ...(review > 0 ? [t('reviewAdded', review)] : []),
    ...(later > 0 ? [t('laterAdded', later)] : []),
    ...(resolved > 0 ? [t('resolvedByRelease', resolved)] : []),
  ];
  return <>
    <h2 className={`headline ${TONES[state]}`}>{headline}</h2>
    {effects.length > 0 && <p className="reason">{effects.join(' ')}</p>}
    {onlyMerges && <p className="notice">{t('onlyMerges')}</p>}
    {daysSinceFetch >= OLD_FETCH_DAYS && <p className="notice">{t('oldFetch', daysSinceFetch)}</p>}
    <Steps steps={steps} />
    <Details release={release} root={root} />
  </>;
}

/** De la rama en la que trabajas a la que se publica. Solo lee. */
export function Publish({ root }: { root: string }) {
  const { t } = useApp();
  const { branches, response, run, choose } = useRelease(root);
  const names = response === null ? [] : response.ok ? response.release.branches : response.branches;
  const known: BranchPair = response?.ok ? response.release : branches;
  const [from, to] = [known.from ?? '', known.to ?? ''];
  return (
    <div className="page">
      <div className="publish">
        <div className="branches">
          <BranchSelect label={t('publishFrom')} value={from} names={names} onChange={(next) => choose({ from: next, to: to || undefined })} />
          <BranchSelect label={t('publishTo')} value={to} names={names} onChange={(next) => choose({ from: from || undefined, to: next })} />
          <button className="btn icon-only" aria-label={t('compareAgain')} title={t('compareAgain')} disabled={response === null} onClick={run}><Icon name="refresh" /></button>
        </div>
        {response === null && <Loading text={t('publishing')} />}
        {response?.ok === false && <Problem title={t('notComparable')} body={response.error} />}
        {response?.ok && <Outcome release={response.release} root={root} />}
        <p className="hint">{t('readOnly')}</p>
      </div>
    </div>
  );
}
