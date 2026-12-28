import { useState } from 'react';
import type { Lang, RecentProject } from '@shared/types';
import { useApp } from '../lib/app-context';
import type { T } from '../lib/i18n';
import { EditableName } from './EditableName';
import { Icon, type IconName } from './Icon';
import { Logo } from './Logo';

interface Props {
  recents: RecentProject[];
  current: string | null;
  onOpen: (root: string) => void;
  onPick: () => void;
  onHome: () => void;
  onForget: (root: string) => void;
  onRename: (root: string, name: string) => void;
  onLang: (lang: Lang) => void;
  onTour: () => void;
}

interface Status { tone: 'good' | 'bad' | 'unsure'; icon: IconName; text: string }

/** Una lista guardada por una versión anterior trae otros nombres: `clean` no decía si se podía publicar. */
function statusOf({ status, newCount = 0 }: RecentProject, t: T): Status {
  if (status === 'ready') return { tone: 'good', icon: 'check', text: t('statusReady') };
  if (status === 'not-ready') return { tone: 'bad', icon: 'cross', text: newCount > 1 ? t('statusNotReady', newCount) : t('statusNotReadyOne') };
  if (status === 'review') return { tone: 'unsure', icon: 'alert', text: t('statusReview') };
  if (status === 'unchecked') return { tone: 'unsure', icon: 'wait', text: t('statusUnchecked') };
  if (status === 'error') return { tone: 'unsure', icon: 'alert', text: t('statusError') };
  return { tone: 'unsure', icon: 'wait', text: t('statusUnknown') };
}

function ProjectRow({ project, isCurrent, onOpen, onForget, onRename }: { project: RecentProject; isCurrent: boolean } & Pick<Props, 'onOpen' | 'onForget' | 'onRename'>) {
  const { t } = useApp();
  const [isEditing, setIsEditing] = useState(false);
  const { root, name } = project;
  const status = statusOf(project, t);
  return (
    <li className="recent" aria-current={isCurrent || undefined}>
      {isEditing
        ? <EditableName value={name} label={t('rename')} editing onSave={(next) => onRename(root, next)} onDone={() => setIsEditing(false)} />
        : (
          <button
            className="recent-open" title={root} onClick={() => { if (!isCurrent) onOpen(root); }} onDoubleClick={() => setIsEditing(true)}
            onKeyDown={(event) => { if (event.key === 'F2') setIsEditing(true); }}
          >
            <span className={`mark ${status.tone}`} role="img" aria-label={status.text} title={status.text}><Icon name={status.icon} /></span>
            <span className="name">{name}</span>
          </button>
        )}
      <button className="recent-forget" aria-label={`${t('forget')}: ${name}`} title={t('forget')} onClick={() => onForget(root)}><Icon name="cross" /></button>
    </li>
  );
}

export function Sidebar({ recents, current, onOpen, onPick, onHome, onForget, onRename, onLang, onTour }: Props) {
  const { t, lang } = useApp();
  return (
    <aside className="sidebar drag">
      <button className="wordmark no-drag" onClick={onHome} title={t('home')} disabled={!current}><Logo />Autopsia</button>
      <h2>{t('projects')}</h2>
      <div className="recents no-drag" data-tour="projects">
        {recents.length === 0 && <p className="empty">{t('noRecents')}</p>}
        <ul>
          {recents.map((project) => (
            <ProjectRow key={project.root} project={project} isCurrent={project.root === current} onOpen={onOpen} onForget={onForget} onRename={onRename} />
          ))}
        </ul>
      </div>
      <div className="sidebar-foot no-drag">
        <button className="btn quiet" onClick={onPick}><Icon name="plus" />{t('openProject')}</button>
        <button className="btn quiet" onClick={onTour}><Icon name="help" />{t('tour')}</button>
        <div className="lang" data-tour="lang" role="group" aria-label={t('language')}>
          {(['es', 'en'] as Lang[]).map((id) => (
            <button key={id} lang={id} aria-pressed={lang === id} onClick={() => onLang(id)}>{id === 'es' ? 'Español' : 'English'}</button>
          ))}
        </div>
      </div>
    </aside>
  );
}
