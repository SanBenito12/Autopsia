/**
 * Cómo se ejecuta Autopsia sin instalarla. Mientras `autopsia` no esté en npm va directo a GitHub:
 * recomendar un nombre sin registrar dejaría que otra persona lo publicara con su propio código.
 */
export const RUN = 'npx github:SanBenito12/Autopsia';

/** Lo que cualquier terminal lee tal cual, sin comillas. */
const PLAIN = /^[\w@%+=:,./\\-][\w@%+=:,./\\~-]*$/;

/** Para copiar y pegar una orden: `app/(tabs)/index.tsx` o una carpeta con espacios necesitan comillas. */
export function quoted(argument: string): string {
  if (PLAIN.test(argument)) return argument;
  // Entre comillas dobles, `$id.tsx` se tomaría por una variable
  return argument.includes('$') ? `'${argument}'` : `"${argument}"`;
}
