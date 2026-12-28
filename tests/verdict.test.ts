import { describe, expect, it } from 'vitest';
import { AnalysisCoverage, Violation } from '../src/domain/types';
import { groupFindings, isWorthShowing, judge, Proof, reasonOf, todosOf } from '../src/domain/verdict';
import { reasonText } from '../src/presentation/verdict-text';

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
    ['un posible fallo sin mirar', { violations: [found('rule.floatingPromise', { confidence: 'probable' })] }, everything, 'review'],
    ['un posible fallo sin mirar y tests sin correr', { violations: [found('rule.floatingPromise', { confidence: 'probable' })] }, [...everything, { id: 'tests', status: 'missing' }], 'review'],
    ['un posible fallo aceptado', { violations: [], tolerated: [found('rule.floatingPromise', { confidence: 'probable' })] }, everything, 'ready'],
    ['un secreto aceptado en el baseline', { violations: [], tolerated: [found('rule.guessableSecret', { rule: 'security', confidence: 'confirmed' })] }, everything, 'not-ready'],
    ['deuda de arquitectura aceptada', { violations: [], tolerated: [found('rule.direction', { rule: 'dependency-direction', confidence: 'confirmed', severity: 'error' })] }, everything, 'ready'],
  ] as const)('%s', (_, result, proofs, state) => {
    expect(judge({ ...result, violations: [...result.violations], tolerated: 'tolerated' in result ? [...result.tolerated] : undefined, analysis: analysis() }, [...proofs]).state).toBe(state);
  });

  it('con código sin leer no se sabe todo lo que hay que mirar', () => {
    const violations = [found('rule.floatingPromise', { confidence: 'probable' })];
    expect(judge({ violations, analysis: analysis('unresolved-import') }, everything).state).toBe('unchecked');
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
      ['rule.floatingPromise', 'review', 1], ['rule.unusedExport', 'later', 2],
    ]);
  });
});

describe('cómo se explica', () => {
  const review = found('rule.weakRandom', { rule: 'security', confidence: 'probable' });
  const secret = found('rule.guessableSecret', { rule: 'security', confidence: 'confirmed' });
  const reason = (violations: Violation[], proofs?: Proof[], blindSpots = 0) =>
    reasonOf(judge({ violations, analysis: analysis() }, proofs), { blindSpots, isComplete: proofs !== undefined });

  it('la razón más importante va primero', () => {
    const failing: Proof[] = [...everything, { id: 'tests', status: 'failed' }];
    expect(reason([secret, review], failing)).toBe('blocks');
    expect(reason([review], failing)).toBe('failed');
    expect(reason([], everything)).toBe('ready');
    expect(reason([], [...everything, { id: 'scan', status: 'missing' }], 2)).toBe('blind');
    expect(reason([review], everything)).toBe('review');
    expect(reason([review])).toBe('review');
    expect(reason([], [...everything, { id: 'tests', status: 'missing' }])).toBe('missing');
    expect(reason([])).toBe('quick');
  });

  it('con problemas en el código, también nombra las comprobaciones que fallan', () => {
    const text = (proofs: Proof[]) => reasonText({ verdict: judge({ violations: [secret], analysis: analysis() }, proofs), blindSpots: [], isComplete: true });
    const own: Proof[] = [{ id: 'scan', status: 'failed' }, { id: 'finish', status: 'failed' }];
    expect(text(own)).toBe('One problem blocks this release.');
    expect(text([...own, { id: 'lint', status: 'failed' }, { id: 'tests', status: 'failed' }])).toBe('One problem blocks this release. This also fails: lint and tests.');
  });

  it('las tareas siguen el mismo orden y no repiten lo que ya sale como hallazgo', () => {
    const checks: Proof[] = [{ id: 'scan', status: 'failed' }, { id: 'finish', status: 'failed' }, { id: 'tests', status: 'missing' }, { id: 'lint', status: 'failed' }];
    const todos = todosOf(groupFindings([found('rule.unusedExport'), review, secret]), checks);
    expect(todos.map((todo) => todo.kind === 'findings' ? todo.group.code : todo.check.id)).toEqual(['rule.guessableSecret', 'lint', 'rule.weakRandom', 'tests']);
  });

  it('no enseña lo que no aplica', () => {
    const checks: Proof[] = [{ id: 'plan', status: 'not-applicable' }, { id: 'finish', status: 'passed' }, { id: 'build', status: 'passed' }];
    expect(checks.filter(isWorthShowing).map(({ id }) => id)).toEqual(['build']);
  });
});
