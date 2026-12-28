import { useState } from 'react';
import type { BranchState, ScanOk, Technology } from '@shared/types';
import { useApp } from '../lib/app-context';
import { listed } from '../lib/i18n';
import { api } from '../platform/api';
import { BranchMenu, type BranchActions } from './BranchMenu';
import { EditableName } from './EditableName';
import { Icon } from './Icon';
import { Popover } from './Popover';

export interface ProjectActions {
  rescan: () => void;
  toggleWatch: () => void;
  toggleAutoCheck: () => void;
  exportAs: (kind: 'html' | 'json') => void;
  rename: (name: string) => void;
  compare: () => void;
}

interface Props {
  root: string;
  name: string;
  data: ScanOk | null;
  isLoading: boolean;
  isWatching: boolean;
  isAutoCheck: boolean;
  branches: BranchState | null;
  /** Rama que se revisa sin cambiarse a ella */
  viewing: string | null;
  branchActions: BranchActions;
  actions: ProjectActions;
}

const MAIN_TECHNOLOGIES = 4;

const nameOf = ({ name, version }: Technology): string => version ? `${name} ${version}` : name;

/** Con qué está hecho. */
function About({ data }: { data: ScanOk }) {
  const { lang } = useApp();
  const { technologies = [] } = data.result;
  const stack = technologies.slice(0, MAIN_TECHNOLOGIES).map(nameOf);
  return stack.length > 0 && <p className="about" title={technologies.map(nameOf).join(', ')}>{listed(stack, lang)}</p>;
}

interface MenuProps extends Pick<Props, 'root' | 'data' | 'isWatching' | 'isAutoCheck' | 'actions'> {
  close: () => void;
  onRename: () => void;
}

function ProjectMenu({ root, data, isWatching, isAutoCheck, actions, close, onRename }: MenuProps) {
  const { t } = useApp();
  // Comparar y guardar vuelven a leer la carpeta: no servirían para otra rama
  const isElsewhere = !data || data.version !== undefined;
  const toggle = (label: string, isOn: boolean, run: () => void) => (
    <button role="menuitemcheckbox" aria-checked={isOn} onClick={() => { close(); run(); }}>{label}{isOn && <Icon name="check" />}</button>
  );
  const item = (label: string, run: () => void, isDisabled = false) => (
    <button role="menuitem" disabled={isDisabled} onClick={() => { close(); run(); }}>{label}</button>
  );
  return (
    <div className="menu" role="menu">
      {toggle(t('autoCheck'), isAutoCheck, actions.toggleAutoCheck)}
      {toggle(t('watch'), isWatching, actions.toggleWatch)}
      <hr />
      {item(t('compare'), actions.compare, isElsewhere)}
      {item(t('exportHtml'), () => actions.exportAs('html'), isElsewhere)}
      {item(t('exportJson'), () => actions.exportAs('json'), isElsewhere)}
      <hr />
      {item(t('rename'), onRename)}
      {item(t('reveal'), () => { void api.revealInFinder(root); })}
    </div>
  );
}

export function ProjectHeader({ root, name, data, isLoading, isWatching, isAutoCheck, branches, viewing, branchActions, actions }: Props) {
  const { t } = useApp();
  const [isEditing, setIsEditing] = useState(false);
  return (
    <header className="project">
      <div className="project-title" data-tour="title">
        <h1 title={root} onDoubleClick={() => setIsEditing(true)}>
          <EditableName value={name} label={t('rename')} editing={isEditing} onSave={actions.rename} onDone={() => setIsEditing(false)} />
        </h1>
        {data && <About data={data} />}
      </div>
      {branches && <BranchMenu state={branches} viewing={viewing} actions={branchActions} />}
      <button className="btn" onClick={actions.rescan} disabled={isLoading}><Icon name="refresh" />{t(isLoading ? 'analyzing' : 'analyze')}</button>
      <Popover label={t('more')} className="btn icon-only" trigger={<Icon name="more" />}>
        {(close) => <ProjectMenu root={root} data={data} isWatching={isWatching} isAutoCheck={isAutoCheck} actions={actions} close={close} onRename={() => setIsEditing(true)} />}
      </Popover>
    </header>
  );
}
