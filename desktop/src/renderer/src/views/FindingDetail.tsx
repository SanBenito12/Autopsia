import { useEffect, useState } from 'react';
import type { CodeSnippet, ScanOk, Violation } from '@shared/types';
import { Disclosure } from '../components/Disclosure';
import { Icon } from '../components/Icon';
import { buildFindingAiPrompt, buildStepAiPrompt, shareableLines } from '../lib/ai-prompts';
import { useApp } from '../lib/app-context';
import { KINDS, type Row } from '../lib/findings';
import { guideFor, ignoreComment, rulesDocUrl, type Guide } from '../lib/guides';
import { keyedText } from '../lib/keyed';
import { api } from '../platform/api';

function useSnippet(root: string, { file, line }: Violation, version?: string): CodeSnippet | null {
  const { report } = useApp();
  const [snippet, setSnippet] = useState<CodeSnippet | null>(null);
  useEffect(() => {
    let isActive = true;
    api.readSnippet(root, file, line, version).then((found) => { if (isActive) setSnippet(found); }).catch(report);
    return () => { isActive = false; };
  }, [root, file, line, version, report]);
  return snippet;
}

/** Con líneas largas se desplaza: sin foco, con el teclado no se llegaría al final. */
const Snippet = ({ lines, file }: CodeSnippet & { file: string }) => (
  <div className="snippet selectable" role="group" aria-label={file} tabIndex={0}>
    {lines.map(({ num, text, active }) => (
      <div key={num} className={active ? 'snippet-line active' : 'snippet-line'}><span className="num">{num}</span><span>{text || ' '}</span></div>
    ))}
  </div>
);

/** Decir que un aviso está bien así, o arrepentirse. */
export interface Acceptance {
  set: (violation: Violation, isAccepted: boolean) => Promise<void>;
  isBusy: boolean;
}

function Accept({ violation, isAccepted, acceptance: { set, isBusy } }: { violation: Violation; isAccepted: boolean; acceptance: Acceptance }) {
  const { t, toast, report } = useApp();
  const change = () => { set(violation, !isAccepted).then(() => toast(t(isAccepted ? 'countedToast' : 'acceptedToast'))).catch(report); };
  return (
    <section className="accept">
      {!isAccepted && <p>{t('acceptHint')}</p>}
      <button className="btn" disabled={isBusy} onClick={change}>{t(isAccepted ? 'countAgain' : 'accept')}</button>
    </section>
  );
}

/** «No es un problema» se dice en el código, con su motivo, para que todo el equipo lo vea. */
function Dismiss({ violation }: { violation: Violation }) {
  const { t, toast, report } = useApp();
  const [reason, setReason] = useState('');
  const line = violation.line ?? 1;
  const comment = ignoreComment(violation, reason.trim() || t('reason').toLowerCase());
  const copy = () => { navigator.clipboard.writeText(comment).then(() => toast(t('copiedComment', line))).catch(report); };
  return (
    <Disclosure title={t('notAProblem')}>
      <p>{t('notAProblemBody', line)}</p>
      <label className="field">{t('reason')}<input value={reason} onChange={(event) => setReason(event.target.value)} /></label>
      <pre className="code selectable">{comment}</pre>
      <button className="btn" disabled={!reason.trim()} onClick={copy}>{t('copyComment')}</button>
    </Disclosure>
  );
}

const Example = ({ badCode, goodCode }: Pick<Guide, 'badCode' | 'goodCode'>) => {
  const { t } = useApp();
  return (
    <Disclosure title={t('example')}>
      {badCode && <figure className="code-example bad"><figcaption>{t('before')}</figcaption><pre className="code selectable">{badCode}</pre></figure>}
      {goodCode && <figure className="code-example good"><figcaption>{t('after')}</figcaption><pre className="code selectable">{goodCode}</pre></figure>}
    </Disclosure>
  );
};

const SPEED_RULES: readonly string[] = KINDS.speed;

/** Algunos problemas traen su propio consejo; en los de capas, el detalle solo repite qué se importa. */
const adviceOf = ({ detail, diagnostic }: Violation): string | undefined => diagnostic?.detail && !diagnostic.detail.code.endsWith('Hint') ? undefined : detail;

