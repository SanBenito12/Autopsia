import * as path from 'path';
import { Node, Project, SourceFile } from 'ts-morph';
import { AutopsiaConfig } from '../../domain/types';
import { CodeChange } from '../../domain/test-strength';
import { inventorySources } from '../source-files';
import { OPERATORS } from './operators';

/** Configuración, datos de ejemplo y migraciones: romperlos no dice nada de los tests. */
const NOT_LOGIC = /\.config\.[cm]?[jt]s$|(^|\/)(migrations?|seeds?|fixtures?|tests?|e2e)\//i;
const LOGGING = /^(console|log|logger)\b|\.(log|logger)\.\w+$/;
/** Ramas que dependen de dónde corre el código, no de lo que hace. */
const ENVIRONMENT = /typeof (window|document)|NODE_ENV|__DEV__|import\.meta/;

function isIrrelevant(node: Node): boolean {
  if (Node.isImportDeclaration(node) || Node.isTypeNode(node) || Node.isInterfaceDeclaration(node) || Node.isTypeAliasDeclaration(node)) return true;
  if (Node.isDecorator(node)) return true;
  if (Node.isIfStatement(node) || Node.isConditionalExpression(node)) {
    return ENVIRONMENT.test((Node.isIfStatement(node) ? node.getExpression() : node.getCondition()).getText());
  }
  return Node.isCallExpression(node) && LOGGING.test(node.getExpression().getText());
}

/** La cabecera de un bucle solo produciría bucles infinitos. */
function isLoopHeader(node: Node): boolean {
  const parent = node.getParent();
  if (Node.isForStatement(parent) || Node.isWhileStatement(parent) || Node.isDoStatement(parent)) return parent.getStatement() !== node;
  return false;
}

const isLogStatement = (node: Node): boolean => {
  if (!Node.isExpressionStatement(node)) return false;
  const expression = node.getExpression();
  return Node.isCallExpression(expression) && isIrrelevant(expression);
};

function changesIn(sf: SourceFile, file: string): CodeChange[] {
  const changes: CodeChange[] = [];
  sf.forEachDescendant((node, traversal) => {
    if (isIrrelevant(node) || isLoopHeader(node) || isLogStatement(node)) {
      traversal.skip();
      return;
    }
    for (const draft of OPERATORS.flatMap((operator) => operator(node))) {
      changes.push({ file, line: sf.getLineAndColumnAtPos(draft.start).line, ...draft });
    }
  });
  return changes;
}

const portable = (file: string): string => file.split(path.sep).join('/');

/** Cambios posibles en el código del proyecto, o solo en los archivos indicados. */
export function planChanges(root: string, config: AutopsiaConfig, only?: string[]): CodeChange[] {
  const wanted = only && new Set(only.map((file) => portable(path.relative(root, path.resolve(root, file)))));
  const { typescript, javascript } = inventorySources(root, config);
  const files = [...typescript, ...javascript].filter((file) => !NOT_LOGIC.test(file) && (!wanted || wanted.has(file)));
  const project = new Project({ skipAddingFilesFromTsConfig: true, compilerOptions: { allowJs: true } });
  return files.flatMap((file) => changesIn(project.addSourceFileAtPath(path.join(root, file)), file));
}
