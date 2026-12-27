import { useCallback, useEffect, useState } from 'react';
import type { InitPreset, ScanOk } from '@shared/types';
import { api } from '../platform/api';
import { PRESETS, useInitPreview } from '../hooks/useInitPreview';
import { errorMessage } from '../lib/errors';
import type { Key, T } from '../lib/i18n';
import type { PushToast } from '../components/Toasts';

interface Props {
  t: T;
  root: string;
  data: ScanOk | null;
  hasConfig: boolean;
  configPath?: string;
  onChanged: () => void;
  toast: PushToast;
}

export function Config({ t, root, data, hasConfig, configPath, onChanged, toast }: Props) {
  const [showInit, setShowInit] = useState(!hasConfig);
  useEffect(() => setShowInit(!hasConfig), [hasConfig]);

  return (
    <div className="page">
      <div className="page-inner">
        {hasConfig ? (
          <>
            <h3 className="page-title">{t('configFile')}</h3>
            <p className="mono selectable" style={{ color: 'var(--ink-2)', margin: '4px 0 12px' }}>{configPath}</p>
            <div style={{ display: 'flex', gap: 8 }}>
              {configPath && <button className="btn" onClick={() => api.openInEditor(root, configPath)}>{t('openConfig')}</button>}
              <button className="btn quiet" onClick={() => setShowInit((s) => !s)}>{t('regenerate')}</button>
            </div>
            {showInit && <InitPanel t={t} root={root} overwrite onCreated={onChanged} toast={toast} />}
            {data && <Baseline t={t} root={root} data={data} onChanged={onChanged} toast={toast} />}
          </>
        ) : (
          <>
            <h2 className="page-title">{t('noConfigTitle')}</h2>
            <p className="lead" style={{ color: 'var(--ink-2)', maxWidth: '64ch' }}>{t('noConfigBody')}</p>
            <InitPanel t={t} root={root} overwrite={false} onCreated={onChanged} toast={toast} />
          </>
        )}
      </div>
    </div>
  );
}

const PRESET_LABELS: Record<InitPreset, Key> = { auto: 'presetAuto', 'react-native': 'presetRN', expo: 'presetExpo', web: 'presetWeb', backend: 'presetBackend', 'feature-sliced': 'presetFsd' };

interface InitPanelProps {
  t: T;
  root: string;
  overwrite: boolean;
  onCreated: () => void;
  toast: PushToast;
}

function InitPanel({ t, root, overwrite, onCreated, toast }: InitPanelProps) {
  const [preset, setPreset] = useState<InitPreset>('auto');
  const [busy, setBusy] = useState(false);
  const report = useCallback((error: unknown) => toast(t('engineError', errorMessage(error)), 'err'), [t, toast]);
  const { preview, suggestion, failed, retry } = useInitPreview(root, preset, report);

  const create = async () => {
    setBusy(true);
    try {
      const res = await api.initWrite(root, preset, overwrite);
      if (!res.ok) throw new Error(res.message);
      toast(t('configCreated'));
      onCreated();
    } catch (error) {
      report(error);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="section">
      <h3>{t('preset')}</h3>
      <div className="seg" role="group" style={{ margin: '6px 0 4px' }}>
        {PRESETS.map((id) => (
          <button key={id} aria-pressed={preset === id} onClick={() => setPreset(id)}>{t(PRESET_LABELS[id])}</button>
        ))}
      </div>
      {suggestion && suggestion.preset !== preset && (
        <div className="confirm" style={{ margin: '10px 0' }}>
          <span>{t('betterPreset', t(PRESET_LABELS[suggestion.preset]), suggestion.percent)}</span>
          <button className="btn primary" onClick={() => setPreset(suggestion.preset)}>{t('usePreset', t(PRESET_LABELS[suggestion.preset]))}</button>
        </div>
      )}
      {failed && <button className="btn" onClick={retry}>{t('tryAgain')}</button>}
      {!preview && !failed && <div className="loading" style={{ placeItems: 'start', padding: '16px 0' }}><div><div className="band" style={{ margin: '0 0 10px' }}><span /></div>{t('initLoading')}</div></div>}
      {preview && (
        <>
          <div className="meter"><span style={{ width: `${preview.coverage.percent}%` }} /></div>
          <p style={{ color: 'var(--ink-2)', fontSize: 12.5 }}>
            {t('previewCoverage', preview.coverage.percent, preview.coverage.classifiedFiles, preview.coverage.totalFiles)}
          </p>
          {preview.coverage.totalFiles === 0 ? (
            <p className="warnline">{t('initNoFiles')}</p>
          ) : (
            <>
              {preview.hasNoLayers && <p className="warnline">{t('noLayersNotice')}</p>}
              <pre className="json mono selectable">{preview.json}</pre>
              <button className="btn primary" onClick={create} disabled={busy}>{overwrite ? t('overwriteConfig') : t('createConfig')}</button>
            </>
          )}
        </>
      )}
    </div>
  );
}

function Baseline({ t, root, data, onChanged, toast }: { t: T; root: string; data: ScanOk; onChanged: () => void; toast: PushToast }) {
  const [confirming, setConfirming] = useState(false);
  const total = data.result.violations.length + (data.result.tolerated?.length ?? 0);

  const save = async () => {
    setConfirming(false);
    const res = await api.updateBaseline(root);
    if (!res.ok) { toast(t('engineError', res.message), 'err'); return; }
    toast(t('baselineSaved', res.value.count));
    onChanged();
  };

  return (
    <div className="section">
      <h3>{t('baselineTitle')}</h3>
      <p>{t('baselineBody')}</p>
      <p style={{ color: 'var(--ink)' }}>
        {data.hasBaseline ? t('baselineHas', data.result.tolerated?.length ?? 0) : t('baselineNone')}
      </p>
      {confirming ? (
        <div className="confirm">
          <span>{t('baselineConfirm', total)}</span>
          <button className="btn quiet" onClick={() => setConfirming(false)}>{t('cancel')}</button>
          <button className="btn primary" onClick={save}>{t('confirm')}</button>
        </div>
      ) : (
        <button className="btn" onClick={() => setConfirming(true)} disabled={total === 0}>{t('baselineAccept')}</button>
      )}
    </div>
  );
}
