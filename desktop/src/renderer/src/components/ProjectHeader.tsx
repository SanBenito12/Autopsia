import { useState } from 'react';
import type { ScanOk, SourceVersion, Technology } from '@shared/types';
import { useApp } from '../lib/app-context';
import { listed, type T } from '../lib/i18n';
import { api } from '../platform/api';
import { EditableName } from './EditableName';
import { Icon } from './Icon';
import { Popover } from './Popover';

export interface ProjectActions {
  rescan: () => void;
  toggleWatch: () => void;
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
  actions: ProjectActions;
}

const MAIN_TECHNOLOGIES = 4;

export const sourceName = ({ branch, commit }: SourceVersion, t: T): string => branch ? t('onBranch', branch, commit) : t('onCommit', commit);

const nameOf = ({ name, version }: Technology): string => version ? `${name} ${version}` : name;

/** Con qué está hecho y qué versión del código se está mirando. */
function About({ data }: { data: ScanOk }) {
  const { t, lang } = useApp();
  const { technologies = [], source } = data.result;
  const stack = technologies.slice(0, MAIN_TECHNOLOGIES).map(nameOf);
  return (
    <p className="about">
      {stack.length > 0 && <span title={technologies.map(nameOf).join(', ')}>{listed(stack, lang)}</span>}
      {source && <span className="version">{sourceName(source, t)}{source.isDirty && `, ${t('unsaved')}`}</span>}
    </p>
  );
}

interface MenuProps extends Pick<Props, 'root' | 'data' | 'isWatching' | 'actions'> {
  close: () => void;
  onRename: () => void;
}

function ProjectMenu({ root, data, isWatching, actions, close, onRename }: MenuProps) {
  const { t } = useApp();
  const item = (label: string, run: () => void, isDisabled = false) => (
    <button role="menuitem" disabled={isDisabled} onClick={() => { close(); run(); }}>{label}</button>
  );
  return (
    <div className="menu" role="menu">
      <button role="menuitemcheckbox" aria-checked={isWatching} onClick={() => { close(); actions.toggleWatch(); }}>
        {t('watch')}{isWatching && <Icon name="check" />}
      </button>
      {item(t('compare'), actions.compare, !data)}
      <hr />
      {item(t('exportHtml'), () => actions.exportAs('html'), !data)}
      {item(t('exportJson'), () => actions.exportAs('json'), !data)}
      <hr />
      {item(t('rename'), onRename)}
      {item(t('reveal'), () => { void api.revealInFinder(root); })}
    </div>
  );
}

export function ProjectHeader({ root, name, data, isLoading, isWatching, actions }: Props) {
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
      <button className="btn" onClick={actions.rescan} disabled={isLoading}><Icon name="refresh" />{t(isLoading ? 'analyzing' : 'analyze')}</button>
      <Popover label={t('more')} className="btn icon-only" trigger={<Icon name="more" />}>
        {(close) => <ProjectMenu root={root} data={data} isWatching={isWatching} actions={actions} close={close} onRename={() => setIsEditing(true)} />}
      </Popover>
    </header>
  );
}
