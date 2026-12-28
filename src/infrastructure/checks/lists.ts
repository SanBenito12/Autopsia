import { CallExpression, JsxElement, Node, SourceFile, SyntaxKind } from 'ts-morph';
import { containsJsx, enclosingFunction, Fact, factAt, nodesOf, Opening, openingsOf, shorten, tagOf } from './ast';
import { isFixedList } from './fixed-list';

const SCROLL_TAGS = new Set(['ScrollView', 'Animated.ScrollView']);
const LIST_TAGS = new Set(['FlatList', 'SectionList', 'FlashList', 'Animated.FlatList']);

/** Elemento JSX más cercano que sea un contenedor de scroll o de lista. */
function closestScroller(node: Node): Node | undefined {
  return node.getFirstAncestor((ancestor) => {
    const tag = Node.isJsxElement(ancestor) ? tagOf(ancestor.getOpeningElement()) : '';
    return SCROLL_TAGS.has(tag) || LIST_TAGS.has(tag);
  });
}

/** Una barra de pestañas tiene pocos elementos por diseño. */
function isTabList(element: JsxElement): boolean {
  const role = element.getOpeningElement().getAttributes()
    .filter(Node.isJsxAttribute)
    .find((attribute) => attribute.getNameNode().getText() === 'accessibilityRole');
  return /["']tablist["']/.test(role?.getInitializer()?.getText() ?? '');
}

/** Lista que un `.map()` pinta como hija directa del ScrollView, sin contar props ni listas anidadas. */
function mappedList(call: CallExpression, scroll: JsxElement): Node | undefined {
  const callee = call.getExpression();
  const callback = call.getArguments()[0];
  if (!Node.isPropertyAccessExpression(callee) || callee.getName() !== 'map' || !callback) return undefined;
  if (enclosingFunction(call) !== enclosingFunction(scroll)) return undefined;
  const list = callee.getExpression();
  if (isFixedList(list) || closestScroller(call) !== scroll || !containsJsx(callback)) return undefined;
  const isInsideProp = call.getFirstAncestorByKind(SyntaxKind.JsxAttribute)?.getFirstAncestor((a) => a === scroll) !== undefined;
  return isInsideProp ? undefined : list;
}

/**
 * <ScrollView> que pinta un arreglo con .map(): monta todos los elementos a la
 * vez. Se ignoran las listas fijas (arreglos literales y constantes).
 */
function scrollViewMaps(sf: SourceFile): Fact[] {
  return nodesOf(sf, SyntaxKind.JsxElement).flatMap((element) => {
    if (!SCROLL_TAGS.has(tagOf(element.getOpeningElement())) || isTabList(element)) return [];
    for (const call of element.getDescendantsOfKind(SyntaxKind.CallExpression)) {
      const list = mappedList(call, element);
      if (list) return [factAt('scrollview-map', element, shorten(list.getText()))];
    }
    return [];
  });
}

/** FlatList y similares sin keyExtractor o con renderItem creado en cada render. */
function listProps(element: Opening): Fact[] {
  const tag = tagOf(element);
  if (!LIST_TAGS.has(tag)) return [];
  const attributes = element.getAttributes();
  const hasSpread = attributes.some((a) => Node.isJsxSpreadAttribute(a));
  const named = new Map(attributes.filter(Node.isJsxAttribute).map((a) => [a.getNameNode().getText(), a]));
  const facts: Fact[] = [];
  if (!hasSpread && !named.has('keyExtractor')) facts.push(factAt('flatlist-key', element, tag));

  const renderItem = named.get('renderItem');
  const value = renderItem?.getInitializer();
  const fn = Node.isJsxExpression(value) ? value.getExpression() : undefined;
  if (renderItem && (Node.isArrowFunction(fn) || Node.isFunctionExpression(fn))) facts.push(factAt('flatlist-render', renderItem, tag));
  return facts;
}

const isHorizontal = (element: Opening): boolean => /\bhorizontal(?!=\{false\})\b/.test(element.getAttributes().map((attribute) => attribute.getText()).join(' '));

/** Una lista que va en la misma dirección que el ScrollView que la contiene no recicla nada. */
function nestedList(element: Opening): Fact[] {
  const tag = tagOf(element);
  if (!LIST_TAGS.has(tag) || element.getAttributes().some((attribute) => /^scrollEnabled=\{false\}/.test(attribute.getText()))) return [];
  const scroller = closestScroller(Node.isJsxOpeningElement(element) ? element.getParentOrThrow() : element);
  const outer = Node.isJsxElement(scroller) ? scroller.getOpeningElement() : undefined;
  const isNested = outer && SCROLL_TAGS.has(tagOf(outer)) && isHorizontal(outer) === isHorizontal(element);
  return isNested ? [factAt('nested-list', element, tag)] : [];
}

export const listFacts = (sf: SourceFile): Fact[] => [...scrollViewMaps(sf), ...openingsOf(sf).flatMap((element) => [...listProps(element), ...nestedList(element)])];
