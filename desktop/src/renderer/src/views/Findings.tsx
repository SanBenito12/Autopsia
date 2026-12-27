import { useEffect, useMemo, useState, useRef } from 'react';
import type { CodeSnippet, Lang, ReportComparison, ScanOk, Violation } from '@shared/types';
import { api } from '../platform/api';
import { errorMessage } from '../lib/errors';
import { ruleName, type T } from '../lib/i18n';
import { basename, dirname, displayPath } from '../lib/layers';
import type { PushToast } from '../components/Toasts';
import { buildFindingAiPrompt } from '../lib/ai-prompts';
import { guideFor, ignoreComment, rulesDocUrl } from '../lib/guides';
import { keyed, keyedText } from '../lib/keyed';

type Filter = 'all' | 'new' | 'tolerated';
export type Category = 'all' | 'arch' | 'perf' | 'safety' | 'ui';
const ARCH_RULES = new Set([
  'dependency-direction',
  'direct-data-access',
  'forbidden-external',
  'circular-deps',
  'feature-boundaries',
  'domain-purity',
]);
const PERF_RULES = new Set([
  'memory-leak',
  'render-bottleneck',
  'scrollview-map',
  'flatlist-performance',
]);
const SAFETY_RULES = new Set(['runtime-safety', 'react-hooks', 'bug-risk', 'security']);
const UI_RULES = new Set([
  'scrollview-map',
  'flatlist-performance',
  'component-size',
  'memory-leak',
  'render-bottleneck',
  'runtime-safety',
  'react-hooks',
  'bug-risk',
  'security',
  'clean-code',
]);
interface Item { v: Violation; tolerated: boolean; key: string }

export interface Filters {
  flow: string | null;
  category: Category;
  layer: string | null;
}

const categories = {
  all: 'categoryAll', arch: 'categoryArch', perf: 'categoryPerf', safety: 'categorySafety', ui: 'categoryUi',
} as const;

interface Props {
  t: T;
  lang: Lang;
  data: ScanOk;
  root: string;
  toast: PushToast;
  onDoctor: () => void;
  filters: Filters;
  update: (next: Filters) => void;
}

