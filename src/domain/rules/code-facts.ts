import { MessageKey } from '../../shared/i18n';
import { factSuppressed } from '../ignores';
import { CodeFactKind, FileNode, Violation } from '../types';
import { toViolation } from '../violation';

/**
 * Reglas de calidad, bugs y seguridad. No miran imports sino patrones del AST
 * que el escáner deja en FileNode.codeFacts.
 */
const MESSAGES: Partial<Record<CodeFactKind, { rule: string; message: MessageKey; detail: MessageKey }>> = {
  'scrollview-map': { rule: 'scrollview-map', message: 'rule.scrollMap', detail: 'rule.scrollMapHint' },
  'flatlist-key': { rule: 'flatlist-performance', message: 'rule.listKey', detail: 'rule.listKeyHint' },
  'flatlist-render': { rule: 'flatlist-performance', message: 'rule.listRender', detail: 'rule.listRenderHint' },
  'component-size': { rule: 'component-size', message: 'rule.componentSize', detail: 'rule.componentSizeHint' },
  'hook-size': { rule: 'component-size', message: 'rule.hookSize', detail: 'rule.hookSizeHint' },
  'timer-leak': { rule: 'memory-leak', message: 'rule.timerLeak', detail: 'rule.timerLeakHint' },
  'listener-leak': { rule: 'memory-leak', message: 'rule.listenerLeak', detail: 'rule.listenerLeakHint' },
  'animation-leak': { rule: 'memory-leak', message: 'rule.animationLeak', detail: 'rule.animationLeakHint' },
  'inline-context-value': { rule: 'render-bottleneck', message: 'rule.inlineContext', detail: 'rule.inlineContextHint' },
  'high-freq-context': { rule: 'render-bottleneck', message: 'rule.highFreqContext', detail: 'rule.highFreqContextHint' },
  'heavy-render-compute': { rule: 'render-bottleneck', message: 'rule.heavyRender', detail: 'rule.heavyRenderHint' },
  'animated-js-driver': { rule: 'render-bottleneck', message: 'rule.animatedJsDriver', detail: 'rule.animatedJsDriverHint' },
  'console-in-prod': { rule: 'render-bottleneck', message: 'rule.consoleInProd', detail: 'rule.consoleInProdHint' },
  'async-use-effect': { rule: 'runtime-safety', message: 'rule.asyncUseEffect', detail: 'rule.asyncUseEffectHint' },
  'unsafe-json-parse': { rule: 'runtime-safety', message: 'rule.unsafeJsonParse', detail: 'rule.unsafeJsonParseHint' },
  'silent-catch': { rule: 'runtime-safety', message: 'rule.silentCatch', detail: 'rule.silentCatchHint' },
  'stuck-loading': { rule: 'runtime-safety', message: 'rule.stuckLoading', detail: 'rule.stuckLoadingHint' },
  'state-mutation': { rule: 'runtime-safety', message: 'rule.stateMutation', detail: 'rule.stateMutationHint' },
  'insecure-token-storage': { rule: 'runtime-safety', message: 'rule.insecureTokenStorage', detail: 'rule.insecureTokenStorageHint' },
  'cleartext-http': { rule: 'runtime-safety', message: 'rule.cleartextHttp', detail: 'rule.cleartextHttpHint' },
  'hardcoded-secret': { rule: 'runtime-safety', message: 'rule.hardcodedSecret', detail: 'rule.hardcodedSecretHint' },
  'async-effect-race': { rule: 'runtime-safety', message: 'rule.asyncEffectRace', detail: 'rule.asyncEffectRaceHint' },
  'missing-keyboard-avoiding': { rule: 'render-bottleneck', message: 'rule.missingKeyboardAvoiding', detail: 'rule.missingKeyboardAvoidingHint' },
  'console-in-web': { rule: 'render-bottleneck', message: 'rule.consoleInWeb', detail: 'rule.consoleInWebHint' },
  'cleartext-http-web': { rule: 'runtime-safety', message: 'rule.cleartextHttpWeb', detail: 'rule.cleartextHttpWebHint' },
  'function-size': { rule: 'clean-code', message: 'rule.functionSize', detail: 'rule.functionSizeHint' },
  'file-size': { rule: 'clean-code', message: 'rule.fileSize', detail: 'rule.fileSizeHint' },
  'cognitive-complexity': { rule: 'clean-code', message: 'rule.complexity', detail: 'rule.complexityHint' },
  'deep-nesting': { rule: 'clean-code', message: 'rule.deepNesting', detail: 'rule.deepNestingHint' },
  'too-many-params': { rule: 'clean-code', message: 'rule.tooManyParams', detail: 'rule.tooManyParamsHint' },
  'explicit-any': { rule: 'clean-code', message: 'rule.explicitAny', detail: 'rule.explicitAnyHint' },
  'ts-suppression': { rule: 'clean-code', message: 'rule.tsSuppression', detail: 'rule.tsSuppressionHint' },
  'duplicate-function': { rule: 'clean-code', message: 'rule.duplicateFunction', detail: 'rule.duplicateFunctionHint' },
  'unused-export': { rule: 'unused-export', message: 'rule.unusedExport', detail: 'rule.unusedExportHint' },
  'derived-state': { rule: 'render-bottleneck', message: 'rule.derivedState', detail: 'rule.derivedStateHint' },
  'conditional-hook': { rule: 'react-hooks', message: 'rule.conditionalHook', detail: 'rule.conditionalHookHint' },
  'endless-effect': { rule: 'react-hooks', message: 'rule.endlessEffect', detail: 'rule.endlessEffectHint' },
  'missing-key': { rule: 'bug-risk', message: 'rule.missingKey', detail: 'rule.missingKeyHint' },
  'index-key': { rule: 'bug-risk', message: 'rule.indexKey', detail: 'rule.indexKeyHint' },
  'leaked-render': { rule: 'bug-risk', message: 'rule.leakedRender', detail: 'rule.leakedRenderHint' },
  'floating-promise': { rule: 'bug-risk', message: 'rule.floatingPromise', detail: 'rule.floatingPromiseHint' },
  'async-iterator': { rule: 'bug-risk', message: 'rule.asyncIterator', detail: 'rule.asyncIteratorHint' },
  'async-promise-executor': { rule: 'bug-risk', message: 'rule.asyncExecutor', detail: 'rule.asyncExecutorHint' },
  'mutated-state': { rule: 'bug-risk', message: 'rule.mutatedState', detail: 'rule.mutatedStateHint' },
  'assignment-condition': { rule: 'bug-risk', message: 'rule.assignmentCondition', detail: 'rule.assignmentConditionHint' },
  'unsafe-html': { rule: 'security', message: 'rule.unsafeHtml', detail: 'rule.unsafeHtmlHint' },
  'dynamic-code': { rule: 'security', message: 'rule.dynamicCode', detail: 'rule.dynamicCodeHint' },
  'web-token-storage': { rule: 'security', message: 'rule.webTokenStorage', detail: 'rule.webTokenStorageHint' },
  'public-secret-env': { rule: 'security', message: 'rule.publicSecretEnv', detail: 'rule.publicSecretEnvHint' },
  'open-post-message': { rule: 'security', message: 'rule.openPostMessage', detail: 'rule.openPostMessageHint' },
  'weak-random': { rule: 'security', message: 'rule.weakRandom', detail: 'rule.weakRandomHint' },
  'sql-injection': { rule: 'security', message: 'rule.sqlInjection', detail: 'rule.sqlInjectionHint' },
  'command-injection': { rule: 'security', message: 'rule.commandInjection', detail: 'rule.commandInjectionHint' },
  'open-cors': { rule: 'security', message: 'rule.openCors', detail: 'rule.openCorsHint' },
  'guessable-secret': { rule: 'security', message: 'rule.guessableSecret', detail: 'rule.guessableSecretHint' },
  'unverified-jwt': { rule: 'security', message: 'rule.unverifiedJwt', detail: 'rule.unverifiedJwtHint' },
  'open-redirect': { rule: 'security', message: 'rule.openRedirect', detail: 'rule.openRedirectHint' },
  'request-forgery': { rule: 'security', message: 'rule.requestForgery', detail: 'rule.requestForgeryHint' },
  'path-traversal': { rule: 'security', message: 'rule.pathTraversal', detail: 'rule.pathTraversalHint' },
  'test-no-assert': { rule: 'test-quality', message: 'rule.testNoAssert', detail: 'rule.testNoAssertHint' },
  'test-tautology': { rule: 'test-quality', message: 'rule.testTautology', detail: 'rule.testTautologyHint' },
  'test-weak': { rule: 'test-quality', message: 'rule.testWeak', detail: 'rule.testWeakHint' },
  'test-skipped': { rule: 'test-quality', message: 'rule.testSkipped', detail: 'rule.testSkippedHint' },
  'test-only': { rule: 'test-quality', message: 'rule.testOnly', detail: 'rule.testOnlyHint' },
  'test-mocked-subject': { rule: 'test-quality', message: 'rule.testMockedSubject', detail: 'rule.testMockedSubjectHint' },
  'test-swallowed': { rule: 'test-quality', message: 'rule.testSwallowed', detail: 'rule.testSwallowedHint' },
  'test-conditional': { rule: 'test-quality', message: 'rule.testConditional', detail: 'rule.testConditionalHint' },
  'test-asserts-mock': { rule: 'test-quality', message: 'rule.testAssertsMock', detail: 'rule.testAssertsMockHint' },
};

export function checkCodeFacts(nodes: FileNode[], rule: string): Violation[] {
  return nodes.flatMap((node) => (node.codeFacts ?? []).flatMap((fact) => {
    const spec = MESSAGES[fact.kind];
    if (spec?.rule !== rule) return [];
    return [toViolation({
      rule,
      severity: 'warning',
      file: node.path,
      line: fact.line,
      message: { code: spec.message, params: fact.params },
      detail: { code: spec.detail, params: {} },
      isSuppressed: factSuppressed(fact, rule),
    })];
  }));
}
