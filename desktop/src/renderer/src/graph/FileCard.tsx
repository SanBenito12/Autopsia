import type { ScanOk } from '@shared/types';
import { Icon } from '../components/Icon';
import { useApp } from '../lib/app-context';
import { keyed } from '../lib/keyed';
import { basename, layerColor } from '../lib/layers';

interface Props {
  data: ScanOk;
  file: string;
  onPick: (file: string) => void;
  /** Ausente si el archivo no es el de la carpeta */
  onOpen?: (file: string) => void;
  onClose: () => void;
}

/** Ficha del archivo elegido: sus problemas, lo que importa y quién lo importa. */
export function FileCard({ data: { result, edges }, file, onPick, onOpen, onClose }: Props) {
  const { t } = useApp();
  const node = result.graph.find((n) => n.path === file);
  if (!node) return null;
  const importedBy = result.graph.filter((n) => n.internalImports.includes(file)).map((n) => n.path);
  const violations = result.violations.filter((v) => v.file === file);
  const link = (target: string, isViolation = false) => (
    <li key={target}><button className={isViolation ? 'link bad' : 'link'} title={target} onClick={() => onPick(target)}>{target}</button></li>
  );

  return (
    <aside className="node-card selectable">
      <button className="btn quiet icon-only close" onClick={onClose} aria-label={t('close')}><Icon name="cross" /></button>
      <p className="layer-name"><i style={{ background: layerColor(Object.keys(result.filesByLayer), node.layer) }} />{node.layer ?? t('graphUnclassified')}</p>
      <h2>{basename(file)}</h2>
      <p className="hint">{file}</p>
      {onOpen && <button className="btn primary" onClick={() => onOpen(file)}>{t('openInEditor')}</button>}
      <h3>{t('problemsHere')}</h3>
      {violations.length === 0 && <p className="hint">{t('noneHere')}</p>}
      <ul>{keyed(violations, (v) => v.message).map(({ key, item }) => <li key={key} className="bad">{item.message}</li>)}</ul>
      <h3>{t('imports', node.internalImports.length)}</h3>
      <ul>{[...new Set(node.internalImports)].map((target) => link(target, edges.includes(`${file}|${target}`)))}</ul>
      <h3>{t('importedBy', importedBy.length)}</h3>
      <ul>{importedBy.map((source) => link(source))}</ul>
    </aside>
  );
}
