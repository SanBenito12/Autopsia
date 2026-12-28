import { useState } from 'react';
import type { Branch, BranchState } from '@shared/types';
import { useApp } from '../lib/app-context';
import { errorMessage } from '../lib/errors';
import { ago } from '../lib/time';
import { Icon } from './Icon';
import { Popover } from './Popover';

export interface BranchActions {
  /** Mira otra rama sin cambiarse; null vuelve a la carpeta */
  view: (name: string | null) => Promise<void>;
  switchTo: (name: string) => Promise<void>;
  catchUp: () => Promise<void>;
  askRemote: () => Promise<void>;
}

interface Props {
  state: BranchState;
  viewing: string | null;
  actions: BranchActions;
}

/** Con menos, se encuentran a simple vista. */
const SEARCHABLE = 8;

/** Una acción cada vez; si Git se niega, su explicación se queda a la vista. */
function useMove(close: () => void) {
  const [busy, setBusy] = useState<string | null>(null);
  const [problem, setProblem] = useState('');
  const move = (name: string, action: () => Promise<void>, isLast: boolean) => {
    setBusy(name);
    setProblem('');
    action().then(() => { if (isLast) close(); }).catch((error: unknown) => setProblem(errorMessage(error))).finally(() => setBusy(null));
  };
  return { busy, problem, move };
}

/** Dónde está la carpeta: lo que falta por guardar, por subir y por bajar. */
function Standing({ state, busy, onAsk, onCatchUp }: { state: BranchState; busy: string | null; onAsk: () => void; onCatchUp: () => void }) {
  const { t, lang } = useApp();
  const { uncommitted, ahead, behind, hasRemote, fetchedAt } = state;
  const pending = [
    ...(uncommitted > 0 ? [t('branchUncommitted', uncommitted)] : []),
    ...(ahead > 0 ? [t('branchAhead', ahead)] : []),
    ...(behind > 0 ? [t('branchBehind', behind)] : []),
  ];
  return (
    <div className="branch-standing">
      <p>{pending.length > 0 ? pending.join(', ') : t(hasRemote ? 'branchUpToDate' : 'branchClean')}</p>
      {hasRemote && <p className="hint">{fetchedAt ? t('branchAsked', ago(fetchedAt, lang)) : t('branchNeverAsked')}</p>}
      {hasRemote && (
        <div className="actions">
          {behind > 0 && <button className="btn" disabled={busy !== null} onClick={onCatchUp}>{busy === 'catch' ? t('branchMoving') : t('branchCatchUp', behind)}</button>}
          <button className="btn" disabled={busy !== null} onClick={onAsk}><Icon name="refresh" />{t(busy === 'ask' ? 'branchAsking' : 'branchAsk')}</button>
        </div>
      )}
    </div>
  );
}

function BranchRow({ branch, isCurrent, isChosen, onChoose }: { branch: Branch; isCurrent: boolean; isChosen: boolean; onChoose: () => void }) {
  const { t, lang } = useApp();
  const { name, title, date, isLocal, isPublished } = branch;
  const place = isLocal ? (isPublished ? '' : t('branchOnlyHere')) : t('branchOnlyRemote');
  return (
    <li>
      <button className="branch-row" aria-pressed={isChosen} aria-current={isCurrent || undefined} onClick={onChoose}>
        <span className="branch-mark">{isCurrent && <Icon name="check" />}</span>
        <span className="branch-name">{name}</span>
        <span className="hint">{ago(date, lang)}</span>
        <span className="branch-last hint">{place && `${place}. `}{title}</span>
      </button>
    </li>
  );
}

function BranchPanel({ state, viewing, actions, close }: Props & { close: () => void }) {
  const { t, toast } = useApp();
  const { busy, problem, move } = useMove(close);
  const [query, setQuery] = useState('');
  const [chosen, setChosen] = useState<string | null>(null);
  const { current, branches, uncommitted } = state;
  const found = branches.filter(({ name }) => name.toLowerCase().includes(query.trim().toLowerCase()));
  const target = chosen !== null && chosen !== current ? chosen : null;
  const look = (name: string | null) => { move('view', () => { close(); return actions.view(name); }, false); };
  const goTo = (name: string) => { move('switch', async () => { await actions.switchTo(name); toast(t('branchSwitched', name)); }, true); };
  return (
    <div className="branch-panel">
      <Standing
        state={state} busy={busy} onAsk={() => move('ask', actions.askRemote, false)}
        onCatchUp={() => move('catch', async () => { await actions.catchUp(); toast(t('branchCaughtUp')); }, true)}
      />
      {branches.length >= SEARCHABLE && (
        <div className="search"><Icon name="search" /><input type="search" aria-label={t('branchSearch')} placeholder={t('branchSearch')} value={query} onChange={(event) => setQuery(event.target.value)} /></div>
      )}
      <ul className="branch-list" aria-label={t('branches')}>
        {found.map((branch) => <BranchRow key={branch.name} branch={branch} isCurrent={branch.name === current} isChosen={branch.name === chosen} onChoose={() => setChosen(branch.name)} />)}
        {found.length === 0 && <li className="hint">{t('branchNoMatch')}</li>}
      </ul>
      {problem && <p className="caution" role="alert">{problem}</p>}
      {target && (
        <div className="branch-choice">
          {uncommitted > 0 && <p className="hint">{t('branchBlocked', uncommitted)}</p>}
          <div className="actions">
            <button className="btn primary" disabled={busy !== null || uncommitted > 0} onClick={() => goTo(target)}>{t(busy === 'switch' ? 'branchMoving' : 'branchSwitch')}</button>
            <button className="btn" disabled={busy !== null || target === viewing} onClick={() => look(target)}>{t('branchView')}</button>
          </div>
        </div>
      )}
      {viewing && chosen === current && <button className="btn" onClick={() => look(null)}>{t('branchBack', current ?? state.commit)}</button>}
    </div>
  );
}

/** La rama abierta, siempre a la vista. Al pulsarla se ven las demás y se puede ir a ellas. */
export function BranchMenu({ state, viewing, actions }: Props) {
  const { t } = useApp();
  const { current, commit, uncommitted, ahead, behind } = state;
  const name = viewing ?? current ?? commit;
  const marks = [...(uncommitted > 0 ? ['•'] : []), ...(ahead > 0 ? [`↑${ahead}`] : []), ...(behind > 0 ? [`↓${behind}`] : [])];
  return (
    <Popover
      label={t('branchMenu', name)} className={`btn branch-button ${viewing ? 'on' : ''}`}
      trigger={<><Icon name="branch" /><span className="branch-name">{name}</span>{!viewing && marks.length > 0 && <span className="count" aria-hidden="true">{marks.join(' ')}</span>}</>}
    >
      {(close) => <BranchPanel state={state} viewing={viewing} actions={actions} close={close} />}
    </Popover>
  );
}
