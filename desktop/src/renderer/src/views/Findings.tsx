import { useEffect, useMemo, useState } from 'react';
import type { ComparisonView, ScanOk } from '@shared/types';
import { Icon } from '../components/Icon';
import { Popover } from '../components/Popover';
import { useApp } from '../lib/app-context';
import { countActive, KINDS, NO_FILTERS, sectionsOf, type Filters, type Kind, type Row, type Section, type SectionId } from '../lib/findings';
import { keyed } from '../lib/keyed';
import { basename, dirname } from '../lib/layers';
import { FindingDetail, type Acceptance } from './FindingDetail';

export interface Selection {
  row: string;
  /** Cuál de los repetidos */
  index: number;
}

interface Props {
  data: ScanOk;
  root: string;
  filters: Filters;
  onFilters: (filters: Filters) => void;
  selection: Selection | null;
  onSelect: (selection: Selection) => void;
  comparison: ComparisonView | null;
  onCloseComparison: () => void;
  onSummary: () => void;
  acceptance?: Acceptance;
}

const SECTION_TITLES = { blocks: 'sectionBlocks', review: 'sectionReview', later: 'sectionLater', accepted: 'sectionAccepted' } as const satisfies Record<SectionId, string>;
const SECTION_ICONS = { blocks: 'cross', review: 'alert', later: 'wait', accepted: 'check' } as const;
const KIND_TITLES = {
  layers: 'kindLayers', bugs: 'kindBugs', security: 'kindSecurity', speed: 'kindSpeed', release: 'kindRelease', tests: 'kindTests', tidy: 'kindTidy',
} as const satisfies Record<Kind, string>;

function FilterPanel({ data, filters, onFilters }: Pick<Props, 'data' | 'filters' | 'onFilters'>) {
  const { t } = useApp();
  const { result } = data;
  const flows = (result.readiness?.features ?? []).map(({ name }) => name);
  const layers = Object.keys(result.filesByLayer);
  const field = (label: string, value: string | null, options: [id: string, name: string][], change: (next: string | null) => void) => options.length > 0 && (
    <label>
      {label}
      <select value={value ?? ''} onChange={(event) => change(event.target.value || null)}>
        <option value="">{t('filterAny')}</option>
        {options.map(([id, name]) => <option key={id} value={id}>{name}</option>)}
      </select>
    </label>
  );
  return (
    <div className="filter-panel">
      {field(t('filterKind'), filters.kind, (Object.keys(KINDS) as Kind[]).map((kind) => [kind, t(KIND_TITLES[kind])]), (kind) => onFilters({ ...filters, kind: kind as Kind | null }))}
      {field(t('filterFlow'), filters.flow, flows.map((flow) => [flow, flow]), (flow) => onFilters({ ...filters, flow }))}
      {field(t('filterLayer'), filters.layer, layers.map((layer) => [layer, layer]), (layer) => onFilters({ ...filters, layer }))}
      {countActive(filters) > 0 && <button className="btn" onClick={() => onFilters({ ...NO_FILTERS, query: filters.query })}>{t('clearFilters')}</button>}
    </div>
  );
}

function Toolbar(props: Pick<Props, 'data' | 'filters' | 'onFilters'>) {
  const { t } = useApp();
  const { filters, onFilters } = props;
  const active = countActive(filters);
  return (
    <div className="toolbar">
      <label className="search"><Icon name="search" />
        <input aria-label={t('search')} placeholder={t('search')} value={filters.query} onChange={(event) => onFilters({ ...filters, query: event.target.value })} />
      </label>
      <Popover label={t('filters')} className={`btn ${active > 0 ? 'on' : ''}`} trigger={<><Icon name="filter" />{t('filters')}{active > 0 && <span className="count">{active}</span>}</>}>
        {() => <FilterPanel {...props} />}
      </Popover>
    </div>
  );
}

const optionId = (row: string, index: number): string => `finding-${row}-${index}`;

