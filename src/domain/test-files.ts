/** `a.test.ts`, `app.e2e-spec.ts` y todo lo que Jest busca dentro de `__tests__/`. */
const TEST_FILE = /([._-](test|spec)|(^|[\\/])__tests__[\\/].+)\.[cm]?[jt]sx?$/i;

export const isTestFile = (file: string): boolean => TEST_FILE.test(file);
