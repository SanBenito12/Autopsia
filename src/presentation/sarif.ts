import * as path from 'path';
import { ScanResult, Violation } from '../domain/types';
import { present } from '../shared/i18n';

const RULES_PAGE = 'https://sanbenito12.github.io/Autopsia/guide/rules.html';
const SCHEMA = 'https://json.schemastore.org/sarif-2.1.0.json';

/** GitHub busca los archivos desde la raíz del repositorio, no desde la carpeta escaneada. */
function uriOf(root: string, file: string, base: string): string {
  const fromBase = path.relative(base, path.join(root, file));
  const relative = fromBase.startsWith('..') || path.isAbsolute(fromBase) ? file : fromBase;
  return relative.split(/[\\/]/).map(encodeURIComponent).join('/');
}

const ruleEntry = (id: string) => ({ id, helpUri: `${RULES_PAGE}#${id}` });

/** Informe SARIF 2.1.0 con los hallazgos nuevos: el formato que lee la pestaña Security de GitHub. */
export function sarifReport({ root, violations }: ScanResult, version: string, base = process.cwd()) {
  const rules = [...new Set(violations.map(({ rule }) => rule))].sort();
  const toResult = (violation: Violation) => {
    const { message, detail } = present(violation);
    return {
      ruleId: violation.rule,
      ruleIndex: rules.indexOf(violation.rule),
      level: violation.severity,
      message: { text: detail ? `${message}. ${detail}` : message },
      locations: [{
        physicalLocation: {
          artifactLocation: { uri: uriOf(root, violation.file, base) },
          region: { startLine: violation.line ?? 1 },
        },
      }],
    };
  };
  return {
    $schema: SCHEMA,
    version: '2.1.0',
    runs: [{
      tool: { driver: { name: 'Autopsia', version, informationUri: 'https://sanbenito12.github.io/Autopsia/', rules: rules.map(ruleEntry) } },
      results: violations.map(toResult),
    }],
  };
}
