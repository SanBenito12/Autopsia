import type { ReactNode } from 'react';
import type { ScanState } from '../hooks/useProject';
import { keyed } from '../lib/keyed';
import type { T } from '../lib/i18n';

interface Props {
  t: T;
  scan: Exclude<ScanState, { kind: 'ok' }>;
  onRetry: () => void;
  onConfig: () => void;
}

const Message = ({ children }: { children: ReactNode }) => <div className="error-state"><div>{children}</div></div>;

export const Scanning = ({ t }: { t: T }) => (
  <div className="loading" role="status"><div><div className="band"><span /></div>{t('scanning')}</div></div>
);

export const EmptyProject = ({ t, onPick }: { t: T; onPick: () => void }) => (
  <Message>
    <h2 className="empty">{t('emptyTitle')}</h2>
    <p>{t('emptyBody')}</p>
    <button className="btn primary" onClick={onPick}>{t('openOther')}</button>
  </Message>
);

/** Lo que se ve mientras no hay un resultado que enseñar. */
export function ScanStatus({ t, scan, onRetry, onConfig }: Props) {
  if (scan.kind === 'idle') return <Scanning t={t} />;
  if (scan.kind === 'engine') {
    return (
      <Message>
        <h2>{t('scanFailed')}</h2>
        <p className="selectable">{t('engineError', scan.message)}</p>
        <button className="btn" onClick={onRetry}>{t('tryAgain')}</button>
      </Message>
    );
  }
  return (
    <Message>
      <h2>{t('scanFailed')}</h2>
      <p className="selectable">{scan.error.message}</p>
      {keyed(scan.error.issues ?? [], (issue) => issue.message).map(({ key, item }) => <p key={key} className="selectable">{item.message}</p>)}
      <button className="btn primary" onClick={onRetry}>{t('tryAgain')}</button>
      <button className="btn" onClick={onConfig}>{t('tabConfig')}</button>
    </Message>
  );
}
