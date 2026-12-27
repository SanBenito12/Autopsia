import { describe, expect, it } from 'vitest';
import { AnalysisCoverage, Violation } from '../src/domain/types';
import { groupFindings, judge, Proof } from '../src/domain/verdict';

const found = (code: string, data: Partial<Violation> = {}): Violation => ({
  rule: 'bug-risk', severity: 'warning', file: 'a.ts', message: '', confidence: 'suggestion',
  diagnostic: { message: { code: code as never, params: {} } }, ...data,
});
const analysis = (kind?: AnalysisCoverage['issues'][number]['kind']) =>
  ({ issues: kind ? [{ kind, message: '' }] : [] }) as unknown as AnalysisCoverage;
const everything: Proof[] = (['scan', 'types', 'lint', 'tests', 'finish', 'build'] as const).map((id) => ({ id, status: 'passed' }));

describe('veredicto', () => {
  it('solo dice «listo» cuando todo se comprobó', () => {
    expect(judge({ violations: [], analysis: analysis() }, everything).state).toBe('ready');
    expect(judge({ violations: [found('rule.unusedExport')], analysis: analysis() }, everything).state).toBe('ready');
  });

  it('la revisión rápida nunca dice «listo»', () => {
    const verdict = judge({ violations: [], analysis: analysis() });
    expect(verdict.state).toBe('unchecked');
    expect(verdict.missing).toEqual(['types', 'lint', 'tests', 'build']);
  });

  it.each([
    ['un hallazgo confirmado', { violations: [found('rule.rawText', { confidence: 'confirmed' })] }, everything, 'not-ready'],
    ['una comprobación que falla', { violations: [] }, [...everything, { id: 'flows', status: 'failed' }], 'not-ready'],
    ['una comprobación que falta', { violations: [] }, [...everything, { id: 'tests', status: 'missing' }], 'unchecked'],
    ['un aviso de seguridad sin mirar', { violations: [found('rule.weakRandom', { rule: 'security', confidence: 'probable' })] }, everything, 'unchecked'],
    ['un secreto aceptado en el baseline', { violations: [], tolerated: [found('rule.guessableSecret', { rule: 'security', confidence: 'confirmed' })] }, everything, 'not-ready'],
    ['deuda de arquitectura aceptada', { violations: [], tolerated: [found('rule.direction', { rule: 'dependency-direction', confidence: 'confirmed', severity: 'error' })] }, everything, 'ready'],
  ] as const)('%s', (_, result, proofs, state) => {
    expect(judge({ ...result, violations: [...result.violations], tolerated: 'tolerated' in result ? [...result.tolerated] : undefined, analysis: analysis() }, [...proofs]).state).toBe(state);
  });

  it('un archivo sin capa se revisó; un import sin resolver, no', () => {
    expect(judge({ violations: [], analysis: analysis('unclassified-file') }).missing).not.toContain('scan');
    expect(judge({ violations: [], analysis: analysis('unresolved-import') }).missing).toContain('scan');
  });

  it('agrupa lo repetido y pone primero lo que bloquea', () => {
    const groups = groupFindings([
      found('rule.unusedExport', { rule: 'unused-export' }), found('rule.unusedExport', { rule: 'unused-export', file: 'b.ts' }),
      found('rule.direction', { rule: 'dependency-direction', confidence: 'confirmed' }),
      found('rule.floatingPromise', { confidence: 'probable' }),
      found('rule.guessableSecret', { rule: 'security', confidence: 'confirmed' }),
      found('rule.commandInjection', { rule: 'security', confidence: 'probable' }),
    ]);
    expect(groups.map(({ code, weight, violations }) => [code, weight, violations.length])).toEqual([
      ['rule.guessableSecret', 'blocks', 1], ['rule.direction', 'blocks', 1], ['rule.commandInjection', 'review', 1],
      ['rule.floatingPromise', 'later', 1], ['rule.unusedExport', 'later', 2],
    ]);
  });
});
