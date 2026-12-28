import { ReportComparison, ScanResult } from '../../domain/types';
import { present, t } from '../../shared/i18n';
import { coverageSection, healthSection } from './coverage';
import { readinessSection } from './readiness';
import { locationOf } from './style';
import { findingsSection, strengthsSection } from './findings';
import { headline, nextSection, quickJudgement, todoSection } from './summary';

export interface ReportOptions {
  /** Cada hallazgo y el detalle técnico, no solo lo primero */
  isFull?: boolean;
  /** Carpeta escrita en el comando, para que los siguientes se puedan copiar tal cual */
  place?: string;
}

/** Lo mismo que el Resumen de la app: el veredicto, qué arreglar primero y qué hacer después. */
export function printReport(result: ScanResult, { isFull = false, place = '' }: ReportOptions = {}): void {
  const judged = quickJudgement(result);
  const body = isFull
    ? [...findingsSection(result), ...strengthsSection(result), ...coverageSection(result), ...healthSection(result), ...readinessSection(result)]
    : [...todoSection(judged, { place }), ...nextSection(judged.verdict, place)];
  console.log([...headline(judged), ...body].join('\n'));
}

const percent = (value: number | null): string => value === null ? 'N/A' : `${value}%`;

export function printComparison({ added, resolved, persistent, coverage }: ReportComparison): void {
  const { previous, current, delta } = coverage;
  const points = delta === null ? 'N/A' : t('compare.points', { p0: delta > 0 ? '+' : '', p1: delta });
  const rows = [
    ...added.map((violation) => ({ label: t('compare.new'), violation })),
    ...resolved.map((violation) => ({ label: t('compare.resolved'), violation })),
  ];
  console.log([
    t('compare.summary', { p0: added.length, p1: resolved.length, p2: persistent.length }),
    t('compare.coverage', { p0: percent(previous), p1: percent(current), p2: points }),
    ...rows.map(({ label, violation }) => `    ${label}: ${locationOf(violation)} · ${violation.rule} · ${present(violation).message}`),
    '',
  ].join('\n'));
}
