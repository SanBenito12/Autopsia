import { CallExpression, ClassDeclaration, Node, Symbol as TsSymbol, SyntaxKind, ts } from 'ts-morph';
import { forEachOwn, FunctionNode, isFunctionNode, nodesOf } from './ast';
import { contextMembers, propValues } from './passed-values';

/** Envoltorios que devuelven la misma función que reciben. */
const KEEPS_FUNCTION = /^(React\.)?use(Callback|EffectEvent|Event|MemoizedFn|StableCallback)$/;
const MAX_JUMPS = 8;

/** `(x as T)!` es el mismo valor que `x`. */
export function unwrap(node: Node | undefined): Node | undefined {
  const isWrapper = Node.isParenthesizedExpression(node) || Node.isAsExpression(node) || Node.isNonNullExpression(node) || Node.isSatisfiesExpression(node);
  return isWrapper ? unwrap(node.getExpression()) : node;
}

const original = (symbol: TsSymbol | undefined): TsSymbol | undefined => symbol?.getAliasedSymbol() ?? symbol;

type Implementations = Map<Node, ClassDeclaration[]>;
/** Va atado al programa: si un archivo cambia, TypeScript crea otro y el índice se rehace. */
const implementationCache = new WeakMap<ts.Program, Implementations>();

/** Clases del proyecto que implementan cada interfaz. */
function implementationsIn(node: Node): Implementations {
  const program = node.getProject().getProgram().compilerObject;
  const cached = implementationCache.get(program);
  if (cached) return cached;
  const found: Implementations = new Map();
  const classes = node.getProject().getSourceFiles().flatMap((file) => nodesOf(file, SyntaxKind.ClassDeclaration));
  for (const declaration of classes) {
    for (const clause of declaration.getImplements()) {
      for (const contract of original(clause.getExpression().getSymbol())?.getDeclarations() ?? []) {
        found.set(contract, [...(found.get(contract) ?? []), declaration]);
      }
    }
  }
  implementationCache.set(program, found);
  return found;
}

/** Métodos reales detrás de `repository.save()` cuando `repository` es una interfaz. */
function implementedMethods(signature: Node, name: string): Node[] {
  const contract = signature.getParent();
  if (!contract) return [];
  return (implementationsIn(signature).get(contract) ?? []).flatMap((declaration) => declaration.getInstanceMember(name) ?? []);
}

/** `return { save }` dentro de `useForm`: lo que recibe quien escribe `const { save } = useForm()`. */
function returnedProperty(call: CallExpression, name: string, jumps: number): FunctionNode[] | undefined {
  const makers = functionsBehind(call.getExpression(), jumps + 1);
  const values = makers?.flatMap((maker) => {
    const body = maker.getBody();
    const returned: (Node | undefined)[] = Node.isBlock(body) ? [] : [body];
    forEachOwn(maker, (node) => { if (Node.isReturnStatement(node)) returned.push(node.getExpression()); });
    return returned.map(unwrap);
  });
  const properties = values?.map((value) => Node.isObjectLiteralExpression(value) ? value.getProperty(name) : undefined);
  if (!properties?.length || properties.some((property) => !property)) return undefined;
  return allOf(properties.map((property) => fromDeclaration(property, jumps + 1)));
}

/** Todas o ninguna: con una sola función desconocida ya no se puede afirmar nada. */
function allOf(groups: (FunctionNode[] | undefined)[]): FunctionNode[] | undefined {
  return groups.length > 0 && groups.every((group) => group !== undefined) ? groups.flatMap((group) => group ?? []) : undefined;
}

function fromBinding(binding: Node, jumps: number): FunctionNode[] | undefined {
  if (!Node.isBindingElement(binding)) return undefined;
  const holder = binding.getParent().getParent();
  if (Node.isParameterDeclaration(holder)) return allOf((propValues(binding) ?? [undefined]).map((value) => functionsBehind(value, jumps + 1)));
  const source = Node.isVariableDeclaration(holder) ? unwrap(holder.getInitializer()) : undefined;
  return Node.isCallExpression(source) ? memberOf(source, binding.getPropertyNameNode()?.getText() ?? binding.getName(), jumps) : undefined;
}

/** Un miembro de lo que devuelve una llamada: se mira en su `return` y, si no se ve ahí, en el tipo que declara. */
function memberOf(call: CallExpression, name: string, jumps: number): FunctionNode[] | undefined {
  return returnedProperty(call, name, jumps) ?? fromDeclaration(call.getType().getNonNullableType().getProperty(name)?.getValueDeclaration(), jumps + 1);
}

function fromDeclaration(declaration: Node | undefined, jumps: number): FunctionNode[] | undefined {
  if (!declaration || jumps > MAX_JUMPS) return undefined;
  if (isFunctionNode(declaration)) return declaration.getBody() ? [declaration] : undefined;
  if (Node.isVariableDeclaration(declaration) || Node.isPropertyAssignment(declaration) || Node.isPropertyDeclaration(declaration)) {
    return functionsBehind(declaration.getInitializer(), jumps + 1);
  }
  if (Node.isShorthandPropertyAssignment(declaration)) return fromSymbol(declaration.getValueSymbol(), jumps + 1);
  if (Node.isMethodSignature(declaration) || Node.isPropertySignature(declaration)) {
    const members = [...implementedMethods(declaration, declaration.getName()), ...contextMembers(declaration, declaration.getName())];
    return allOf(members.map((member) => fromDeclaration(member, jumps + 1)));
  }
  return fromBinding(declaration, jumps);
}

function fromSymbol(symbol: TsSymbol | undefined, jumps: number): FunctionNode[] | undefined {
  const target = original(symbol);
  return fromDeclaration(target?.getValueDeclaration() ?? target?.getDeclarations()[0], jumps);
}

/** `form.submit` con `const form = useForm()`: el tipo apunta a la firma y el valor, a lo que devuelve el hook. */
function fromReceiver(access: Node, jumps: number): FunctionNode[] | undefined {
  if (!Node.isPropertyAccessExpression(access) || !Node.isIdentifier(access.getExpression())) return undefined;
  const declaration = original(access.getExpression().getSymbol())?.getValueDeclaration();
  const source = Node.isVariableDeclaration(declaration) ? unwrap(declaration.getInitializer()) : undefined;
  return Node.isCallExpression(source) ? memberOf(source, access.getName(), jumps) : undefined;
}

/**
 * Funciones del proyecto que se ejecutan al llamar a `node`. Sigue constantes,
 * useCallback, lo que devuelven los hooks y las clases que cumplen una interfaz.
 * undefined: llega de fuera o no se sabe con certeza.
 */
export function functionsBehind(node: Node | undefined, jumps = 0): FunctionNode[] | undefined {
  const value = unwrap(node);
  if (!value || jumps > MAX_JUMPS) return undefined;
  if (isFunctionNode(value)) return [value];
  if (Node.isCallExpression(value)) {
    return KEEPS_FUNCTION.test(value.getExpression().getText()) ? functionsBehind(value.getArguments()[0], jumps + 1) : undefined;
  }
  if (Node.isIdentifier(value)) return fromSymbol(value.getSymbol(), jumps);
  if (!Node.isPropertyAccessExpression(value)) return undefined;
  return fromSymbol(value.getNameNode().getSymbol(), jumps) ?? fromReceiver(value, jumps);
}
