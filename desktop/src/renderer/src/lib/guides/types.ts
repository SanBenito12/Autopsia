/** Guía práctica por regla, con ejemplos Antes/Después para dejar la app lista para producción. */
export interface Guide {
  why: string;
  fixes: string[];
  ignoreReason: string;
  badCode?: string;
  goodCode?: string;
  /** Consejo que solo aplica al hallazgo concreto */
  hint?: string;
}
