import * as fs from 'fs';
import * as path from 'path';
import { parseIgnoreDirectives, rulesAtLine } from '../domain/ignores';
import { FileNode } from '../domain/types';
import { Fact } from './checks/ast';
import { createManifestFinder } from './packages';

interface Needs {
  /** Basta con uno de ellos en AndroidManifest.xml. Solo los que la librería no añade por su cuenta. */
  android?: string[];
  /** Basta con una de estas claves en Info.plist: sin ella iOS cierra la app. */
  ios?: string[];
}

const LOCATION: Needs = { android: ['ACCESS_FINE_LOCATION', 'ACCESS_COARSE_LOCATION'], ios: ['NSLocationWhenInUseUsageDescription'] };
const CALENDAR = ['NSCalendarsFullAccessUsageDescription', 'NSCalendarsUsageDescription'];

/** Permisos que cada librería pide poner a mano, según su documentación y su propio manifiesto. */
const NEEDS: Record<string, Needs> = {
  'react-native-vision-camera': { android: ['CAMERA'], ios: ['NSCameraUsageDescription'] },
  'react-native-camera-kit': { ios: ['NSCameraUsageDescription'] },
  '@react-native-community/geolocation': LOCATION,
  'react-native-geolocation-service': LOCATION,
  'react-native-contacts': { android: ['READ_CONTACTS'], ios: ['NSContactsUsageDescription'] },
  '@react-native-voice/voice': { ios: ['NSMicrophoneUsageDescription'] },
  'react-native-ble-plx': { ios: ['NSBluetoothAlwaysUsageDescription'] },
  'react-native-biometrics': { ios: ['NSFaceIDUsageDescription'] },
  'react-native-nfc-manager': { ios: ['NFCReaderUsageDescription'] },
  'react-native-calendar-events': { ios: CALENDAR },
  '@react-native-camera-roll/camera-roll': { ios: ['NSPhotoLibraryUsageDescription', 'NSPhotoLibraryAddUsageDescription'] },
};

const ANDROID_MANIFEST = 'android/app/src/main/AndroidManifest.xml';
const GRADLE = ['android/app/build.gradle', 'android/app/build.gradle.kts'];

const textOf = (file: string): string | undefined => fs.statSync(file, { throwIfNoEntry: false })?.isFile() ? fs.readFileSync(file, 'utf-8') : undefined;

const APPLE_DEPTH = 4;

function appleFiles(dir: string, depth = 0): string[] {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const target = path.join(dir, entry.name);
    if (entry.isDirectory()) return depth < APPLE_DEPTH && !/^(Pods|build)$|\.xcassets$/.test(entry.name) ? appleFiles(target, depth + 1) : [];
    return /Info\.plist$|^project\.pbxproj$|\.xcprivacy$/.test(entry.name) ? [target] : [];
  });
}

/** Info.plist de la app; Xcode también puede guardar esas claves en el proyecto. */
function iosSettings(dir: string): string | undefined {
  const ios = path.join(dir, 'ios');
  if (!fs.existsSync(ios)) return undefined;
  const texts = appleFiles(ios).map((file) => fs.readFileSync(file, 'utf-8'));
  return texts.some((text) => text.includes('<plist')) ? texts.join('\n') : undefined;
}

interface NativeProject {
  android?: string;
  ios?: string;
}

const readNative = (dir: string): NativeProject => ({ android: textOf(path.join(dir, ANDROID_MANIFEST)), ios: iosSettings(dir) });

/** El manifiesto de la librería se une al de la app: si ya trae el permiso, no falta. */
function bringsPermission(dir: string, name: string, permissions: string[]): boolean {
  const own = textOf(path.join(dir, 'node_modules', name, 'android/src/main/AndroidManifest.xml')) ?? '';
  return permissions.some((permission) => own.includes(`permission.${permission}"`));
}

function missingFor(name: string, dir: string, { android, ios }: NativeProject): Omit<Fact, 'line'>[] {
  const needs = NEEDS[name] ?? {};
  const facts: Omit<Fact, 'line'>[] = [];
  const lacksAndroid = android !== undefined && needs.android && !needs.android.some((permission) => android.includes(`permission.${permission}"`));
  if (lacksAndroid && needs.android && !bringsPermission(dir, name, needs.android)) {
    facts.push({ kind: 'missing-permission', params: { p0: name, p1: `android.permission.${needs.android[0]}` } });
  }
  if (ios !== undefined && needs.ios && !needs.ios.some((key) => ios.includes(key))) {
    facts.push({ kind: 'missing-usage-text', params: { p0: name, p1: needs.ios[0] } });
  }
  return facts;
}