function Place({ file, line }: { file: string; line?: number }) {
  return <><span className="file">{basename(file)}{line ? `:${line}` : ''}</span><span className="folder">{dirname(file)}</span></>;
}

/** Un problema, o varios iguales que se despliegan al elegirlos. */
function RowItem({ row, icon, selection, onSelect }: { row: Row; icon: (typeof SECTION_ICONS)[SectionId]; selection: Selection | null; onSelect: Props['onSelect'] }) {
  const { key, title, group: { violations } } = row;
  const isCurrent = selection?.row === key;
  const isRepeated = violations.length > 1;
  const [first] = violations;
  const [isFolded, setIsFolded] = useState(false);
  const isExpanded = isRepeated && isCurrent && !isFolded;
  const choose = () => {
    setIsFolded(isExpanded);
    if (!isCurrent) onSelect({ row: key, index: 0 });
  };
  return (
    <li>
      <button
        id={isRepeated ? undefined : optionId(key, 0)} className="finding" aria-current={isCurrent && !isRepeated ? true : undefined}
        aria-expanded={isRepeated ? isExpanded : undefined} onClick={choose}
      >
        <Icon name={isRepeated ? 'chevron' : icon} />
        <span className="finding-text">
          <span className="finding-title">{isRepeated ? title : first.message}</span>
          {!isRepeated && <span className="finding-place"><Place file={first.file} line={first.line} /></span>}
        </span>
        {isRepeated && <span className="count">{violations.length}</span>}
      </button>
      {isExpanded && (
        <ul className="places">
          {keyed(violations, ({ file, line, message }) => `${file}:${line}:${message}`).map(({ key: place, item: { file, line } }, index) => (
            <li key={place}>
              <button id={optionId(key, index)} className="finding-place" aria-current={selection.index === index || undefined} onClick={() => onSelect({ row: key, index })}>
                <Place file={file} line={line} />
              </button>
            </li>
          ))}
        </ul>
      )}
    </li>
  );
}

function SectionBlock({ section, isOpen, onToggle, ...rest }: { section: Section; isOpen: boolean; onToggle: () => void } & Pick<Props, 'selection' | 'onSelect'>) {
  const { t } = useApp();
  const { id, rows, total } = section;
  return (
    <section className={`findings-section ${id}`}>
      <h3><button aria-expanded={isOpen} onClick={onToggle}><Icon name="chevron" /><span>{t(SECTION_TITLES[id])}</span><span className="count">{total}</span></button></h3>
      {isOpen && <ul>{rows.map((row) => <RowItem key={row.key} row={row} icon={SECTION_ICONS[id]} {...rest} />)}</ul>}
    </section>
  );
}

/** Lo que impide publicar y lo que hay que mirar se ve siempre; el resto, si se pide. */
const OPEN_FIRST: ReadonlySet<SectionId> = new Set<SectionId>(['blocks', 'review']);

function useOpenSections(sections: Section[], filters: Filters, selection: Selection | null) {
  const [changed, setChanged] = useState<Partial<Record<SectionId, boolean>>>({});
  const isFiltering = filters.query.trim() !== '' || countActive(filters) > 0;
  const holdsSelection = (section: Section) => section.rows.some(({ key }) => key === selection?.row);
  const isOpen = (section: Section): boolean =>
    changed[section.id] ?? (OPEN_FIRST.has(section.id) || isFiltering || sections.length === 1 || holdsSelection(section));
  return { isOpen, toggle: (section: Section) => setChanged({ ...changed, [section.id]: !isOpen(section) }) };
}

const isTyping = (target: EventTarget | null): boolean => target instanceof HTMLElement && target.closest('input, select, textarea, [role=tablist], .popover') !== null;

/** Recorre con ↑ y ↓ lo que está a la vista, también dentro de los repetidos. */
function useArrows(places: Selection[], selection: Selection | null, onSelect: Props['onSelect']) {
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const step = event.key === 'ArrowDown' ? 1 : event.key === 'ArrowUp' ? -1 : 0;
      if (step === 0 || isTyping(event.target)) return;
      event.preventDefault();
      const position = places.findIndex(({ row, index }) => row === selection?.row && index === selection.index);
      const next = places[Math.min(places.length - 1, Math.max(0, position + step))];
      if (next) onSelect(next);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [places, selection, onSelect]);
}

