/** Copia en memoria: si el navegador niega localStorage, la preferencia dura lo que la ventana. */
const memory = new Map<string, string>();

export function readPreference(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return memory.get(key) ?? null;
  }
}

export function savePreference(key: string, value: string): void {
  memory.set(key, value);
  try {
    localStorage.setItem(key, value);
  } catch (error) {
    console.warn(`Preference "${key}" was not saved`, error);
  }
}
