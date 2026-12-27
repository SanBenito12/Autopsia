import type { ScanOk } from '@shared/types';
import type { T } from '../lib/i18n';
import { keyed } from '../lib/keyed';
import { basename, layerColor } from '../lib/layers';

interface Props {
  t: T;
  data: ScanOk;
  file: string;
  onPick: (file: string) => void;
  onOpen: (file: string) => void;
  onClose: () => void;
}

/** Ficha del archivo elegido: sus violaciones, lo que importa y quién lo importa. */
export function FileCard({ t, data: { result, edges }, file, onPick, onOpen, onClose }: Props) {
  const node = result.graph.find((n) => n.path === file);
  if (!node) return null;
  const importedBy = result.graph.filter((n) => n.internalImports.includes(file)).map((n) => n.path);
  const violations = result.violations.filter((v) => v.file === file);
  const link = (target: string, isViolation = false) => (
    <li key={target}>
      <button className="mono" style={isViolation ? { color: 'var(--eosin)' } : undefined} onClick={() => onPick(target)}>{target}</button>
    </li>
  );

  return (
    <aside className="node-card selectable">
      <button className="btn quiet close" onClick={onClose} aria-label={t('dismiss')}>×</button>
      <span className="tag" style={{ color: layerColor(Object.keys(result.filesByLayer), node.layer) }}>{node.layer ?? t('graphUnclassified')}</span>
      <h3>{basename(file)}</h3>
      <p className="mono" style={{ color: 'var(--muted)' }}>{file}</p>
      <div style={{ marginTop: 12 }}>
        <button className="btn primary" onClick={() => onOpen(file)}>{t('openInEditor')}</button>
      </div>
      <h4>{t('violationsHere')}</h4>
      {violations.length === 0 && <p className="v" style={{ color: 'var(--muted)' }}>{t('noneHere')}</p>}
      {keyed(violations, (v) => v.message).map(({ key, item }) => <p key={key} className="v">{item.message}</p>)}
      <h4>{t('imports', node.internalImports.length)}</h4>
      <ul>{[...new Set(node.internalImports)].map((target) => link(target, edges.includes(`${file}|${target}`)))}</ul>
      <h4>{t('importedBy', importedBy.length)}</h4>
      <ul>{importedBy.map((source) => link(source))}</ul>
    </aside>
  );
}
