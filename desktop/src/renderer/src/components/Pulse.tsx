import type { CheckView, ProofId, ProofStatus } from '@shared/types';
import { useApp } from '../lib/app-context';
import { CHECK_LABELS } from '../lib/judgement';

type BeatStatus = ProofStatus | 'running';

const BEAT = 'M0 28H40l5-5 5 5h6l4 5 7-28 8 34 5-11h7q6-8 12 0H120';
/** Todas empiezan y acaban a la misma altura: juntas forman un solo trazo. */
const TRACES: Record<BeatStatus, string> = {
  passed: BEAT,
  running: BEAT,
  failed: 'M0 28H22l5-14 7 23 7-32 8 35 7-29 7 22 6-17 6 14 5-8 5 6H120',
  missing: 'M0 28H120',
  'not-applicable': 'M0 28H120',
};
const STATUS_TEXT = {
  passed: 'checkPassed', failed: 'checkFailed', missing: 'checkMissing', running: 'checkRunning', 'not-applicable': 'checkMissing',
} as const satisfies Record<BeatStatus, string>;

export interface Beat {
  id: ProofId;
  status: BeatStatus;
}

export const beatsOf = (checks: CheckView[]): Beat[] => checks.map(({ id, status }) => ({ id, status }));

/** El pulso del proyecto: un latido por cada comprobación que pasó y línea plana donde no se sabe nada. */
export function Pulse({ beats }: { beats: Beat[] }) {
  const { t } = useApp();
  return (
    <ul className="pulse" data-tour="checks" aria-label={t('checksTitle')}>
      {beats.map(({ id, status }) => (
        <li key={id} className={`beat ${status}`}>
          <svg key={status} viewBox="0 0 120 44" preserveAspectRatio="none" aria-hidden="true"><path d={TRACES[status]} /></svg>
          <span className="beat-name">{t(CHECK_LABELS[id])}</span>
          <span className="beat-status">{t(STATUS_TEXT[status])}</span>
        </li>
      ))}
    </ul>
  );
}
