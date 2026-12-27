import { canonical, DiagnosticMessage } from '../shared/i18n';
import { AnalysisIssue, AnalysisIssueKind, Severity, Violation } from './types';

export interface Finding {
  rule: string;
  file: string;
  line?: number;
  message: DiagnosticMessage;
  /** Un texto suelto (la cadena de un ciclo) no se traduce. */
  detail: DiagnosticMessage | string;
  severity?: Severity;
  isSuppressed?: boolean;
}

export function toViolation({ rule, file, line, message, detail, severity = 'error', isSuppressed = false }: Finding): Violation {
  const isPlain = typeof detail === 'string';
  return {
    diagnostic: { message, ...(isPlain ? {} : { detail }) },
    rule,
    severity,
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
