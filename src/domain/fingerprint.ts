/** El resumen de un proyecto es `código.aceptados`: esta es la parte del código. */
export const codeOf = (fingerprint: string): string => fingerprint.split('.')[0];

/** Aceptar un aviso no cambia el código: lo que ya se comprobó sigue valiendo. Vacío es que no vale para ninguno. */
export const isSameCode = (a: string, b: string): boolean => a !== '' && codeOf(a) === codeOf(b);