export function Findings({ t, lang, data, root, toast, onDoctor, filters, update }: Props) {
  const { flow: flowFilter, layer, category } = filters;
  const { result } = data;
  const files = useMemo(() => new Map(result.graph.map(n => [n.path, n.layer])), [result]);
  const [lost, setLost] = useState(false);
  const [filter, setFilter] = useState<Filter>('all');
  const [query, setQuery] = useState('');
  const [selected, setSelected] = useState<string | null>(null);
  const [compared, setCompared] = useState<{ result: ScanOk['result']; value: ReportComparison } | null>(null);
  const comparison = compared?.result === result ? compared.value : null;
  const flowByFile = result.readiness?.flowByFile ?? {};
  const flows = result.readiness?.features ?? [];

  const items = useMemo<Item[]>(() => {
    const make = (list: Violation[] | undefined, tolerated: boolean) =>
      keyed(list ?? [], v => JSON.stringify([tolerated, v.rule, v.file, v.line, v.diagnostic]))
        .map(({ item: v, key }) => ({ v, tolerated, key }));
    return [...make(result.violations, false), ...make(result.tolerated, true)];
  }, [result]);

  const visible = useMemo(() => {
    const q = query.trim().toLowerCase();
    return items.filter(({ v, tolerated }) => {
      const catOk =
        category === 'all' ||
        (category === 'arch' && ARCH_RULES.has(v.rule)) ||
        (category === 'perf' && PERF_RULES.has(v.rule)) ||
        (category === 'safety' && SAFETY_RULES.has(v.rule)) ||
        (category === 'ui' && UI_RULES.has(v.rule));
      const flowOk = !flowFilter || flowByFile[v.file] === flowFilter;
      return (
        (!layer || files.get(v.file) === layer) && catOk &&
        flowOk &&
        (filter === 'all' || (filter === 'new') !== tolerated) &&
        (!q || v.rule.includes(q) || v.file.toLowerCase().includes(q) || v.message.toLowerCase().includes(q) || (v.detail ?? '').toLowerCase().includes(q))
      );
    });
  }, [items, filter, category, flowFilter, flowByFile, query, layer, files]);

  const groups = useMemo(() => {
    const map = new Map<string, Item[]>();
    for (const item of visible) map.set(item.v.rule, [...(map.get(item.v.rule) ?? []), item]);
    return [...map.entries()].sort((a, b) => b[1].length - a[1].length);
  }, [visible]);

  useEffect(() => {
    if (selected && !items.some(i => i.key === selected)) {
      setLost(true);
      setSelected(null);
    } else if (!lost && !visible.some(i => i.key === selected)) setSelected(visible[0]?.key ?? null);
  }, [visible, selected, items, lost]);

  const reset = () => {
    setFilter('all');
    setQuery('');
    setLost(false);
    update({ flow: null, layer: null, category: 'all' });
  };

  const ordered = useMemo(() => groups.flatMap(([, list]) => list), [groups]);
  const position = ordered.findIndex(item => item.key === selected);

  // Navegación con flechas por la lista
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement).closest('input,select,textarea,[role=tablist]') || (e.key !== 'ArrowDown' && e.key !== 'ArrowUp')) return;
      e.preventDefault();
      const index = position;
      const next = ordered[Math.min(ordered.length - 1, Math.max(0, index + (e.key === 'ArrowDown' ? 1 : -1)))];
      if (next) {
        setLost(false);
        setSelected(next.key);
        document.getElementById(`f-${next.key}`)?.scrollIntoView({ block: 'nearest' });
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [ordered, position]);

  const compare = async () => {
    const res = await api.compare(root, lang);
    if (!res.ok) toast(t('engineError', res.message), 'err');
    else if (res.value) setCompared({ result, value: res.value });
  };

  const issues = [...(result.analysis?.issues ?? []), ...(result.configWarnings ?? [])];
  const incomplete = result.analysis?.complete === false;
  const current = ordered[position];
  const detail = useRef<HTMLDivElement>(null);
  useEffect(() => { detail.current?.scrollTo(0, 0); }, [selected]);
  const goTo = (offset: number) => {
    const item = ordered[position + offset];
    if (!item) return;
    setSelected(item.key);
    document.getElementById(`f-${item.key}`)?.scrollIntoView({ block: 'nearest' });
  };

  if (items.length === 0) {
    return (
      <div className="clean-state"><div>
        <h2 className={incomplete ? 'warn' : ''}>{incomplete ? '⚠ ' + t('incomplete') : '✓ ' + t('cleanTitle')}</h2>
        <p>{incomplete ? t('checkCoverage') : t('cleanBody')}</p>
        {lost && <p role="status">{t('lostFile')}</p>}
        <button className="btn" onClick={onDoctor}>{t('tabDoctor')}</button>
        <button className="btn" onClick={compare}>{t('compare')}</button>
        {comparison && <p>{t('added', comparison.added.length)} · {t('resolved', comparison.resolved.length)} · {t('persistent', comparison.persistent.length)}</p>}
        {issues.length > 0 && <AnalysisNotes t={t} root={root} issues={issues} onDoctor={onDoctor} />}
      </div></div>
    );
  }

  return (
    <div className="findings">
      <div className="list-pane">
        <div className="toolbar">
          {layer && <button className="btn on" onClick={() => update({ ...filters, layer: null })}>{layer} ×</button>}
          <div className="seg" role="group">
            {(['all', 'new', 'tolerated'] as Filter[]).map((f) => (
              <button key={f} aria-pressed={filter === f} onClick={() => setFilter(f)}>
                {f === 'all' ? t('filterAll') : f === 'new' ? t('filterNew') : t('filterTolerated')}
              </button>
            ))}
          </div>
          <select className="flow-select" aria-label={t('categoryAll')} value={category}
            onChange={e => update({ ...filters, category: e.target.value as Category })}>
            {Object.entries(categories).map(([id, label]) => <option key={id} value={id}>{t(label)}</option>)}
          </select>
          {flows.length > 0 && (
            <select
              className="flow-select" aria-label={t('allFlows')}
              value={flowFilter ?? ''}
              onChange={(e) => update({ ...filters, flow: e.target.value || null })}
            >
              <option value="">{t('allFlows')}</option>
              {flows.map((f) => (
                <option key={f.name} value={f.name}>
                  {f.name} ({f.architectureViolations + f.uiWarnings})
                </option>
              ))}
            </select>
          )}
          <input className="search" aria-label={t('search')} placeholder={t('search')} value={query} onChange={(e) => setQuery(e.target.value)} />
          <button className="btn quiet" onClick={compare}>{t('compare')}</button>
        </div>
        {comparison && (
          <div className="banner">
            <span className="t">{t('compareTitle')}</span>
            <span className="add">{t('added', comparison.added.length)}</span>
            <span className="res">{t('resolved', comparison.resolved.length)}</span>
            <span>{t('persistent', comparison.persistent.length)}</span>
            <button className="btn quiet x" onClick={() => setCompared(null)}>{t('dismiss')}</button>
          </div>
        )}
        {issues.length > 0 && <AnalysisNotes t={t} root={root} issues={issues} onDoctor={onDoctor} />}
        <div className="list" role="listbox">
          {groups.length === 0 && <div className="filter-empty">{t('noFindings')} <button className="btn" onClick={reset}>{t('clearFilters')}</button></div>}
          {groups.map(([rule, list]) => (
            <div className="group" key={rule}>
              <h3><span>{ruleName(lang, rule)}</span><span>{list.length}</span></h3>
              {list.map((item) => (
                <button key={item.key} id={`f-${item.key}`} role="option" className="finding"
                  aria-selected={item.key === selected} onClick={() => { setLost(false); setSelected(item.key); }}>
                  <span className={`bar ${item.tolerated ? 'tolerated' : item.v.severity}`} aria-hidden="true">
                    {item.tolerated ? '–' : item.v.severity === 'error' ? '×' : '!'}
                  </span>
                  <span style={{ minWidth: 0 }}>
                    <span className="file">{basename(item.v.file)}{item.v.line ? `:${item.v.line}` : ''} <span>{dirname(item.v.file)}</span></span>
                    <span className="msg">{item.v.message}</span>
                  </span>
                </button>
              ))}
            </div>
          ))}
        </div>
      </div>
      <div className="detail" ref={detail}>
        {current ? <Detail position={position} count={ordered.length} goTo={goTo} t={t} lang={lang} item={current} root={root} toast={toast} /> : <p className="placeholder" role="status">{lost ? t('lostFile') : t('selectFinding')}</p>}
      </div>
    </div>
  );
}

