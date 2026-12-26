import type { T } from '../lib/i18n';

function Anatomy() {
  return (
    <div className="anatomy" aria-hidden="true">
      <svg viewBox="0 0 500 460">
        <path d="M194 142L109 84H18 M317 185L377 120H488 M278 308L353 373H462" />
        <circle cx="194" cy="142" r="4" /><circle cx="317" cy="185" r="4" /><circle cx="278" cy="308" r="4" />
        <text x="18" y="74">domain</text>
        <text x="488" y="110" textAnchor="end">presentation</text>
        <text x="462" y="363" textAnchor="end">data</text>
        <path className="ecg" d="M0 253h46l10-9 9 9h22l9 14 12-69 14 96 12-41h34q14-24 28 0h110l16-7 13 7h18l11 15 11-46 12 67 9-36h28q15-20 28 0h50" />
      </svg>
    </div>
  );
}

export function Welcome({ t, onPick, dragging }: { t: T; onPick: () => void; dragging: boolean }) {
  return (
    <div className="welcome">
      <div className="welcome-inner">
        <div>
          <h1><svg viewBox="0 0 64 64" aria-hidden="true"><path d="M1 32h13L24 6l10 51 9-39 7 14h13" /></svg>Autopsia</h1>
          <h2>{t('welcomeTitle')}</h2>
          <p>{t('welcomeBody')}</p>
          <div data-tour="dropzone" className={dragging ? 'dropzone over' : 'dropzone'}>
            <button className="btn primary" onClick={onPick}>
              <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M2 18V5h8l2 3h10v3M2 19l3-8h17l-3 8Z" /></svg>
              {t('openProject')}
            </button>
            <span>{dragging ? t('dropHere') : t('dropHint')}</span>
          </div>
        </div>
        <Anatomy />
        <footer>{t('localScan')}<span>React Native · Expo · React · TypeScript</span></footer>
      </div>
    </div>
  );
}
