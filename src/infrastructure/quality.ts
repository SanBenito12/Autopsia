import { SourceFile } from 'ts-morph';
import { DEFAULT_LIMITS } from '../domain/limits';
import { QualityLimits } from '../domain/types';
import { Fact } from './checks/ast';
import { asyncClientComponents } from './checks/client-boundary';
import { bugRiskFacts } from './checks/bug-risk';
import { cleanCodeFacts } from './checks/clean-code';
import { componentSizeFacts } from './checks/component-size';
import { deadControlFacts } from './checks/dead-controls';
import { dataSafetyFacts } from './checks/data-safety';
import { derivedStateFacts } from './checks/derived-state';
import { devValueFacts } from './checks/dev-values';
import { directFetchFacts } from './checks/direct-fetch';
import { listFacts } from './checks/lists';
import { lostResultFacts } from './checks/lost-results';
import { memoryLeakFacts } from './checks/memory-leaks';
import { rawTextFacts } from './checks/raw-text';
import { reactHookFacts } from './checks/react-hooks';
import { reactTrapFacts } from './checks/react-traps';
import { renderCostFacts } from './checks/render-cost';
import { responseDataFacts } from './checks/response-data';
import { runtimeGlobalFacts } from './checks/runtime-globals';
import { runtimeSafetyFacts } from './checks/runtime-safety';
import { securityFacts } from './checks/security';
import { openActionFacts } from './checks/server-actions';
import { serverSecurityFacts } from './checks/server-security';
import { sessionSafetyFacts } from './checks/session-safety';
import { RuntimeContext } from './platform';

/** Comprobaciones que no tienen sentido fuera del móvil o de un navegador. */
const NATIVE_ONLY = new Set<Fact['kind']>([
  'missing-keyboard-avoiding', 'animated-js-driver', 'animation-leak', 'scrollview-map', 'flatlist-key', 'flatlist-render', 'nested-list',
  'raw-text',
]);
const NOT_IN_NODE = new Set<Fact['kind']>([...NATIVE_ONLY, 'console-in-prod', 'cleartext-http']);
/** En el cliente es normal leer un token sin comprobarlo: quien decide es el servidor. */
const SERVER_ONLY = new Set<Fact['kind']>(['unverified-jwt']);
/** Mismo problema, distinta explicación: en web no hay bridge ni App Transport Security. */
const WEB_VARIANT: Partial<Record<Fact['kind'], Fact['kind']>> = {
  'console-in-prod': 'console-in-web',
  'cleartext-http': 'cleartext-http-web',
};

/** Un script propio o una prueba no llega a nadie: ahí es normal borrar todo o fiarse del servidor local. */
const TOOLING = /(^|\/)(scripts?|tools?|tests?|e2e|__tests__|seeds?|fixtures?)\/|\.(test|spec|e2e-spec)\.[cm]?[jt]sx?$/i;
const ONLY_IN_PRODUCT = new Set<Fact['kind']>([
  'text-sort', 'whole-table', 'loose-tls', 'logged-secret', 'plain-password', 'weak-hash', 'endless-session', 'expired-session', 'leaked-stack', 'exposed-cookie',
]);

function adaptToPlatform(facts: Fact[], platform: RuntimeContext['platform']): Fact[] {
  if (platform === 'node') return facts.filter((fact) => !NOT_IN_NODE.has(fact.kind));
  if (platform === 'react-native') return facts.filter((fact) => !SERVER_ONLY.has(fact.kind));
  if (platform !== 'web') return facts;
  return facts
    .filter((fact) => !NATIVE_ONLY.has(fact.kind) && !SERVER_ONLY.has(fact.kind))
    .map((fact) => ({ ...fact, kind: WEB_VARIANT[fact.kind] ?? fact.kind }));
}

export interface FactContext extends RuntimeContext {
  /** El archivo pertenece a la capa de dominio: además se buscan globales del entorno. */
  domain?: boolean;
  /** Ruta relativa al proyecto. */
  file?: string;
}

export function collectCodeFacts(sf: SourceFile, limits: QualityLimits = {}, context: FactContext = { react: true }): Fact[] {
  const resolved = { ...DEFAULT_LIMITS, ...limits };
  const facts = [
    ...listFacts(sf),
    ...componentSizeFacts(sf, resolved),
    ...directFetchFacts(sf),
    ...memoryLeakFacts(sf),
    ...renderCostFacts(sf),
    ...runtimeSafetyFacts(sf),
    ...cleanCodeFacts(sf, resolved),
    ...bugRiskFacts(sf, context.react),
    ...(context.react ? [...reactHookFacts(sf), ...derivedStateFacts(sf), ...rawTextFacts(sf), ...deadControlFacts(sf), ...asyncClientComponents(sf), ...openActionFacts(sf), ...reactTrapFacts(sf)] : []),
    ...lostResultFacts(sf),
    ...dataSafetyFacts(sf),
    ...securityFacts(sf),
    ...sessionSafetyFacts(sf),
    ...serverSecurityFacts(sf),
    ...responseDataFacts(sf),
    ...devValueFacts(sf, context),
    ...runtimeGlobalFacts(sf, context.domain === true),
  ];
  const isTooling = TOOLING.test(context.file?.replace(/\\/g, '/') ?? '');
  const relevant = isTooling ? facts.filter((fact) => !ONLY_IN_PRODUCT.has(fact.kind)) : facts;
  return adaptToPlatform(relevant, context.platform).sort((a, b) => a.line - b.line);
}
