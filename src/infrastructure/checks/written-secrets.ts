import { Node } from 'ts-morph';

/** Un secreto de verdad: quien lo tenga puede entrar. */
const PRIVATE_NAME = /secret|passw(or)?d|private_?key|signing_?key|encryption_?key|service_?role/i;
/** Puede ser una clave pública de las que se publican con la app. */
const KEY_NAME = /api_?key|access_?key|(auth|access|bearer|refresh)_?token/i;
/** `secretName`, `passwordLabel`, `tokenUrl`: hablan del secreto, pero no lo traen. */
const ABOUT_SECRET = /public|publishable|(name|label|text|title|hint|message|error|url|path|route|field|param|header|cookie|prefix|pattern|regex|id|type|storage_?key)$/i;
const PLACEHOLDER = /example|ejemplo|change|cambia|your|tu_|test|dummy|sample|fake|mock|placeholder|x{4}|0{4}|1234|abcd|secret|passw|token/i;
const MIN_LENGTH = 20;
const MIN_HEX_LENGTH = 32;
/** Bits por carácter: una palabra repite letras y una clave al azar, casi no. */
const MIN_ENTROPY = 3.5;

/** `postgresql://usuario:clave@servidor/base` con un servidor que no es el propio equipo. */
const CONNECTION = /^(?:postgres(?:ql)?|mysql|mariadb|mongodb(?:\+srv)?|rediss?|amqps?|sqlserver):\/\/[^:\s/@]*:([^@\s]+)@([^/:\s?]+)/i;
const OWN_MACHINE = /^(localhost|127\.0\.0\.1|0\.0\.0\.0|\[?::1|host\.docker\.internal|[a-z]+)$/i;
const DEFAULT_PASSWORD = /^(<.*|\$.*|\{.*|\[.*|\*+|x+|pass|pwd|password|contraseña|postgres|root|admin|user|secret|example|changeme)$/i;

function entropyOf(text: string): number {
  const counts = [...text].reduce((all, letter) => all.set(letter, (all.get(letter) ?? 0) + 1), new Map<string, number>());
  return [...counts.values()].reduce((total, count) => total - (count / text.length) * Math.log2(count / text.length), 0);
}

function looksRandom(value: string): boolean {
  if (!/^[A-Za-z0-9+/=_-]+$/.test(value) || PLACEHOLDER.test(value)) return false;
  if (/^[0-9a-f]+$/i.test(value)) return value.length >= MIN_HEX_LENGTH && entropyOf(value) > 3;
  return value.length >= MIN_LENGTH && /[a-z]/.test(value) && /[A-Z]/.test(value) && /\d/.test(value) && entropyOf(value) >= MIN_ENTROPY;
}

/** Nombre de lo que guarda el texto: `const apiSecret = '…'`, `{ apiSecret: '…' }`, `config.apiSecret = '…'`. */
function nameFor(literal: Node): string {
  const holder = literal.getParent();
  if (Node.isAsExpression(holder) || Node.isParenthesizedExpression(holder)) return nameFor(holder);
  if (Node.isVariableDeclaration(holder) || Node.isPropertyAssignment(holder) || Node.isPropertyDeclaration(holder)) return holder.getName().replace(/^['"]|['"]$/g, '');
  const isAssigned = Node.isBinaryExpression(holder) && holder.getOperatorToken().getText() === '=';
  const target = isAssigned ? holder.getLeft() : undefined;
  return Node.isPropertyAccessExpression(target) ? target.getName() : target?.getText() ?? '';
}

/** `new MMKV({ encryptionKey: 'clave' })`: cualquiera que abra la app la lee, y con ella lo que cifra. */
const isStoreKey = (literal: Node, name: string): boolean =>
  name === 'encryptionKey' && /^(new MMKV|createMMKV)\b/.test(literal.getParent()?.getParent()?.getParent()?.getText() ?? '');

export interface WrittenSecret {
  /** Cómo nombrarlo sin enseñar su valor */
  label: string;
  confidence: 'confirmed' | 'probable';
}

/** Secretos sin un formato conocido: se reconocen por su nombre y porque el valor parece hecho al azar. */
export function writtenSecret(literal: Node, value: string): WrittenSecret | undefined {
  const [, password, host] = CONNECTION.exec(value) ?? [];
  if (password !== undefined) {
    const isReal = !OWN_MACHINE.test(host) && !DEFAULT_PASSWORD.test(password);
    return isReal ? { label: `${value.slice(0, value.indexOf(':'))}://…`, confidence: 'confirmed' } : undefined;
  }
  const name = nameFor(literal);
  if (isStoreKey(literal, name)) return { label: name, confidence: 'probable' };
  if (ABOUT_SECRET.test(name) || !(PRIVATE_NAME.test(name) || KEY_NAME.test(name)) || !looksRandom(value)) return undefined;
  return { label: name, confidence: PRIVATE_NAME.test(name) ? 'confirmed' : 'probable' };
}
