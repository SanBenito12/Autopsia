import { canonical, DiagnosticMessage } from '../shared/i18n';
import { AnalysisIssue, AnalysisIssueKind, Confidence, Severity, Violation } from './types';

export interface Finding {
  rule: string;
  file: string;
  line?: number;
  message: DiagnosticMessage;
  /** Un texto suelto (la cadena de un ciclo) no se traduce. */
  detail: DiagnosticMessage | string;
  severity?: Severity;
  /** Por defecto, confirmado: lo que se deduce de los imports no depende de cómo se use. */
  confidence?: Confidence;
  isSuppressed?: boolean;
}

export function toViolation({ rule, file, line, message, detail, severity = 'error', confidence = 'confirmed', isSuppressed = false }: Finding): Violation {
  const isPlain = typeof detail === 'string';
  return {
    diagnostic: { message, ...(isPlain ? {} : { detail }) },
    rule,
    severity,
    confidence,
    file,
    line,
    message: canonical(message),
    detail: isPlain ? detail : canonical(detail),
    ...(isSuppressed ? { suppressed: true } : {}),
  };
}

interface Issue {
  kind: AnalysisIssueKind;
  message: DiagnosticMessage;
  detail?: DiagnosticMessage;
  file?: string;
  line?: number;
}

export function toIssue({ kind, message, detail, file, line }: Issue): AnalysisIssue {
  return {
    diagnostic: { message, ...(detail ? { detail } : {}) },
    kind,
    ...(file === undefined ? {} : { file }),
    ...(line === undefined ? {} : { line }),
    message: canonical(message),
    ...(detail ? { detail: canonical(detail) } : {}),
  };
}
