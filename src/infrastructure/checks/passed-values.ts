import { BindingElement, CallExpression, Node, SyntaxKind, ts } from 'ts-morph';
import { definitionsOf, FunctionNode, functionName, isFunctionNode, Opening, openingsOf } from './ast';

/** En las pruebas se pasan funciones de mentira: no dicen nada de la app. */
const TEST_FILE = /\.(test|spec|stories)\.[cm]?[jt]sx?$|[\\/]__(tests|mocks)__[\\/]/;
const MAX_JUMPS = 4;

interface Passed {
  /** Dónde se usa cada componente del proyecto */
  usages: Map<Node, Opening[]>;
  /** Objetos que se reparten con cada contexto, por el tipo que declara; undefined si no se puede seguir. */
  contexts: Map<Node, (Node | undefined)[]>;
}

/** Va atado al programa, como el de las interfaces: si algo cambia, se rehace. */
const cache = new WeakMap<ts.Program, Passed>();

const inner = (node: Node | undefined): Node | undefined => {
  const isWrapper = Node.isParenthesizedExpression(node) || Node.isAsExpression(node) || Node.isNonNullExpression(node) || Node.isSatisfiesExpression(node) || Node.isJsxExpression(node);
  return isWrapper ? inner(node.getExpression()) : node;
};

/** El objeto que hay detrás de `value`, de una constante o de un `useMemo(() => ({ … }))`. */
function objectBehind(node: Node | undefined, jumps = 0): Node | undefined {
  const value = inner(node);
  if (!value || jumps > MAX_JUMPS) return undefined;
  if (Node.isObjectLiteralExpression(value)) return value;
  if (Node.isIdentifier(value)) {
    const definition = definitionsOf(value)[0];
    return Node.isVariableDeclaration(definition) ? objectBehind(definition.getInitializer(), jumps + 1) : undefined;
  }
  if (!Node.isCallExpression(value) || !/^(React\.)?useMemo$/.test(value.getExpression().getText())) return undefined;
  const maker = value.getArguments()[0];
  if (!Node.isArrowFunction(maker)) return undefined;
  const body = maker.getBody();
  const [only, ...others] = Node.isBlock(body) ? body.getDescendantsOfKind(SyntaxKind.ReturnStatement) : [];
  return objectBehind(Node.isBlock(body) ? (others.length === 0 ? only?.getExpression() : undefined) : body, jumps + 1);
}

const attributeOf = (element: Opening, name: string): Node | undefined =>
  element.getAttributes().filter(Node.isJsxAttribute).find((attribute) => attribute.getNameNode().getText() === name)?.getInitializer();

/** `createContext<Session>(…)` detrás de `<SessionContext.Provider>` o `<SessionContext>`. */
function contextBehind(element: Opening): CallExpression | undefined {
  const tag = element.getTagNameNode();
  const holder = Node.isPropertyAccessExpression(tag) && tag.getName() === 'Provider' ? tag.getExpression() : tag;
  const definition = definitionsOf(holder)[0];
  const made = Node.isVariableDeclaration(definition) ? inner(definition.getInitializer()) : undefined;
  return Node.isCallExpression(made) && /^(React\.)?createContext$/.test(made.getExpression().getText()) ? made : undefined;
}

function collect(node: Node): Passed {
  const program = node.getProject().getProgram().compilerObject;
  const known = cache.get(program);
  if (known) return known;
  const passed: Passed = { usages: new Map(), contexts: new Map() };
  cache.set(program, passed);
  const files = node.getProject().getSourceFiles().filter((file) => !TEST_FILE.test(file.getFilePath()));
  for (const element of files.flatMap(openingsOf)) {
    const tag = element.getTagNameNode();
    if (/^[a-z]/.test(tag.getText())) continue;
    for (const definition of definitionsOf(tag)) passed.usages.set(definition, [...(passed.usages.get(definition) ?? []), element]);
    const context = contextBehind(element);
    const shared = context && (context.getTypeArguments()[0]?.getType() ?? context.getArguments()[0]?.getType());
    for (const contract of shared?.getNonNullableType().getSymbol()?.getDeclarations() ?? []) {
      passed.contexts.set(contract, [...(passed.contexts.get(contract) ?? []), objectBehind(attributeOf(element, 'value'))]);
    }
  }
  return passed;
}

/** Lo que cada `<Contexto.Provider value={…}>` pone en ese miembro. Vacío si el tipo no es el de un contexto. */
export function contextMembers(signature: Node, name: string): (Node | undefined)[] {
  const contract = signature.getParent();
  const values = contract ? collect(signature).contexts.get(contract) ?? [] : [];
  return values.map((value) => Node.isObjectLiteralExpression(value) ? value.getProperty(name) : undefined);
}

/** Dónde se declara el componente: la propia función o la constante que la guarda, también con `memo`. */
function declarationsOf(component: FunctionNode): Node[] {
  const holder = component.getFirstAncestor((ancestor) => Node.isVariableDeclaration(ancestor) || isFunctionNode(ancestor));
  return Node.isVariableDeclaration(holder) ? [component, holder] : [component];
}

/** Lo que recibe una prop (`({ onSave }) => …`) en cada sitio donde se usa el componente; undefined si no se puede saber. */
export function propValues(binding: BindingElement): Node[] | undefined {
  const parameter = binding.getParent().getParent();
  const component = Node.isParameterDeclaration(parameter) ? parameter.getParent() : undefined;
  if (!component || !isFunctionNode(component) || component.getParameters()[0] !== parameter || !/^[A-Z]/.test(functionName(component) ?? '')) return undefined;
  const { usages } = collect(binding);
  const elements = declarationsOf(component).flatMap((declaration) => usages.get(declaration) ?? []);
  if (elements.some((element) => element.getAttributes().some(Node.isJsxSpreadAttribute))) return undefined;
  const name = binding.getPropertyNameNode()?.getText() ?? binding.getName();
  const values = elements.flatMap((element) => inner(attributeOf(element, name)) ?? []);
  return values.length > 0 ? values : undefined;
}
