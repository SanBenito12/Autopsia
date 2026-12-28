import { Activity, useCallback, useRef, useState, type KeyboardEvent } from 'react';
import type { ComparisonView, ScanOk, Tab } from '@shared/types';
import { Icon } from '../components/Icon';
import { ProjectHeader, sourceName, type ProjectActions } from '../components/ProjectHeader';
import type { Project } from '../hooks/useProject';
import { useApp } from '../lib/app-context';
import { NO_FILTERS, sectionsOf, type Filters } from '../lib/findings';
import type { Key } from '../lib/i18n';
import type { Judgement } from '../lib/judgement';
import { basename } from '../lib/layers';
import { api } from '../platform/api';
import { Findings, type Selection } from './Findings';
import { ProjectMap } from './ProjectMap';
import { Publish } from './Publish';
import { Settings } from './Settings';
import { ScanStatus } from './states';
import { Summary } from './Summary';

const TABS: [Tab, Key][] = [['summary', 'tabSummary'], ['findings', 'tabFindings'], ['publish', 'tabPublish'], ['map', 'tabMap']];
const ARROWS: Record<string, number> = { ArrowRight: 1, ArrowLeft: -1 };

interface Props {
  root: string;
  project: Project;
  tab: Tab;
  onTab: (tab: Tab) => void;
  onPick: () => void;
  onRescan: () => void;
  onCheckAll: () => void;
  actions: Omit<ProjectActions, 'compare' | 'rename' | 'rescan'> & { rename: (name: string) => void };
}

function Tabs({ tab, onTab, blocking }: { tab: Tab; onTab: (tab: Tab) => void; blocking: number }) {
  const { t } = useApp();
  const bar = useRef<HTMLElement>(null);
  const move = (event: KeyboardEvent) => {
    const step = ARROWS[event.key];
    if (!step) return;
    const next = (TABS.findIndex(([id]) => id === tab) + step + TABS.length) % TABS.length;
    onTab(TABS[next][0]);
    bar.current?.querySelectorAll<HTMLElement>('[role=tab]')[next].focus();
  };
  const isSettings = tab === 'settings';
  return (
    <nav className="tabs" ref={bar}>
      <div role="tablist" aria-label={t('views')} onKeyDown={move}>
        {TABS.map(([id, label], index) => (
          <button key={id} role="tab" className="tab" data-tour={`tab-${id}`} aria-selected={tab === id} tabIndex={tab === id || (isSettings && index === 0) ? 0 : -1} onClick={() => onTab(id)}>
            {t(label)}{id === 'findings' && blocking > 0 && <span className="count bad">{blocking}</span>}
          </button>
        ))}
      </div>
      <button className={`btn quiet icon-only ${isSettings ? 'on' : ''}`} data-tour="settings" aria-label={t('settings')} title={t('settings')} aria-pressed={isSettings} onClick={() => onTab(isSettings ? 'summary' : 'settings')}><Icon name="gear" /></button>
    </nav>
  );
}

/** Pantallas que necesitan un análisis. El mapa y los hallazgos conservan su sitio al cambiar de pestaña. */
function Analyzed({ data, judgement, ...props }: Props & { data: ScanOk; judgement: Judgement; comparison: ComparisonView | null; onCloseComparison: () => void }) {
  const { root, project, tab, onTab, onCheckAll, comparison, onCloseComparison } = props;
  const { report } = useApp();
  const [filters, setFilters] = useState<Filters>(NO_FILTERS);
  const [selection, setSelection] = useState<Selection | null>(null);
  const showFindings = (row: string | null) => {
    setFilters(NO_FILTERS);
    const first = row ?? sectionsOf(data, NO_FILTERS)[0]?.rows[0]?.key;
    if (first) setSelection({ row: first, index: 0 });
    onTab('findings');
  };
  return <>
    {tab === 'summary' && (
      <Summary
        data={data} judgement={judgement} progress={project.progress} onCheckAll={onCheckAll} onCancel={() => { project.cancelCheck().catch(report); }}
        onSelect={showFindings} onPublish={() => onTab('publish')} onSettings={() => onTab('settings')}
      />
    )}
    <Activity mode={tab === 'findings' ? 'visible' : 'hidden'}>
      <Findings
        data={data} root={root} filters={filters} onFilters={setFilters} selection={selection} onSelect={setSelection}
        comparison={comparison} onCloseComparison={onCloseComparison} onSummary={() => onTab('summary')}
      />
    </Activity>
    <Activity mode={tab === 'map' ? 'visible' : 'hidden'}><ProjectMap data={data} root={root} /></Activity>
  </>;
}

function BranchNotice({ project, onRescan }: Pick<Props, 'project' | 'onRescan'>) {
  const { t } = useApp();
  const { movedTo, data } = project;
  const analyzed = data?.result.source;
  if (!movedTo || !analyzed) return null;
  return (
    <div className="banner strong" role="status">
      <p>{t('branchChanged', sourceName(movedTo, t), sourceName(analyzed, t))}</p>
      <button className="btn" onClick={onRescan}>{t('analyze')}</button>
    </div>
  );
}

export function ProjectView(props: Props) {
  const { root, project, tab, onTab, onPick, onRescan, actions } = props;
  const { t, lang, report } = useApp();
  const { scan, data, judgement, loading, watching, recents } = project;
  const [compared, setCompared] = useState<{ result: ScanOk['result']; value: ComparisonView } | null>(null);
  const comparison = compared?.result === data?.result ? compared?.value ?? null : null;

  const compare = useCallback(() => {
    if (!data) return;
    api.compare(root, lang).then((response) => {
      if (!response.ok) throw new Error(response.message);
      if (!response.value) return;
      setCompared({ result: data.result, value: response.value });
      onTab('findings');
    }).catch(report);
  }, [root, lang, data, onTab, report]);

  const hasCode = data !== null && data.result.totalFiles > 0;
  const configPath = scan.kind === 'fail' ? scan.error.configPath : data?.configPath;
  return <>
    <ProjectHeader
      root={root} name={recents.find((recent) => recent.root === root)?.name ?? basename(root)} data={data}
      isLoading={loading} isWatching={watching} actions={{ ...actions, rescan: onRescan, compare }}
    />
    <Tabs tab={tab} onTab={onTab} blocking={data?.verdict.counts.blocks ?? 0} />
    <BranchNotice project={project} onRescan={onRescan} />
    <main className="view" aria-label={t('views')}>
      {tab === 'settings' && <Settings root={root} data={data} configPath={configPath} hasConfig={!data?.proposal} onChanged={() => { onTab('summary'); onRescan(); }} />}
      {tab === 'publish' && <Publish root={root} />}
      {hasCode && judgement && <Analyzed {...props} data={data} judgement={judgement} comparison={comparison} onCloseComparison={() => setCompared(null)} />}
      {!hasCode && tab !== 'settings' && tab !== 'publish' && <ScanStatus scan={loading ? { kind: 'idle' } : scan} onRetry={onRescan} onSettings={() => onTab('settings')} onPick={onPick} />}
    </main>
  </>;
}
