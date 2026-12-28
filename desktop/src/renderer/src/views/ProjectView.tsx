import { Activity, useCallback, useRef, useState, type KeyboardEvent } from 'react';
import type { ComparisonView, ProofId, ScanOk, Tab } from '@shared/types';
import { Icon } from '../components/Icon';
import type { CheckActions } from '../components/CheckPanel';
import { ProjectHeader, type ProjectActions } from '../components/ProjectHeader';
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
  /** Comprueba todo, o solo eso */
  onCheck: (only?: ProofId) => void;
  actions: Omit<ProjectActions, 'compare' | 'rename' | 'rescan'> & { rename: (name: string) => void };
}

function Tabs({ tab, onTab, blocking, hasSettings }: { tab: Tab; onTab: (tab: Tab) => void; blocking: number; hasSettings: boolean }) {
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
      <button className={`btn quiet icon-only ${isSettings ? 'on' : ''}`} data-tour="settings" aria-label={t('settings')} title={t('settings')} aria-pressed={isSettings} disabled={!hasSettings} onClick={() => onTab(isSettings ? 'summary' : 'settings')}><Icon name="gear" /></button>
    </nav>
  );
}

/** Pantallas que necesitan un análisis. El mapa y los hallazgos conservan su sitio al cambiar de pestaña. */
function Analyzed({ data, judgement, ...props }: Props & { data: ScanOk; judgement: Judgement; comparison: ComparisonView | null; onCloseComparison: () => void }) {
  const { root, project, tab, onTab, onCheck, comparison, onCloseComparison } = props;
  const { report } = useApp();
  const [filters, setFilters] = useState<Filters>(NO_FILTERS);
  const [selection, setSelection] = useState<Selection | null>(null);
  const showFindings = (row: string | null) => {
    setFilters(NO_FILTERS);
    const first = row ?? sectionsOf(data, NO_FILTERS)[0]?.rows[0]?.key;
    if (first) setSelection({ row: first, index: 0 });
    onTab('findings');
  };
  const checkActions: CheckActions = { run: onCheck, fix: project.fix, seeFindings: () => showFindings(null) };
  return <>
    {tab === 'summary' && (
      <Summary
        root={root} data={data} judgement={judgement} progress={project.progress} fixing={project.fixing} isAutoCheck={project.autoCheck}
        checkActions={checkActions} onCheckAll={() => onCheck()} onCancel={() => { project.cancelCheck().catch(report); }}
        onSelect={showFindings} onPublish={() => onTab('publish')} onSettings={data.version ? undefined : () => onTab('settings')}
      />
    )}
    <Activity mode={tab === 'findings' ? 'visible' : 'hidden'}>
      <Findings
        data={data} root={root} filters={filters} onFilters={setFilters} selection={selection} onSelect={setSelection}
        comparison={comparison} onCloseComparison={onCloseComparison} onSummary={() => onTab('summary')}
        acceptance={data.version ? undefined : { set: project.setAccepted, isBusy: project.loading || project.isAccepting }}
      />
    </Activity>
    <Activity mode={tab === 'map' ? 'visible' : 'hidden'}><ProjectMap data={data} root={root} /></Activity>
  </>;
}

/** Lo que se ve no es la carpeta: que nadie arregle un archivo creyendo que está en esta rama. */
function ViewingNotice({ project }: Pick<Props, 'project'>) {
  const { t, report } = useApp();
  const { viewing, branches, branchActions: { view, switchTo } } = project;
  if (!viewing || !branches) return null;
  const own = branches.current ?? branches.commit;
  return (
    <div className="banner strong" role="status">
      <p>{t('viewingBranch', viewing, own)}</p>
      <button className="btn" onClick={() => { view(null).catch(report); }}>{t('branchBack', own)}</button>
      <button className="btn" disabled={branches.uncommitted > 0} title={branches.uncommitted > 0 ? t('branchBlocked', branches.uncommitted) : undefined} onClick={() => { switchTo(viewing).catch(report); }}>{t('branchSwitch')}</button>
    </div>
  );
}

export function ProjectView(props: Props) {
  const { root, project, tab, onTab, onPick, onRescan, actions } = props;
  const { t, lang, report } = useApp();
  const { scan, data, judgement, loading, watching, recents, viewing, branchActions } = project;
  const { view } = branchActions;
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

  // Los ajustes son de la carpeta: al mirar otra rama no se pueden tocar
  const look = useCallback((name: string | null) => {
    if (tab === 'settings') onTab('summary');
    return view(name);
  }, [tab, onTab, view]);

  const hasCode = data !== null && data.result.totalFiles > 0;
  const configPath = scan.kind === 'fail' ? scan.error.configPath : data?.configPath;
  return <>
    <ProjectHeader
      root={root} name={recents.find((recent) => recent.root === root)?.name ?? basename(root)} data={data}
      isLoading={loading} isWatching={watching} isAutoCheck={project.autoCheck} actions={{ ...actions, rescan: onRescan, compare }}
      branches={project.branches} viewing={viewing} branchActions={{ ...branchActions, view: look }}
    />
    <Tabs tab={tab} onTab={onTab} blocking={data?.verdict.counts.blocks ?? 0} hasSettings={!viewing} />
    <ViewingNotice project={project} />
    <main className="view" aria-label={t('views')}>
      {tab === 'settings' && <Settings root={root} data={data} configPath={configPath} hasConfig={!data?.proposal} onChanged={() => { onTab('summary'); onRescan(); }} />}
      {tab === 'publish' && <Publish root={root} />}
      {hasCode && judgement && <Analyzed {...props} data={data} judgement={judgement} comparison={comparison} onCloseComparison={() => setCompared(null)} />}
      {!hasCode && tab !== 'settings' && tab !== 'publish' && <ScanStatus scan={loading ? { kind: 'idle' } : scan} onRetry={onRescan} onSettings={() => onTab('settings')} onPick={onPick} />}
    </main>
  </>;
}
