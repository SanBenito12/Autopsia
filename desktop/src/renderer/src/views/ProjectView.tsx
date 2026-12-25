import { useState } from 'react';
import type { Lang } from '@shared/types';
import { CaseHeader } from '../components/CaseHeader';
import type { PushToast } from '../components/Toasts';
import { isMissingConfig, type Project } from '../hooks/useProject';
import type { Key, T } from '../lib/i18n';
import { basename } from '../lib/layers';
import { Config } from './Config';
import { Doctor } from './Doctor';
import { Findings, type Category } from './Findings';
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
function TabContent({ t, lang, root, project, tab, onTab, onPick, onRescan, toast }: Props) {
  const [flow, setFlow] = useState<string | null>(null);
  const [category, setCategory] = useState<Category>('all');
  const { scan, loading } = project;
  const data = scan.kind === 'ok' ? scan.data : null;
  const showFindings = (nextFlow: string | null, nextCategory: Category) => {
    setFlow(nextFlow);
    setCategory(nextCategory);
    onTab('findings');
  };

  if (tab === 'config') {
    const configPath = scan.kind === 'fail' ? scan.error.configPath : data?.configPath;
    return <Config t={t} root={root} data={data} hasConfig={!isMissingConfig(scan)} configPath={configPath} onChanged={onRescan} toast={toast} />;
  }
  if (tab === 'doctor') {
    return (
      <Doctor
        t={t} lang={lang} root={root} data={data} toast={toast}
        onSelectFlow={(name) => showFindings(name, 'all')} onSelectCategory={(name) => showFindings(null, name)}
      />
    );
  }
  if (scan.kind !== 'ok') {
    return loading ? <Scanning t={t} /> : <ScanStatus t={t} scan={scan} onRetry={onRescan} onConfig={() => onTab('config')} />;
  }
  if (scan.data.result.totalFiles === 0) return <EmptyProject t={t} onPick={onPick} />;
  if (tab === 'graph') return <Graph t={t} data={scan.data} root={root} />;
  return (
    <Findings
      t={t} lang={lang} data={scan.data} root={root} toast={toast} onDoctor={() => onTab('doctor')}
      flowFilter={flow} onFlowFilter={setFlow} categoryFilter={category} onCategoryFilter={setCategory}
    />
  );
}

export function ProjectView(props: Props) {
  const { t, lang, root, project, tab, onTab, onRescan, onToggleWatch, onExport, onRename } = props;
  const { scan, loading, watching, recents } = project;
  const data = scan.kind === 'ok' ? scan.data : null;
  const counts: Partial<Record<Tab, number>> = { findings: data?.result.violations.length };

  return (
    <>
      <CaseHeader
        t={t} lang={lang} root={root} data={data} loading={loading} watching={watching} noConfig={isMissingConfig(scan)}
        name={recents.find((p) => p.root === root)?.name ?? basename(root)}
        onRename={onRename} onRescan={onRescan} onToggleWatch={onToggleWatch} onExport={onExport} onSelectTab={onTab}
      />
      <nav className="tabs" role="tablist">
        {TABS.map(([id, label]) => (
          <button key={id} data-tour={`tab-${id}`} role="tab" className="tab" aria-selected={tab === id} onClick={() => onTab(id)}>
            {t(label)}
            {(counts[id] ?? 0) > 0 && <span className="badge bad">{counts[id]}</span>}
          </button>
        ))}
      </nav>
      <section className="view"><TabContent key={root} {...props} /></section>
    </>
  );
}
