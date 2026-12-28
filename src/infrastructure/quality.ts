import { SourceFile } from 'ts-morph';
import { DEFAULT_LIMITS } from '../domain/limits';
import { QualityLimits } from '../domain/types';
import { Fact } from './checks/ast';
import { asyncClientComponents } from './checks/client-boundary';
import { bugRiskFacts } from './checks/bug-risk';
import { cleanCodeFacts } from './checks/clean-code';
import { componentSizeFacts } from './checks/component-size';
import { deadControlFacts } from './checks/dead-controls';
import { derivedStateFacts } from './checks/derived-state';
import { devValueFacts } from './checks/dev-values';
import { directFetchFacts } from './checks/direct-fetch';
import { listFacts } from './checks/lists';
import { memoryLeakFacts } from './checks/memory-leaks';
import { rawTextFacts } from './checks/raw-text';
import { reactHookFacts } from './checks/react-hooks';
import { renderCostFacts } from './checks/render-cost';
import { responseDataFacts } from './checks/response-data';
import { runtimeGlobalFacts } from './checks/runtime-globals';
import { runtimeSafetyFacts } from './checks/runtime-safety';
import { securityFacts } from './checks/security';
import { openActionFacts } from './checks/server-actions';
import { serverSecurityFacts } from './checks/server-security';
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
    ...(context.react ? [...reactHookFacts(sf), ...derivedStateFacts(sf), ...rawTextFacts(sf), ...deadControlFacts(sf), ...asyncClientComponents(sf), ...openActionFacts(sf)] : []),
    ...securityFacts(sf),
    ...serverSecurityFacts(sf),
    ...responseDataFacts(sf),
    ...devValueFacts(sf, context),
    ...runtimeGlobalFacts(sf, context.domain === true),
  ];
  return adaptToPlatform(facts, context.platform).sort((a, b) => a.line - b.line);
}
