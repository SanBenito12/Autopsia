import { createContext, useContext } from 'react';
import type { Lang } from '@shared/types';
import type { PushToast } from '../components/Toasts';
import type { T } from './i18n';

/** Lo que cualquier pantalla necesita: idioma, textos y avisos. */
export interface AppContext {
  lang: Lang;
  t: T;
  toast: PushToast;
  /** Enseña un fallo inesperado */
  report: (error: unknown) => void;
}

const Context = createContext<AppContext | null>(null);
export const AppProvider = Context.Provider;

export function useApp(): AppContext {
  const context = useContext(Context);
  if (!context) throw new Error('useApp needs an AppProvider');
  return context;
}
