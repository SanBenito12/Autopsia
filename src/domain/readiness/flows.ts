import { getFeatureInfo } from '../features';
import { AutopsiaConfig } from '../types';

const DEFAULT_FEATURE_PATTERNS = ['src/features/*', 'features/*', 'src/modules/*', 'modules/*'];

const LAYER_SEGMENTS = new Set([
  'presentation', 'ui', 'domain', 'core', 'data', 'infrastructure', 'infra', 'application', 'shared', 'common', 'di',
]);

const BUCKET_SEGMENTS = new Set([
  'screens', 'views', 'pages', 'components', 'hooks', 'context', 'contexts', 'usecases', 'use-cases', 'repositories',
  'services', 'sources', 'source', 'datasources', 'local', 'remote', 'network', 'api', 'clients', 'storage',
  'entities', 'models', 'navigation', 'theme', 'utils', 'constants',
]);

const NON_FEATURE_TOP_DIRS = new Set([
  'utils', 'types', 'config', 'constants', 'assets', 'theme', 'styles', 'i18n', 'mocks',
]);

const SHARED_UI_SUBDIRS = new Set([
  'components', 'ui', 'theme', 'hooks', 'utils', 'constants', 'assets', 'icons', 'modals', 'overlays', 'drawer',
  'navigation', 'types', 'forms',
]);

const APP_COMPOSITION_SUBDIRS = new Set([
  'navigation', 'bootstrap', 'providers', 'di', 'config', 'store', 'theme',
]);

const NON_FEATURE_FOLDERS = new Set([
  ...LAYER_SEGMENTS,
  ...BUCKET_SEGMENTS,
  ...NON_FEATURE_TOP_DIRS,
  ...SHARED_UI_SUBDIRS,
  ...APP_COMPOSITION_SUBDIRS,
  'apiqr',
  'appversion',
]);

const IGNORED_ROUTE_GROUPS = new Set(['(tabs)', '(app)', '(root)', '(main)', '(drawer)']);

const KNOWN_FLOW_KEYWORDS: [RegExp, string][] = [
  [/^(auth|login|signin|sign-in|signup|sign-up|register|session|token|password|otp|biometric)/i, 'auth'],
  [/^(home|dashboard|feed|main)/i, 'home'],
  [/^(profile|account|user|settings|preferences)/i, 'profile'],
  [/^(cart|checkout|payment|billing|order|orders)/i, 'checkout'],
  [/^(product|products|catalog|explore|item)/i, 'catalog'],
  [/^(passport)/i, 'passport'],
  [/^(coupon|coupons)/i, 'coupons'],
  [/^(station|stations)/i, 'stations'],
  [/^(bike|bikes|rental|membership)/i, 'bikes'],
  [/^(onboarding|welcome|splash)/i, 'onboarding'],
];

function inferFlowFromFileName(fileName: string, allowScreenFallback: boolean): string | null {
  if (!fileName || fileName === 'index' || fileName === 'App' || fileName === '_layout') return null;

  const stripped = fileName
    .replace(/^(use|get|create|update|delete|fetch)/i, '')
    .replace(
      /(Screen|View|Page|Modal|Component|Hook|UseCase|Repository|RepositoryImpl|Repo|Service|Source|Storage|Controller|Slice|Store|Context|Provider|DI|Headers|Types)$/i,
      ''
    );
  const candidate = stripped || fileName;

  for (const [regex, flow] of KNOWN_FLOW_KEYWORDS) {
    if (regex.test(candidate) || regex.test(fileName)) return flow;
  }

  if (allowScreenFallback && /(Screen|View|Page)$/i.test(fileName) && candidate.length >= 3) {
    const lower = candidate.toLowerCase();
    if (!NON_FEATURE_FOLDERS.has(lower)) return lower;
  }

  return null;
}

/** Componentes de interfaz genéricos dentro de una capa: su carpeta no dice nada del flujo. */
const GENERIC_UI = /\/(components\/(ui|shared|common|icons|modals|overlays|drawer|navigation|forms)|assets|theme|styles|types|utils|validators|formatters)\//i;
const ROLE_FOLDERS: Record<string, string> = { usersadmin: 'admin', usersgestor: 'gestor' };

/** Primera carpeta de ruta con significado: `app/(auth)/login.tsx` → auth. */
function routeSegment(folders: string[]): string | undefined {
  return folders
    .filter((segment) => !IGNORED_ROUTE_GROUPS.has(segment.toLowerCase()))
    .map((segment) => segment.replace(/^\((.+)\)$/, '$1').toLowerCase())
    .find((name) => name !== '' && !/^[_[]/.test(name) && !NON_FEATURE_FOLDERS.has(name));
}

/** Subcarpeta funcional tras las capas: `presentation/screens/auth/LoginScreen.tsx` → auth. */
function functionalFolder(folders: string[]): string | undefined {
  const names = folders.map((folder) => folder.toLowerCase());
  const index = names.findIndex((name) => !LAYER_SEGMENTS.has(name) && !BUCKET_SEGMENTS.has(name));
  // Sin capa delante (index 0) la carpeta no está dentro de ninguna estructura conocida.
  if (index <= 0 || NON_FEATURE_FOLDERS.has(names[index])) return undefined;
  return ROLE_FOLDERS[names[index]] ?? names[index];
}

function flowFromFolders(parts: string[]): string | null {
  const folders = parts.slice(0, -1);
  const [top, second = ''] = parts.map((part) => part.toLowerCase());
  const fileName = parts[parts.length - 1].replace(/\.(ios|android|native|web)?\.(tsx?|jsx?)$/i, '');

  const isTechnical = NON_FEATURE_TOP_DIRS.has(top) || (top === 'shared' && SHARED_UI_SUBDIRS.has(second));
  if (isTechnical) return null;
  const isComposition = top === 'app' && APP_COMPOSITION_SUBDIRS.has(second);
  if (isComposition || GENERIC_UI.test(`/${parts.join('/')}`)) return inferFlowFromFileName(fileName, false);

  const route = top === 'app' ? routeSegment(folders.slice(1)) : undefined;
  return route ?? functionalFolder(folders) ?? inferFlowFromFileName(fileName, true);
}

/**
 * Infiere a qué feature o flujo funcional pertenece un archivo:
 * 1. Carpetas de features explícitas (`src/features/auth/*`, `src/modules/cart/*`).
 * 2. Rutas de Expo Router (`app/(auth)/login.tsx`, `src/app/checkout/index.tsx`), ignorando `src/app/navigation|bootstrap|providers`.
 * 3. Subcarpetas funcionales dentro de capas (`src/presentation/screens/auth/LoginScreen.tsx`, `src/data/sources/auth/authService.ts`).
 * 4. Ignora librerías de componentes UI compartidos (`src/shared/components/*`, `components/ui/*`, `assets/*`, `utils/*`).
 */
export function inferFeatureOrFlow(filePath: string, config: AutopsiaConfig): string | null {
  const normalized = filePath.replace(/\\/g, '/');
  const patterns = config.features?.patterns?.length ? config.features.patterns : DEFAULT_FEATURE_PATTERNS;
  const explicit = getFeatureInfo(normalized, patterns);
  if (explicit) return explicit.featureName.toLowerCase();

  const segments = normalized.split('/').filter(Boolean);
  const parts = segments[0] === 'src' ? segments.slice(1) : segments;
  return parts.length > 1 ? flowFromFolders(parts) : null;
}