function Solution({ violation, guide }: { violation: Violation; guide: Guide | null }) {
  const { t } = useApp();
  const { rule, detail } = violation;
  const advice = adviceOf(violation);
  const circle = rule === 'circular-deps' && detail?.includes(' → ') ? detail.split(' → ') : null;
  return (
    <section>
      <h3>{t('howToFix')}</h3>
      {advice && !circle && <p className="advice">{advice}</p>}
      {guide?.hint && <p>{guide.hint}</p>}
      {circle && <><p>{t('chain')}</p><ol className="chain">{keyedText(circle).map(({ key, item }) => <li key={key}>{item}</li>)}</ol></>}
      {guide && (circle || !advice) && <ul className="fixes">{keyedText(guide.fixes).map(({ key, item }) => <li key={key}>{item}</li>)}</ul>}
    </section>
  );
}

function Pager({ index, total, onMove }: { index: number; total: number; onMove: (index: number) => void }) {
  const { t } = useApp();
  return (
    <div className="pager">
      <button className="btn icon-only" aria-label={t('previous')} title={t('previous')} disabled={index === 0} onClick={() => onMove(index - 1)}><Icon name="back" /></button>
      <span>{t('place', index + 1, total)}</span>
      <button className="btn icon-only" aria-label={t('next')} title={t('next')} disabled={index + 1 === total} onClick={() => onMove(index + 1)}><Icon name="chevron" /></button>
    </div>
  );
}

interface Props {
  data: ScanOk;
  row: Row;
  index: number;
  root: string;
  onMove: (index: number) => void;
  /** Ausente al mirar otra rama: ahí no se escribe nada */
  acceptance?: Acceptance;
}

export function FindingDetail({ data, row, index, root, onMove, acceptance }: Props) {
  const { t, lang, toast, report } = useApp();
  const { isAccepted, group: { violations, confidence, weight } } = row;
  const violation = violations[index];
  const { file, line, message, rule } = violation;
  const guide = guideFor(lang, violation);
  const snippet = useSnippet(root, violation, data.version);
  const lines = shareableLines(data.result.violations, violation, snippet?.lines ?? []);
  // El editor abriría el archivo de la carpeta, que en otra rama puede ser distinto
  const open = data.version ? undefined : () => { api.openInEditor(root, file, line).catch(report); };
  const copy = (text: string) => { navigator.clipboard.writeText(text).then(() => toast(t('copiedAi'))).catch(report); };
  return (
    <article className="detail" tabIndex={-1}>
      {violations.length > 1 && <div className="detail-top"><p>{row.title}</p><Pager index={index} total={violations.length} onMove={onMove} /></div>}
      <h2 className="selectable">{message}</h2>
      <p className="where">{open ? <button className="link selectable" onClick={open}>{file}</button> : <span className="selectable">{file}</span>}{line ? `, ${t('lineOf', line)}` : ''}</p>
      {snippet && snippet.lines.length > 0 && <Snippet {...snippet} file={file} />}
      {confidence === 'probable' && <p className="caution">{t(SPEED_RULES.includes(rule) ? 'isRisk' : 'isProbable')}</p>}
      <Solution violation={violation} guide={guide} />
      <div className="actions">
        {open && <button className="btn primary" onClick={open}>{t('openInEditor')}</button>}
        <button className="btn" onClick={() => copy(buildFindingAiPrompt(lang, root, violation, lines))}>{t('copyAi')}</button>
        {violations.length > 1 && <button className="btn quiet" onClick={() => copy(buildStepAiPrompt(lang, root, row.title, violations))}>{t('copyAiAll', violations.length)}</button>}
      </div>
      {acceptance && (isAccepted || weight === 'review') && <Accept violation={violation} isAccepted={isAccepted} acceptance={acceptance} />}
      <div className="extras">
        {guide && (
          <Disclosure title={t('whyMatters')}>
            <p>{guide.why}</p>
            <a className="link" href={rulesDocUrl(lang, rule)} target="_blank" rel="noreferrer">{t('ruleGuide', rule)}</a>
          </Disclosure>
        )}
        {(guide?.badCode || guide?.goodCode) && <Example badCode={guide.badCode} goodCode={guide.goodCode} />}
        <Dismiss violation={violation} />
      </div>
    </article>
  );
}
