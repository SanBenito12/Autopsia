import { analysisCoveragePercent } from '../coverage';
import { AutopsiaConfig, CleanArchVerdict, CleanCodeVerdict, PhaseStatus, ProjectReadiness, ReadinessPhase, ScanResult, Violation } from '../types';
import { computeFeatureHealth } from './feature-health';
import { inferFeatureOrFlow } from './flows';
import { buildRemediationPlan } from './remediation';
import { ARCH_RULES, CLEAN_CODE_RULES, UI_QUALITY_RULES } from './rule-groups';

export { computeFeatureHealth, inferFeatureOrFlow, ARCH_RULES, CLEAN_CODE_RULES, UI_QUALITY_RULES };

type PartialResult = Omit<ScanResult, 'readiness'>;

/** Por debajo no hay arquitectura que juzgar; por encima de la segunda ya es representativa. */
const MIN_COVERAGE = 70;
const GOOD_COVERAGE = 90;
const MIN_LAYERS = 2;
const COMPOSITION = /^(composition|app|di|root|bootstrap)$/i;

/** Los números del escaneo de los que salen el veredicto y las fases. */
interface Evidence {
  isEmpty: boolean;
  coverage: number;
  /** Al menos dos capas con archivos, sin contar composición */
  hasRealLayers: boolean;
  isComplete: boolean;
  analysisIssues: number;
  hasBrokenConfig: boolean;
  smells: number;
  freshArchitecture: number;
  toleratedArchitecture: number;
  quality: number;
  freshQualityErrors: number;
}

const count = (violations: Violation[], rules: Set<string>): number => violations.filter((v) => rules.has(v.rule)).length;

function gatherEvidence(result: PartialResult): Evidence {
  const { analysis, violations: fresh, tolerated = [] } = result;
  const activeLayers = Object.entries(result.filesByLayer ?? {}).filter(([layer, files]) => files > 0 && !COMPOSITION.test(layer));
  return {
    isEmpty: result.totalFiles === 0,
    coverage: analysisCoveragePercent(result),
    hasRealLayers: activeLayers.length >= MIN_LAYERS,
    isComplete: analysis?.complete !== false,
    analysisIssues: analysis?.issues.length ?? 0,
    hasBrokenConfig: (analysis?.configErrors ?? 0) > 0 || (analysis?.ambiguousFiles ?? 0) > 0,
    smells: result.configWarnings?.length ?? 0,
    freshArchitecture: count(fresh, ARCH_RULES),
    toleratedArchitecture: count(tolerated, ARCH_RULES),
    quality: count([...fresh, ...tolerated], UI_QUALITY_RULES),
    freshQualityErrors: count(fresh.filter((v) => v.severity === 'error'), UI_QUALITY_RULES),
  };
}

function judgeArchitecture(e: Evidence): CleanArchVerdict {
  if (e.isEmpty || e.coverage < MIN_COVERAGE || !e.hasRealLayers) return 'unverified';
  if (e.freshArchitecture > 0) return 'failing';
  const hasDoubts = e.toleratedArchitecture > 0 || e.smells > 0 || e.coverage < GOOD_COVERAGE || !e.isComplete;
  return hasDoubts ? 'partial' : 'verified';
}

/** Clean Code: legibilidad y tamaño, separado de la arquitectura. */
function judgeCleanCode(violations: Violation[]): CleanCodeVerdict {
  const findings = violations.filter((v) => CLEAN_CODE_RULES.has(v.rule));
  if (findings.length === 0) return 'clean';
  return findings.some((v) => v.severity === 'error') ? 'failing' : 'improvable';
}

function statusOf(isFailing: boolean, isWarning: boolean): PhaseStatus {
  if (isFailing) return 'fail';
  return isWarning ? 'warn' : 'pass';
}

function evaluatePhases(e: Evidence): ReadinessPhase[] {
  const missingLayers = e.hasRealLayers ? 0 : 1;
  const hasArchitectureDoubts = e.smells > 0 || e.toleratedArchitecture > 0 || !e.hasRealLayers;
  const phases: ReadinessPhase[] = [
    {
      id: 'foundation',
      status: statusOf(e.isEmpty || e.coverage < MIN_COVERAGE || e.hasBrokenConfig, !e.isComplete || !e.hasRealLayers),
      issuesCount: e.analysisIssues + missingLayers,
    },
    {
      id: 'architecture',
      status: statusOf(e.isEmpty || e.freshArchitecture > 0, hasArchitectureDoubts),
      issuesCount: e.freshArchitecture + e.smells + e.toleratedArchitecture + missingLayers,
    },
    { id: 'flows', status: statusOf(e.isEmpty || e.freshQualityErrors > 0, e.quality > 0), issuesCount: e.quality },
  ];
  const has = (status: PhaseStatus) => phases.some((phase) => phase.status === status);
  return [...phases, {
    id: 'production',
    status: statusOf(has('fail'), has('warn')),
    issuesCount: e.analysisIssues + missingLayers + e.freshArchitecture + e.smells + e.quality,
  }];
}

function mapFlows(result: PartialResult, config: AutopsiaConfig): Record<string, string> {
  return Object.fromEntries(result.graph.flatMap(({ path }) => {
    const flow = inferFeatureOrFlow(path, config);
    return flow ? [[path, flow]] : [];
  }));
}

export function computeReadiness(result: PartialResult, config: AutopsiaConfig): ProjectReadiness {
  const allViolations = [...result.violations, ...(result.tolerated ?? [])];
  const evidence = gatherEvidence(result);
  const flowByFile = mapFlows(result, config);
  return {
    cleanArchVerdict: judgeArchitecture(evidence),
    cleanCodeVerdict: judgeCleanCode(allViolations),
    phases: evaluatePhases(evidence),
    features: computeFeatureHealth(result.graph, allViolations, config),
    flowByFile,
    remediationPlan: buildRemediationPlan(allViolations, flowByFile),
  };
}
