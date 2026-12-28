import { useEffect, useRef, useState } from 'react';
import type { CheckView, ProofId, RemedyKind } from '@shared/types';
import { buildCheckAiPrompt } from '../lib/ai-prompts';
import { useApp } from '../lib/app-context';
import { errorMessage } from '../lib/errors';
import type { Key } from '../lib/i18n';
import { CHECK_LABELS } from '../lib/judgement';

export interface CheckActions {
  /** Corre solo esa comprobación */
  run: (id: ProofId) => void;
  /** Prepara el equipo; devuelve lo que salió mal */
  fix: (kind: RemedyKind) => Promise<string | null>;
  seeFindings: () => void;
}

interface Props {
  root: string;
  check: CheckView;
  /** Hay algo corriendo en el proyecto */
  isBusy: boolean;
  /** Se mira otra rama: aquí no se puede correr nada suyo */
  isReadOnly: boolean;
  fixing: RemedyKind | null;
  actions: CheckActions;
}

const REMEDIES = { install: 'remedyInstall', prisma: 'remedyPrisma' } as const satisfies Record<RemedyKind, Key>;
/** Se calculan al leer el código: volver a analizar ya las repite. */
const FROM_CODE: ReadonlySet<ProofId> = new Set<ProofId>(['scan', 'plan', 'finish']);

/** Lo que contestó una herramienta. Se desplaza, así que también se llega a él con el teclado. */
const Output = ({ text, name }: { text: string; name: string }) => <pre className="output selectable" role="group" aria-label={name} tabIndex={0}>{text}</pre>;

function RemedyButton({ remedy, isBusy, fixing, onFix }: { remedy: NonNullable<CheckView['remedy']>; isBusy: boolean; fixing: RemedyKind | null; onFix: CheckActions['fix'] }) {
  const { t } = useApp();
  const [problem, setProblem] = useState('');
  const { kind, command } = remedy;
  const fix = () => {
    setProblem('');
    onFix(kind).then((answer) => setProblem(answer ?? '')).catch((error: unknown) => setProblem(errorMessage(error)));
  };
  return <>
    <p>{t('remedyRuns')} <code>{command.label}</code></p>
    <button className="btn primary" disabled={isBusy} onClick={fix}>{t(fixing === kind ? 'remedyRunning' : REMEDIES[kind])}</button>
    {problem && <div role="alert"><p>{t('remedyFailed')}</p><Output text={problem} name={command.label} /></div>}
  </>;
}

/** Qué pasó con una comprobación y qué se puede hacer desde aquí. */
export function CheckPanel({ root, check, isBusy, isReadOnly, fixing, actions }: Props) {
  const { t, lang, toast, report } = useApp();
  const { id, status, detail, output, remedy, isOnRequest } = check;
  const name = t(CHECK_LABELS[id]);
  const panel = useRef<HTMLElement>(null);
  // También se abre desde la lista de abajo, que puede quedar lejos
  useEffect(() => { panel.current?.scrollIntoView({ block: 'nearest' }); }, []);
  const copy = () => { navigator.clipboard.writeText(buildCheckAiPrompt(lang, root, name, check)).then(() => toast(t('copiedAi'))).catch(report); };
  const fallback = status === 'missing' ? 'checkNotRun' : 'checkCodeClean';
  return (
    <section ref={panel} className="check-panel" id="check-panel" aria-label={name}>
      <p>{detail || t(fallback)}</p>
      {output && <Output text={output} name={name} />}
      {remedy && <RemedyButton remedy={remedy} isBusy={isBusy} fixing={fixing} onFix={actions.fix} />}
      <div className="actions">
        {id === 'scan' && <button className="btn" onClick={actions.seeFindings}>{t('seeFindings')}</button>}
        {!isReadOnly && !FROM_CODE.has(id) && <button className="btn" disabled={isBusy} onClick={() => actions.run(id)}>{isOnRequest ? t('buildNow') : t('checkOnly', name.toLowerCase())}</button>}
        {output && <button className="btn quiet" onClick={copy}>{t('copyAi')}</button>}
      </div>
    </section>
  );
}