/** Librerías nativas cuyos permisos no están en el proyecto. Se avisa una vez, donde se importan por primera vez. */
export function missingPermissionFacts(nodes: FileNode[], root: string): Map<string, Fact[]> {
  const manifestsOf = createManifestFinder(root);
  const projects = new Map<string, NativeProject>();
  const seen = new Set<string>();
  return new Map(nodes.flatMap(({ path: file, dependencies = [] }): [string, Fact[]][] => {
    const facts = dependencies.filter(({ specifier, typeOnly }) => specifier in NEEDS && !typeOnly).flatMap(({ specifier, line }) => {
      const dir = manifestsOf(file)[0]?.dir;
      if (!dir || seen.has(`${dir}:${specifier}`)) return [];
      seen.add(`${dir}:${specifier}`);
      const project = projects.get(dir) ?? readNative(dir);
      projects.set(dir, project);
      return missingFor(specifier, dir, project).map((fact): Fact => ({ ...fact, line }));
    });
    return facts.length > 0 ? [[file, facts]] : [];
  }));
}

/** Bloque `{ … }` que empieza en la primera coincidencia, con su posición en el texto. */
function blockAfter(text: string, opening: RegExp, from = 0): { start: number; end: number } | undefined {
  const match = opening.exec(text.slice(from));
  if (!match) return undefined;
  const start = from + match.index + match[0].length;
  let depth = 1;
  for (let index = start; index < text.length; index++) {
    if (text[index] === '{') depth++;
    if (text[index] === '}') depth--;
    if (depth === 0) return { start, end: index };
  }
  return undefined;
}

/** Línea en la que la versión release se firma con la clave de desarrollo. */
function debugSigningLine(gradle: string): number | undefined {
  // Los comentarios se vacían sin mover el resto: las posiciones siguen valiendo.
  const code = gradle.replace(/(?<!:)\/\/.*$/gm, (comment) => ' '.repeat(comment.length));
  const types = blockAfter(code, /\bbuildTypes\s*\{/);
  const release = types && blockAfter(code.slice(0, types.end), /\b(release|getByName\(\s*["']release["']\s*\))\s*\{/, types.start);
  const body = release ? code.slice(release.start, release.end) : '';
  // Con otra clave en el bloque, la de desarrollo es solo la alternativa cuando falta la buena.
  if (/signingConfigs\W+(getByName\W+)?(?!debug\b|getByName\b)\w+/.test(body)) return undefined;
  const signing = /signingConfig\b.*?signingConfigs\W+(getByName\W+)?debug\b/.exec(body);
  return signing && release ? code.slice(0, release.start + signing.index).split('\n').length : undefined;
}

/** Un ajuste nativo que impide publicar, con el archivo y la línea donde está. */
interface Setting {
  file: string;
  line: number;
  kind: Fact['kind'];
}

function signingSettings(dir: string): Setting[] {
  return GRADLE.flatMap((file) => {
    const line = debugSigningLine(textOf(path.join(dir, file)) ?? '');
    return line === undefined ? [] : [{ file, line, kind: 'debug-signing' }];
  });
}

function manifestSettings(dir: string): Setting[] {
  const text = textOf(path.join(dir, ANDROID_MANIFEST)) ?? '';
  const index = text.search(/android:debuggable\s*=\s*"true"/);
  return index === -1 ? [] : [{ file: ANDROID_MANIFEST, line: text.slice(0, index).split('\n').length, kind: 'debuggable-release' }];
}

/** Apple lo pide desde mayo de 2024 a las apps que usan APIs como UserDefaults, y React Native las usa. */
function privacySettings(dir: string): Setting[] {
  const ios = path.join(dir, 'ios');
  if (!fs.existsSync(ios)) return [];
  const files = appleFiles(ios);
  const info = files.find((file) => file.endsWith('Info.plist') && !/tests?|extension/i.test(file));
  if (!info || files.some((file) => file.endsWith('.xcprivacy'))) return [];
  return [{ file: path.relative(dir, info), line: 1, kind: 'missing-privacy' }];
}

/** Ajustes de Android y iOS que sirven para desarrollar, pero no para publicar. */
export function nativeSettings(files: string[], root: string): FileNode[] {
  const manifestsOf = createManifestFinder(root);
  const projects = [...new Set(files.flatMap((file) => manifestsOf(file)[0]?.dir ?? []))];
  return projects.flatMap((dir) => [...signingSettings(dir), ...manifestSettings(dir), ...privacySettings(dir)].map(({ file, line, kind }): FileNode => {
    const suppressedRules = rulesAtLine(parseIgnoreDirectives(textOf(path.join(dir, file)) ?? ''), line);
    return {
      path: path.relative(root, path.join(dir, file)), layer: null, internalImports: [], externalImports: [], typeOnlyImports: [],
      codeFacts: [{ kind, line, params: {}, ...(suppressedRules.length > 0 && { suppressedRules }) }],
    };
  }));
}
