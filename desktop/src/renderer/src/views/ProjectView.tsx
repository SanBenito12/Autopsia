import { Activity, useState } from 'react';
import type { Lang } from '@shared/types';
import { CaseHeader } from '../components/CaseHeader';
import type { PushToast } from '../components/Toasts';
import { isMissingConfig, type Project } from '../hooks/useProject';
import type { Key, T } from '../lib/i18n';
import { basename } from '../lib/layers';
import { Config } from './Config';
import { Doctor } from './Doctor';
import { Findings, type Category, type Filters } from './Findings';
import { Graph } from './Graph';
import { EmptyProject, Scanning, ScanStatus } from './ScanStatus';

export type Tab = 'findings' | 'graph' | 'doctor' | 'config';

const TABS: [Tab, Key][] = [['findings', 'tabFindings'], ['graph', 'tabGraph'], ['doctor', 'tabDoctor'], ['config', 'tabConfig']];

interface Props {
  t: T;
  lang: Lang;
  root: string;
  project: Project;
  tab: Tab;
  onTab: (tab: Tab) => void;
  onPick: () => void;
  onRescan: () => void;
  onToggleWatch: () => void;
  onExport: (kind: 'html' | 'json') => void;
  onRename: (name: string) => void;
  toast: PushToast;
}

/** Pestaña abierta. Los filtros viven aquí para que Doctor pueda llevar a Findings ya filtrado. */
function TabContent({ t, lang, root, project, tab, onTab, onPick, onRescan, toast, filters, update }: Props & {
  filters: Filters; update: (filters: Filters) => void;
}) {
  const showFindings = (flow: string | null, category: Category) => {
    update({ flow, category, layer: null });
    onTab('findings');
  };
  const { scan, loading } = project;
  const data = scan.kind === 'ok' ? scan.data : null;
  const configPath = scan.kind === 'fail' ? scan.error.configPath : data?.configPath;
  return <>
    {tab === 'config' && <Config t={t} root={root} data={data} hasConfig={!isMissingConfig(scan)} configPath={configPath} onChanged={() => { onTab('findings'); onRescan(); }} toast={toast} />}
    {tab === 'doctor' && <Doctor
      t={t} lang={lang} root={root} data={data} toast={toast}
      onSelectFlow={(name) => showFindings(name, 'all')} onSelectCategory={(name) => showFindings(null, name)}
    />}
    {data && data.result.totalFiles > 0 ? <>
      <Activity mode={tab === 'graph' ? 'visible' : 'hidden'}>
        <Graph t={t} data={data} root={root} />
      </Activity>
      <Activity mode={tab === 'findings' ? 'visible' : 'hidden'}>
        <Findings
          t={t} lang={lang} data={data} root={root} toast={toast} onDoctor={() => onTab('doctor')}
          filters={filters} update={update}
        />
      </Activity>
    </> : (tab === 'graph' || tab === 'findings') && (
      loading ? <Scanning t={t} /> : scan.kind === 'ok' ? <EmptyProject t={t} onPick={onPick} />
        : <ScanStatus t={t} scan={scan} onRetry={onRescan} onConfig={() => onTab('config')} />
    )}
  </>;
}

export function ProjectView(props: Props) {
  const { t, lang, root, project, tab, onTab, onRescan, onToggleWatch, onExport, onRename } = props;
  const { scan, loading, watching, recents } = project;
  const data = scan.kind === 'ok' ? scan.data : null;
  const [filters, update] = useState<Filters>({ flow: null, category: 'all', layer: null });
  const onLayer = (layer: string) => {
    update({ ...filters, layer: filters.layer === layer ? null : layer });
    onTab('findings');
  };
  const counts: Partial<Record<Tab, number>> = { findings: data?.result.violations.length };

  return (
    <>
      <CaseHeader layer={filters.layer} onLayer={onLayer}
        t={t} lang={lang} root={root} data={data} loading={loading} watching={watching} noConfig={isMissingConfig(scan)}
        name={recents.find((p) => p.root === root)?.name ?? basename(root)}
        onRename={onRename} onRescan={onRescan} onToggleWatch={onToggleWatch} onExport={onExport} onSelectTab={onTab}
      />
      <nav className="tabs" role="tablist" onKeyDown={(event) => {
        const index = TABS.findIndex(([id]) => id === tab);
        const offset = event.key === 'ArrowRight' ? 1 : event.key === 'ArrowLeft' ? -1 : 0;
        if (!offset) return;
        const next = (index + offset + TABS.length) % TABS.length;
        onTab(TABS[next][0]);
        event.currentTarget.querySelectorAll('button')[next].focus();
      }}>
        {TABS.map(([id, label], index) => (
          <button key={id} data-tour={`tab-${id}`} role="tab" tabIndex={tab === id ? 0 : -1} className="tab" aria-selected={tab === id} onClick={() => onTab(id)}>
            <span aria-hidden="true" className="tab-index">0{index + 1}</span>{t(label)}
            {(counts[id] ?? 0) > 0 && <span className="badge bad">{counts[id]}</span>}
          </button>
        ))}
      </nav>
      <section className="view"><TabContent filters={filters} update={update} {...props} /></section>
    </>
  );
}