type DetailProps = Pick<Props, 't' | 'lang' | 'root' | 'toast'> & {
  item: Item; position: number; count: number; goTo: (offset: number) => void;
};

function Detail({ t, lang, item, root, toast, position, count, goTo }: DetailProps) {
  const { v, tolerated } = item;
  const guide = guideFor(lang, v);
  const [snippet, setSnippet] = useState<CodeSnippet | null>(null);

  useEffect(() => {
    let active = true;
    setSnippet(null);
    api.readSnippet(root, v.file, v.line)
      .then((res) => { if (active) setSnippet(res); })
      .catch((error) => toast(t('engineError', errorMessage(error)), 'err'));
    return () => {
      active = false;
    };
  }, [root, v.file, v.line, t, toast]);

  const copyIgnore = async () => {
    await navigator.clipboard.writeText(ignoreComment(lang, v));
    toast(t('copied', v.line ?? 1));
  };
  const copyAi = async () => {
    await navigator.clipboard.writeText(buildFindingAiPrompt(lang, root, v, snippet?.lines));
    toast(t('copiedAiPrompt'), 'ok');
  };
  const chain = v.rule === 'circular-deps' && v.detail?.includes(' → ') ? v.detail.split(' → ') : null;
  return (
    <div className="selectable">
      <div className="detail-head">
        <div className="tags">
          <span className="tag">{ruleName(lang, v.rule)}</span><code>{v.rule}</code>
          <span className={`tag ${v.severity}`}>{v.severity === 'error' ? t('error') : t('warning')}</span>
          <span className={`tag ${tolerated ? '' : 'new'}`}>{tolerated ? t('isTolerated') : t('isNew')}</span>
        </div>
        <div className="diagnostic-step">
          <button className="btn" aria-label={t('previousFinding')} disabled={position === 0} onClick={() => goTo(-1)}>‹</button>
          {position + 1}/{count}
          <button className="btn" aria-label={t('nextFinding')} disabled={position + 1 === count} onClick={() => goTo(1)}>›</button>
        </div>
      </div>
      <h2>{basename(v.file)}</h2>
      <p className="where mono">{v.file}{v.line ? ` · ${t('line', v.line)}` : ''}</p>
      <p className="msg">{v.message}</p>
      {PERF_RULES.has(v.rule) && <aside className="risk-note"><strong>{t('staticRisk')}</strong>{t('riskBody')}</aside>}
      {chain ? (
        <>
          <p className="sub">{t('chain')}</p>
          <ol className="chain mono">{keyedText(chain).map(({ key, item }) => <li key={key}>{item}</li>)}</ol>
        </>
      ) : v.detail ? <p className="sub">{v.detail}</p> : null}
      {snippet && snippet.lines.length > 0 && (
        <div className="live-snippet">
          <span className="code-label">{t('liveSnippetTitle')}</span>
          <div className="snippet-lines mono">
            {snippet.lines.map((l) => (
              <div key={l.num} className={`snippet-line ${l.active ? 'active' : ''}`}>
                <span className="ln">{l.num}</span>
                <span className="lt">{l.text || ' '}</span>
              </div>
            ))}
          </div>
        </div>
      )}
      <div className="actions">
        <button className="btn primary" onClick={() => api.openInEditor(root, v.file, v.line)}>{t('openInEditor')}</button>
        <button className="btn" onClick={copyAi}>{t('copyAiPrompt')}</button>
        <button className="btn" onClick={() => api.revealInFinder(`${root}/${v.file}`)}>{t('reveal')}</button>
      </div>
      {guide && (
        <section className="guide">
          <h3>{t('howToFix')}</h3>
          {guide.hint && <p className="hint">{guide.hint}</p>}
          <ul>{keyedText(guide.fixes).map(({ key, item }) => <li key={key}>{item}</li>)}</ul>
          {(guide.badCode || guide.goodCode) && (
            <div className="code-diff">
              <h4>{t('codeExampleTitle')}</h4>
              {guide.badCode && (
                <div className="code-box bad">
                  <span className="code-label">{t('codeBadLabel')}</span>
                  <pre className="mono">{guide.badCode}</pre>
                </div>
              )}
              {guide.goodCode && (
                <div className="code-box good">
                  <span className="code-label">{t('codeGoodLabel')}</span>
                  <pre className="mono">{guide.goodCode}</pre>
                </div>
              )}
            </div>
          )}
          <h4>{t('whyMatters')}</h4>
          <p>{guide.why}</p>
          <pre className="mono">{ignoreComment(lang, v)}</pre>
          <div className="actions">
            <button className="btn" onClick={copyIgnore}>{t('copyIgnore')}</button>
            <a className="btn quiet" href={rulesDocUrl(lang, v.rule)} target="_blank" rel="noreferrer">{t('fullGuide')}</a>
          </div>
        </section>
      )}
    </div>
  );
}

function AnalysisNotes({ t, root, issues, onDoctor }: { t: T; root: string; issues: { message: string; file?: string; line?: number }[]; onDoctor?: () => void }) {
  return (
    <details className="notes">
      <summary>{t('analysisIssues')} ({issues.length})</summary>
      <ul className="selectable">
        {keyed(issues.slice(0, 30), (issue) => `${issue.file}:${issue.line}:${issue.message}`).map(({ key, item: issue }) => (
          <li key={key}>{issue.file ? <code title={issue.file}>{displayPath(root, issue.file)}{issue.line ? `:${issue.line}` : ''}</code> : null} {issue.message}</li>
        ))}
      </ul>
      {onDoctor && <button className="btn quiet" style={{ marginTop: 6 }} onClick={onDoctor}>{t('seeDoctor')}</button>}
    </details>
  );
}
