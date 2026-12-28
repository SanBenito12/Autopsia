import type { ReactNode } from 'react';
import type { ScanState } from '../hooks/useProject';
import { useApp } from '../lib/app-context';
import { keyed } from '../lib/keyed';

export const Loading = ({ text }: { text: string }) => (
  <div className="state" role="status"><div className="loading-line" /><p>{text}</p></div>
);

/** Algo no salió: qué pasó y qué se puede hacer. */
export const Problem = ({ title, body, children }: { title: string; body: ReactNode; children?: ReactNode }) => (
  <div className="state" role="alert"><h2>{title}</h2><p className="selectable">{body}</p>{children && <div className="actions">{children}</div>}</div>
);

interface Props {
  scan: ScanState;
  onRetry: () => void;
  onSettings: () => void;
  onPick: () => void;
}

/** Lo que se ve mientras no hay un resultado que enseñar. */
export function ScanStatus({ scan, onRetry, onSettings, onPick }: Props) {
  const { t } = useApp();
  if (scan.kind === 'idle') return <Loading text={t('analyzing')} />;
  if (scan.kind === 'ok') return <Problem title={t('emptyTitle')} body={t('emptyBody')}><button className="btn primary" onClick={onPick}>{t('openOther')}</button></Problem>;
  const retry = <button className="btn primary" onClick={onRetry}>{t('tryAgain')}</button>;
  if (scan.kind === 'engine') return <Problem title={t('scanFailed')} body={t('engineError', scan.message)}>{retry}</Problem>;
  const { message, issues = [] } = scan.error;
  return (
    <Problem title={t('scanFailed')} body={<>{message}{keyed(issues, (issue) => issue.message).map(({ key, item }) => <span key={key} className="state-issue">{item.message}</span>)}</>}>
      {retry}<button className="btn" onClick={onSettings}>{t('settings')}</button>
    </Problem>
  );
}
