import { useEffect, useMemo, useRef, useState } from 'react';
import type { ScanOk } from '@shared/types';
import { FileCard } from '../graph/FileCard';
import { buildModel, NO_LAYER } from '../graph/model';
import { createScene, type Scene } from '../graph/scene';
import type { T } from '../lib/i18n';
import { layerColor } from '../lib/layers';
import { api } from '../platform/api';

export function Graph({ t, data, root }: { t: T; data: ScanOk; root: string }) {
  const { graph } = data.result;
  const svgRef = useRef<SVGSVGElement>(null);
  const sceneRef = useRef<Scene | null>(null);
  const [hidden, setHidden] = useState<Set<string>>(new Set());
  const [onlyViolations, setOnlyViolations] = useState(false);
  const [query, setQuery] = useState('');
  const [selected, setSelected] = useState<string | null>(null);
  const model = useMemo(() => buildModel(data), [data]);

  useEffect(() => {
    if (!svgRef.current) return;
    const scene = createScene(svgRef.current, model, setSelected);
    sceneRef.current = scene;
    return () => scene.destroy();
  }, [model]);

  const [missing, setMissing] = useState(false);
  useEffect(() => {
    if (selected) setMissing(false);
    if (selected && !graph.some(node => node.path === selected)) {
      setMissing(true);
      setSelected(null);
    }
  }, [graph, selected]);

  // Filtros de capa, búsqueda y selección sin reiniciar la simulación
  useEffect(() => {
    sceneRef.current?.filter({ hidden, onlyViolations, query, selected });
  }, [model, hidden, onlyViolations, query, selected]);

  const toggle = (layer: string) => setHidden((prev) => {
    const next = new Set(prev);
    if (!next.delete(layer)) next.add(layer);
    return next;
  });
  const pick = (id: string) => {
    setSelected(id);
    sceneRef.current?.focus(id);
  };
  const pickFirstMatch = () => {
    const match = graph.find((n) => n.path.toLowerCase().includes(query.trim().toLowerCase()));
    if (match) pick(match.path);
  };
  const chip = (id: string, label: string, color: string) => (
    <button key={id} className="chip" aria-pressed={!hidden.has(id)} onClick={() => toggle(id)}>
      <i style={{ background: color }} />{label}
    </button>
  );

  return (
    <div className="graph-view">
      <svg ref={svgRef} role="img" aria-label={t('tabGraph')} />
      <div className="graph-controls">
        <div className="chips">
          {model.layers.map((layer) => chip(layer, layer, layerColor(model.layers, layer)))}
          {graph.some((n) => !n.layer) && chip(NO_LAYER, t('graphUnclassified'), 'var(--layer-none)')}
          <button className="chip violations" aria-pressed={onlyViolations} onClick={() => setOnlyViolations((v) => !v)}>
            <i style={{ background: 'var(--eosin)' }} />{t('onlyViolations')}
          </button>
        </div>
        <input
          className="search" aria-label={t('graphSearch')} placeholder={t('graphSearch')} value={query} onChange={(e) => setQuery(e.target.value)}
          onKeyDown={(e) => { if (e.key === 'Enter') pickFirstMatch(); }}
        />
        <button className="btn" style={{ height: 26 }} onClick={() => sceneRef.current?.reset()}>{t('graphReset')}</button>
      </div>
      <div className="legend">
        <span><i className="v" />{t('graphLegendViolation')}</span>
        <span><i />{t('graphLegendImport')}</span>
      </div>
      {missing && !selected && <button className="lost-file btn" onClick={() => setMissing(false)}>{t('lostFile')} ×</button>}
      {selected && graph.some(node => node.path === selected) && (
        <FileCard t={t} data={data} file={selected} onPick={pick} onOpen={(file) => api.openInEditor(root, file)} onClose={() => setSelected(null)} />
      )}
    </div>
  );
}
