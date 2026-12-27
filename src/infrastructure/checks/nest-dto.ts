import { ClassDeclaration, Decorator, Node, PropertyDeclaration, SourceFile } from 'ts-morph';
import { FileNode } from '../../domain/types';
import { classBehind, classId, Fact, factAt } from './ast';

/** Documentan o transforman el dato, pero no lo comprueban. */
const NOT_VALIDATION = /^@nestjs\/(swagger|graphql)$|^class-transformer$/;
function originOf(decorator: Decorator): string | undefined {
  const name = decorator.getName();
  return decorator.getSourceFile().getImportDeclarations()
    .find((declaration) => declaration.getNamedImports().some((named) => (named.getAliasNode()?.getText() ?? named.getName()) === name))
    ?.getModuleSpecifierValue();
}

/** Un decorador propio puede reunir varias reglas: se le da por bueno. */
const isValidation = (decorator: Decorator): boolean => !NOT_VALIDATION.test(originOf(decorator) ?? '');
const isChecked = (property: PropertyDeclaration): boolean => property.getDecorators().some(isValidation);
const hasRules = (dto: ClassDeclaration): boolean => dto.getProperties().some(isChecked);

/** El tipo de la propiedad es otro DTO, suelto o en una lista. */
function nestedDto(property: PropertyDeclaration): ClassDeclaration | undefined {
  const type = property.getType().getNonNullableType();
  const nested = classBehind(type.getArrayElementType() ?? type);
  return nested && hasRules(nested) ? nested : undefined;
}

const NESTED_RULES = /^(ValidateNested|ValidateIf|Allow|IsInstance|Validate|Type)$/;
const isNestedChecked = (property: PropertyDeclaration): boolean => {
  const own = property.getDecorators().filter((decorator) => originOf(decorator) !== 'class-validator' && isValidation(decorator));
  return own.length > 0 || property.getDecorators().some((decorator) => NESTED_RULES.test(decorator.getName()) && decorator.getName() !== 'Type');
};

/** DTOs a los que lleva una clase: de los que hereda, los que copia (`PartialType(CreateDto)`) y los que contiene. */
function relatedTo(dto: ClassDeclaration): ClassDeclaration[] {
  const heritage = dto.getExtends()?.getExpression();
  const copied = Node.isCallExpression(heritage) ? heritage.getArguments().flatMap((argument) => classBehind(argument.getType().getConstructSignatures()[0]?.getReturnType() ?? argument.getType()) ?? []) : [];
  return [...copied, dto.getBaseClass() ?? [], ...dto.getProperties().flatMap((property) => nestedDto(property) ?? [])].flat();
}

function withRelated(dtos: ClassDeclaration[]): Set<ClassDeclaration> {
  const found = new Set(dtos);
  for (const dto of found) for (const related of relatedTo(dto)) found.add(related);
  return found;
}

function factsOf(dto: ClassDeclaration): Fact[] {
  if (!hasRules(dto)) return [];
  return dto.getProperties().filter((property) => !property.isStatic()).flatMap((property) => {
    const label = `${dto.getName() ?? ''}.${property.getName()}`;
    if (!isChecked(property)) return [factAt('unchecked-field', property, label)];
    return nestedDto(property) && !isNestedChecked(property) ? [factAt('unchecked-nested', property, label)] : [];
  });
}

interface Source { path: string; source: SourceFile; node: FileNode }

/** Campos de los DTOs que recibe la API y que el ValidationPipe descarta o deja pasar sin mirar. */
export function nestDtoFacts(sources: Source[], root: string): Map<string, Fact[]> {
  const received = new Set(sources.flatMap(({ node }) => node.nest?.inputs ?? []));
  const facts = new Map<string, Fact[]>();
  if (received.size === 0) return facts;
  const pathOf = new Map(sources.map(({ path: file, source }) => [source.getFilePath() as string, file]));
  const dtos = sources.flatMap(({ source }) => source.getClasses().filter((dto) => received.has(classId(dto, root))));
  for (const dto of withRelated(dtos)) {
    const file = pathOf.get(dto.getSourceFile().getFilePath());
    if (file) facts.set(file, [...(facts.get(file) ?? []), ...factsOf(dto)]);
  }
  return facts;
}
