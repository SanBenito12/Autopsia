import { useCallback, useEffect, useState } from 'react';
import type { DoctorIssueView, DoctorView, InitPreset, ScanOk } from '@shared/types';
import { Disclosure } from '../components/Disclosure';
import { PRESETS, useInitPreview } from '../hooks/useInitPreview';
import { useApp } from '../lib/app-context';
import { errorMessage } from '../lib/errors';
import type { Key } from '../lib/i18n';
import { keyed } from '../lib/keyed';
import { displayPath } from '../lib/layers';
import { api } from '../platform/api';
import { Loading, Problem } from './states';

const PRESET_LABELS: Record<InitPreset, Key> = {
  auto: 'presetAuto', 'react-native': 'presetRN', expo: 'presetExpo', web: 'presetWeb', backend: 'presetBackend', 'feature-sliced': 'presetFsd',
};

function InitPanel({ root, overwrite, onCreated }: { root: string; overwrite: boolean; onCreated: () => void }) {
  const { t, toast, report } = useApp();
  const [preset, setPreset] = useState<InitPreset>('auto');
  const [isBusy, setIsBusy] = useState(false);
  const { preview, suggestion, failed, retry } = useInitPreview(root, preset, report);

  const create = async () => {
    setIsBusy(true);
    try {
      const response = await api.initWrite(root, preset, overwrite);
      if (!response.ok) throw new Error(response.message);
      toast(t('configCreated'));
      onCreated();
    } catch (error) {
      report(error);
    } finally {
      setIsBusy(false);
    }
  };

  return (
    <div className="init">
      <h3 id="preset-title">{t('preset')}</h3>
      <div className="choices" role="group" aria-labelledby="preset-title">
        {PRESETS.map((id) => <button key={id} aria-pressed={preset === id} onClick={() => setPreset(id)}>{t(PRESET_LABELS[id])}</button>)}
      </div>
      {suggestion && suggestion.preset !== preset && (
        <div className="banner">
          <p>{t('betterPreset', t(PRESET_LABELS[suggestion.preset]), suggestion.percent)}</p>
          <button className="btn" onClick={() => setPreset(suggestion.preset)}>{t('usePreset', t(PRESET_LABELS[suggestion.preset]))}</button>
        </div>
      )}
      {failed && <button className="btn" onClick={retry}>{t('tryAgain')}</button>}
      {!preview && !failed && <p className="hint" role="status">{t('initLoading')}</p>}
      {preview?.coverage.totalFiles === 0 && <p className="caution">{t('initNoFiles')}</p>}
      {preview && preview.coverage.totalFiles > 0 && <>
        <p>{preview.hasNoLayers ? t('noLayersNotice') : t('previewCoverage', preview.coverage.percent, preview.coverage.classifiedFiles, preview.coverage.totalFiles)}</p>
        <Disclosure title={t('seeFile')}><pre className="code tall selectable">{preview.json}</pre></Disclosure>
        <button className="btn primary" onClick={create} disabled={isBusy}>{t(overwrite ? 'overwriteConfig' : 'createConfig')}</button>
      </>}
    </div>
  );
}

function Layers({ root, configPath, hasConfig, onChanged }: { root: string; configPath?: string; hasConfig: boolean; onChanged: () => void }) {
  const { t, report } = useApp();
  const [isCreating, setIsCreating] = useState(false);
  const created = () => {
    setIsCreating(false);
    onChanged();
  };
  return (
    <section>
      <h2>{t('configTitle')}</h2>
      <p>{t(hasConfig ? 'configBody' : 'noConfigBody')}</p>
      {hasConfig && (
        <div className="actions">
          {configPath && <button className="btn" onClick={() => { api.openInEditor(root, configPath).catch(report); }}>{t('openConfig')}</button>}
          <button className="btn quiet" aria-expanded={isCreating} onClick={() => setIsCreating(!isCreating)}>{t('regenerate')}</button>
        </div>
      )}
      {(!hasConfig || isCreating) && <InitPanel root={root} overwrite={hasConfig} onCreated={created} />}
    </section>
  );
}