function Compared({ comparison: { added, resolved, persistent, source, previousSource }, onClose }: { comparison: ComparisonView; onClose: () => void }) {
  const { t } = useApp();
  const isOtherBranch = source?.branch && previousSource?.branch && source.branch !== previousSource.branch;
  return (
    <div className="banner" role="status">
      <p>{t('compared', added.length, resolved.length, persistent.length)}{isOtherBranch && ` ${t('comparedBranch', previousSource.branch!, source.branch!)}`}</p>
      <button className="btn quiet" onClick={onClose}>{t('close')}</button>
    </div>
  );
}

/** Con mucho zoom el detalle queda debajo de la lista: elegir un problema lo lleva a la vista. */
const showDetail = (): void => { requestAnimationFrame(() => document.querySelector('.detail')?.scrollIntoView({ block: 'nearest' })); };

export function Findings({ data, root, filters, onFilters, selection, onSelect, comparison, onCloseComparison, onSummary, acceptance }: Props) {
  const { t } = useApp();
  const sections = useMemo(() => sectionsOf(data, filters), [data, filters]);
  const { isOpen, toggle } = useOpenSections(sections, filters, selection);
  const rows = sections.flatMap((section) => section.rows);
  const current = rows.find(({ key }) => key === selection?.row);
  const index = Math.min(selection?.index ?? 0, (current?.group.violations.length ?? 1) - 1);
  const places = useMemo(() => sections.filter(isOpen).flatMap((section) => section.rows.flatMap(({ key, group }) =>
    key === selection?.row ? group.violations.map((_, position) => ({ row: key, index: position })) : [{ row: key, index: 0 }])), [sections, selection, isOpen]);
  useArrows(places, selection, onSelect);
  const pick = (next: Selection) => {
    onSelect(next);
    showDetail();
  };

  useEffect(() => {
    if (selection) document.getElementById(optionId(selection.row, selection.index))?.scrollIntoView({ block: 'nearest' });
  }, [selection]);

  // Al entrar o al filtrar siempre hay algo que leer a la derecha
  const firstOpen = sections.find(isOpen)?.rows[0]?.key;
  useEffect(() => {
    if (!current && firstOpen) onSelect({ row: firstOpen, index: 0 });
  }, [current, firstOpen, onSelect]);

  const { result, verdict } = data;
  if (result.violations.length === 0 && !result.tolerated?.length) {
    return (
      <div className="state">
        <h2>{t('cleanTitle')}</h2>
        <p>{verdict.blindSpots > 0 ? t('cleanPartial') : t('cleanBody', result.totalFiles)}</p>
        <button className="btn" onClick={onSummary}>{t('seeWhatIsMissing')}</button>
      </div>
    );
  }
  return (
    <div className="findings">
      <div className="list-pane">
        <Toolbar data={data} filters={filters} onFilters={onFilters} />
        {comparison && <Compared comparison={comparison} onClose={onCloseComparison} />}
        <div className="list">
          {sections.length === 0 && <div className="no-matches"><p>{t('noMatches')}</p><button className="btn" onClick={() => onFilters(NO_FILTERS)}>{t('clearFilters')}</button></div>}
          {sections.map((section) => (
            <SectionBlock key={section.id} section={section} isOpen={isOpen(section)} onToggle={() => toggle(section)} selection={selection} onSelect={pick} />
          ))}
        </div>
      </div>
      {current
        ? <FindingDetail data={data} key={`${current.key}-${index}`} row={current} index={index} root={root} acceptance={acceptance} onMove={(next) => onSelect({ row: current.key, index: next })} />
        : <p className="detail placeholder">{t(selection ? 'lostFinding' : 'selectFinding')}</p>}
    </div>
  );
}
