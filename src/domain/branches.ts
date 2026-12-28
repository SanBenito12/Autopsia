export interface Branch {
  name: string;
  /** Fecha del último commit */
  date: string;
  title: string;
  /** Está en este equipo; si no, solo en GitHub */
  isLocal: boolean;
  isPublished: boolean;
}

/** Dónde está la carpeta según Git y a qué ramas se puede ir. */
export interface BranchState {
  /** undefined si se abrió un commit suelto */
  current?: string;
  commit: string;
  /** Archivos de Git con cambios que todavía no están en un commit */
  uncommitted: number;
  /** Commits que faltan por subir y por bajar, según la última vez que se preguntó a GitHub */
  ahead: number;
  behind: number;
  /** Hay un GitHub, o parecido, al que preguntar */
  hasRemote: boolean;
  /** Última vez que se preguntó */
  fetchedAt?: string;
  branches: Branch[];
}

export type BranchObstacle = 'uncommitted' | 'diverged';

/** Por qué no es seguro moverse a otra rama. Lo que aún no tiene commit es lo único que Git no puede recuperar. */
export const obstacleToSwitch = ({ uncommitted }: BranchState): BranchObstacle | undefined => uncommitted > 0 ? 'uncommitted' : undefined;

/** Por qué no se pueden traer los cambios de GitHub sin unir nada a mano. */
export const obstacleToCatchUp = (state: BranchState): BranchObstacle | undefined =>
  state.ahead > 0 && state.behind > 0 ? 'diverged' : obstacleToSwitch(state);