function Baseline({ root, data, onChanged }: { root: string; data: ScanOk; onChanged: () => void }) {
  const { t, toast, report } = useApp();
  const [isConfirming, setIsConfirming] = useState(false);
  const accepted = data.result.tolerated?.length ?? 0;
  const total = data.result.violations.length + accepted;

  const save = () => {
    setIsConfirming(false);
    api.updateBaseline(root).then((response) => {
      if (!response.ok) throw new Error(response.message);
      toast(t('baselineSaved', response.value.count));
      onChanged();
    }).catch(report);
  };

  return (
    <section>
      <h2>{t('baselineTitle')}</h2>
      <p>{t('baselineBody')}</p>
      {data.hasBaseline && <p>{t('baselineHas', accepted)}</p>}
      {isConfirming ? (
        <div className="banner">
          <p>{t('baselineConfirm', total)}</p>
          <button className="btn quiet" onClick={() => setIsConfirming(false)}>{t('cancel')}</button>
          <button className="btn primary" onClick={save}>{t('confirm')}</button>
        </div>
      ) : <button className="btn" onClick={() => setIsConfirming(true)} disabled={total === 0}>{t('baselineAccept')}</button>}
    </section>
  );
}

function Issue({ root, issue }: { root: string; issue: DoctorIssueView }) {
  const { report } = useApp();
  const { file, line, message, detail, recommendation } = issue;
  return (
    <li className="issue selectable">
      <p>{message}</p>
      {file && <button className="link" title={file} onClick={() => { api.openInEditor(root, file, line).catch(report); }}>{displayPath(root, file)}{line ? `:${line}` : ''}</button>}
      {detail && <p className="hint">{detail}</p>}
      <p className="hint">{recommendation}</p>
    </li>
  );
}

const Issues = ({ root, issues }: { root: string; issues: DoctorIssueView[] }) => (
  <ul className="issues">{keyed(issues, ({ file, line, message }) => `${file}:${line}:${message}`).map(({ key, item }) => <Issue key={key} root={root} issue={item} />)}</ul>
);

function Technical({ root, report: { status, configPath, tsconfigPath, typescriptVersion, totalFiles, classifiedFiles, detected, issues, warnings = [] } }: { root: string; report: DoctorView }) {
  const { t } = useApp();
  return (
    <section>
      <h2>{t('technicalTitle')}</h2>
      <p>{status === 'ready' ? t('technicalReady') : t('technicalIssues', issues.length)}</p>
      <dl className="facts selectable">
        {classifiedFiles !== null && <><dt>{t('filterLayer')}</dt><dd>{t('classified', classifiedFiles, totalFiles)}</dd></>}
        <dt>{t('detectedLayers')}</dt><dd>{detected.length > 0 ? detected.map(({ name, folders }) => `${name} (${folders.join(', ')})`).join('; ') : t('noneHere')}</dd>
        <dt>{t('configFile')}</dt><dd title={configPath}>{displayPath(root, configPath)}</dd>
        <dt>tsconfig</dt><dd title={tsconfigPath}>{displayPath(root, tsconfigPath)}</dd>
        <dt>TypeScript</dt><dd>{typescriptVersion}</dd>
      </dl>
      {issues.length > 0 && <Issues root={root} issues={issues} />}
      {warnings.length > 0 && <Disclosure title={t('configAdvice')} count={warnings.length}><Issues root={root} issues={warnings} /></Disclosure>}
    </section>
  );
}

function useDoctor(root: string, version: unknown) {
  const { lang } = useApp();
  const [state, setState] = useState<{ report?: DoctorView; error?: string }>({});
  const run = useCallback(() => {
    let isActive = true;
    setState({});
    api.doctor(root, lang)
      .then((response) => { if (isActive) setState(response.ok ? { report: response.value } : { error: response.message }); })
      .catch((error) => { if (isActive) setState({ error: errorMessage(error) }); });
    return () => { isActive = false; };
  }, [root, lang]);
  // Cada análisis nuevo puede haber cambiado la configuración
  useEffect(run, [run, version]);
  return { ...state, run };
}

interface Props {
  root: string;
  data: ScanOk | null;
  configPath?: string;
  hasConfig: boolean;
  onChanged: () => void;
}

/** Lo que casi nunca hace falta tocar: capas, problemas aceptados y detalles técnicos. */
export function Settings({ root, data, configPath, hasConfig, onChanged }: Props) {
  const { t } = useApp();
  const { report, error, run } = useDoctor(root, data);
  return (
    <div className="page">
      <div className="settings">
        <Layers key={String(hasConfig)} root={root} configPath={configPath} hasConfig={hasConfig} onChanged={onChanged} />
        {data && <Baseline root={root} data={data} onChanged={onChanged} />}
        {report && <Technical root={root} report={report} />}
        {error && <Problem title={t('scanFailed')} body={error}><button className="btn" onClick={run}>{t('tryAgain')}</button></Problem>}
        {!report && !error && <Loading text={t('technicalRunning')} />}
      </div>
    </div>
  );
}
