import type { DiagnosticMessage } from '../../shared/i18n';

/** Algo que la app debe tener: «Iniciar sesión», con las piezas que lo demuestran. */
export interface PlanGoal {
  name: string;
  /** Nombre en React Navigation (`Login`) o dirección en Expo Router y Next (`/login`) */
  screens?: string[];
  /** `POST /api/auth/login` */
  routes?: string[];
  files?: string[];
  /** Rutas de sus tests. Si se omite, valen los que importen sus archivos; false si no los necesita. */
  tests?: string[] | false;
}

export interface Plan {
  goals: PlanGoal[];
}

/** `done` solo con evidencia; `broken` existe, pero tiene algo que lo impide usar. */
export type CheckStatus = 'done' | 'broken' | 'missing';
export type CheckKind = 'screen' | 'route' | 'file' | 'test' | 'task';

export interface ProgressCheck {
  kind: CheckKind;
  target: string;
  status: CheckStatus;
  /** Por qué no cuenta todavía */
  reason?: DiagnosticMessage;
}

export interface GoalProgress {
  name: string;
  done: number;
  total: number;
  percent: number;
  checks: ProgressCheck[];
}

export interface ProgressReport {
  schemaVersion: 1;
  root: string;
  done: number;
  total: number;
  percent: number;
  goals: GoalProgress[];
}
