/** Para distinguir un error de red no hace falta la red. */
const ERRORS_ONLY: Record<string, ReadonlySet<string>> = {
  axios: new Set(['AxiosError', 'isAxiosError', 'isCancel', 'CanceledError', 'HttpStatusCode']),
  '@supabase/supabase-js': new Set(['AuthError', 'AuthApiError', 'isAuthError', 'isAuthApiError', 'PostgrestError']),
  mongoose: new Set(['Types', 'isValidObjectId', 'isObjectIdOrHexString']),
};

/**
 * De un paquete de datos se pueden traer solo enumeraciones, tipos o errores:
 * `TaskStatus` de Prisma describe una columna, pero no consulta nada.
 * Sin `names` (import por defecto, `* as` o `require`) llega entero.
 */
export function onlyDescribesData(specifier: string, names?: string[]): boolean {
  if (!names || names.length === 0) return false;
  if (specifier === '@prisma/client') return !names.includes('PrismaClient');
  return names.every((name) => ERRORS_ONLY[specifier]?.has(name));
}
