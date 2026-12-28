import type { Locale } from '.';
import type { MessageKey } from './es';

type RuleCode = Extract<MessageKey, `rule.${string}`>;

/** Nombre corto de cada problema, para cuando aparece en varios sitios: [español, inglés]. */
const TITLES: Partial<Record<RuleCode, [es: string, en: string]>> = {
  // Capas
  'rule.direction': ['Imports que se saltan tus capas', 'Imports that skip your layers'],
  'rule.data': ['Código que pide datos saltándose tus capas', 'Code that fetches data by skipping your layers'],
  'rule.external': ['Paquetes prohibidos en su capa', 'Packages not allowed in their layer'],
  'rule.domainRuntime': ['Lógica atada a un entorno concreto', 'Logic tied to a specific environment'],
  'rule.domainType': ['Lógica que depende de tipos de otra capa', 'Logic that depends on types from another layer'],
  'rule.cycle': ['Archivos que dependen unos de otros en círculo', 'Files that depend on each other in a circle'],
  'rule.featureBoundaries.disallowed': ['Módulos que usan otro sin permiso', 'Features using another one without permission'],
  'rule.featureBoundaries.isolated': ['Módulos que deberían estar aislados', 'Features that should be isolated'],
  'rule.featureBoundaries.private': ['Módulos que usan archivos privados de otro', 'Features using private files of another one'],

  // Seguridad
  'rule.hardcodedSecret': ['Claves escritas en el código', 'Keys written in the code'],
  'rule.guessableSecret': ['Contraseñas o secretos escritos en el código', 'Passwords or secrets written in the code'],
  'rule.publicSecretEnv': ['Secretos que llegan al navegador o al teléfono', 'Secrets that reach the browser or phone'],
  'rule.insecureTokenStorage': ['Datos de sesión guardados sin cifrar', 'Session data stored without encryption'],
  'rule.webTokenStorage': ['Datos de sesión al alcance de cualquier script', 'Session data any script can read'],
  'rule.cleartextHttp': ['Conexiones sin cifrar (http://)', 'Unencrypted connections (http://)'],
  'rule.cleartextHttpWeb': ['Conexiones sin cifrar (http://)', 'Unencrypted connections (http://)'],
  'rule.openRoute': ['Rutas que cambian datos sin pedir sesión', 'Routes that change data without asking for a session'],
  'rule.openApi': ['Una API que no pide sesión en ninguna ruta', 'An API that never asks for a session'],
  'rule.openAction': ['Acciones que cambian datos sin comprobar quién llama', 'Actions that change data without checking the caller'],
  'rule.openCors': ['Peticiones aceptadas desde cualquier sitio', 'Requests accepted from any site'],
  'rule.openPostMessage': ['Mensajes enviados a cualquier sitio', 'Messages sent to any site'],
  'rule.openRedirect': ['Redirecciones que elige quien llama', 'Redirects chosen by the caller'],
  'rule.requestForgery': ['Direcciones que elige quien llama', 'Addresses chosen by the caller'],
  'rule.pathTraversal': ['Archivos que elige quien llama', 'Files chosen by the caller'],
  'rule.sqlInjection': ['Consultas armadas con texto de fuera', 'Queries built from outside text'],
  'rule.commandInjection': ['Comandos del sistema armados con texto', 'System commands built from text'],
  'rule.dynamicCode': ['Texto que se ejecuta como código', 'Text executed as code'],
  'rule.unsafeHtml': ['HTML sin limpiar', 'Unsanitized HTML'],
  'rule.unverifiedJwt': ['Sesiones que se leen sin comprobar su firma', 'Sessions read without checking their signature'],
  'rule.weakRandom': ['Códigos secretos que se pueden adivinar', 'Secret codes that can be guessed'],
  'rule.leakedPassword': ['Respuestas que incluyen contraseñas', 'Responses that include passwords'],

  // Rutas y datos
  'rule.unknownEndpoint': ['Llamadas a rutas que no existen en el backend', 'Calls to routes the backend does not have'],
  'rule.wrongMethod': ['Llamadas con un método que la ruta no acepta', 'Calls with a method the route does not accept'],
  'rule.shadowedRoute': ['Rutas que nunca se ejecutan', 'Routes that never run'],
  'rule.lateMiddleware': ['Rutas que se registran antes que su protección', 'Routes registered before their protection'],
  'rule.unregisteredController': ['Controladores que ningún módulo registra', 'Controllers no module registers'],
  'rule.contractInput': ['Rutas que no validan lo que reciben', 'Routes that do not validate their input'],
  'rule.contractMiddleware': ['Rutas que no pasan por el control que exiges', 'Routes that skip the check you require'],
  'rule.unvalidatedBody': ['Rutas que usan lo que reciben sin comprobarlo', 'Routes that use their input unchecked'],
  'rule.uncheckedField': ['Campos que nadie valida', 'Fields nobody validates'],
  'rule.uncheckedNested': ['Datos anidados que nadie valida', 'Nested data nobody validates'],
  'rule.uncheckedResponse': ['Respuestas que se leen aunque hayan fallado', 'Responses read even when they failed'],
  'rule.promiseResponse': ['Respuestas que se envían sin esperar el resultado', 'Responses sent before the result is ready'],

  // Pantallas
  'rule.rawText': ['Texto que React Native no puede mostrar', 'Text React Native cannot show'],
  'rule.unknownScreen': ['Botones que llevan a pantallas que no existen', 'Buttons that lead to missing screens'],
  'rule.emptyHandler': ['Botones que no hacen nada', 'Buttons that do nothing'],
  'rule.placeholderHandler': ['Botones a medio hacer', 'Unfinished buttons'],
  'rule.comingSoon': ['Botones que avisan «próximamente»', 'Buttons that say "coming soon"'],
  'rule.inertControl': ['Cosas que parecen botones y no lo son', 'Things that look like buttons but are not'],
  'rule.leakedRender': ['Listas vacías que pintan un 0', 'Empty lists that show a 0'],
  'rule.missingKey': ['Listas sin key', 'Lists without a key'],
  'rule.indexKey': ['Listas que usan la posición como key', 'Lists using the position as key'],
  'rule.asyncClientComponent': ['Componentes que React no puede mostrar', 'Components React cannot show'],
  'rule.deadIsland': ['Componentes de Astro que no responden', 'Astro components that do not respond'],
  'rule.eagerIslands': ['Páginas que cargan todas sus islas de golpe', 'Pages that load every island at once'],
  'rule.missingKeyboardAvoiding': ['Formularios que el teclado puede tapar', 'Forms the keyboard can cover'],
  'rule.serverCodeInClient': ['Código de servidor en el navegador', 'Server code in the browser'],
  'rule.serverEnvInClient': ['Variables que el navegador no puede leer', 'Variables the browser cannot read'],

  // React
  'rule.conditionalHook': ['Hooks que no siempre se ejecutan', 'Hooks that do not always run'],
  'rule.loopingEffect': ['Efectos que se activan a sí mismos', 'Effects that trigger themselves'],
  'rule.lostQuery': ['Cambios que nunca llegan a la base de datos', 'Changes that never reach the database'],
  'rule.openInterval': ['Intervalos que nadie detiene', 'Intervals nobody stops'],
  'rule.missingHandler': ['Componentes sin la función que necesitan', 'Components missing the function they need'],
  'rule.undeclaredInScript': ['Scripts a los que les falta un paquete', 'Scripts missing a package'],
  'rule.endlessEffect': ['Efectos que se repiten sin fin', 'Effects that repeat forever'],
  'rule.asyncUseEffect': ['Efectos que no se pueden cancelar', 'Effects that cannot be cancelled'],
  'rule.asyncEffectRace': ['Respuestas que pueden llegar tarde y pisar a otra', 'Late responses that can overwrite newer ones'],
  'rule.derivedState': ['Estados que sobran', 'State you do not need'],
  'rule.mutatedState': ['Estados cambiados sin avisar a React', 'State changed without telling React'],
  'rule.stateMutation': ['Listas ordenadas o cambiadas en su sitio', 'Lists sorted or changed in place'],

  // Errores que pasan inadvertidos
  'rule.floatingPromise': ['Operaciones que nadie espera ni vigila', 'Operations nobody waits for or watches'],
  'rule.asyncIterator': ['Bucles que no esperan a terminar', 'Loops that do not wait to finish'],
  'rule.asyncExecutor': ['Promesas que esconden su error', 'Promises that hide their error'],
  'rule.assignmentCondition': ['Comparaciones que en realidad asignan', 'Comparisons that actually assign'],
  'rule.unsafeJsonParse': ['Lecturas de JSON que pueden cerrar la app', 'JSON reads that can crash the app'],
  'rule.silentCatch': ['Errores que se ignoran en silencio', 'Errors silently ignored'],
  'rule.stuckLoading': ['Pantallas que pueden quedarse cargando', 'Screens that can stay loading forever'],

  // Memoria y fluidez
  'rule.timerLeak': ['Temporizadores que no se cancelan', 'Timers that are never cancelled'],
  'rule.listenerLeak': ['Suscripciones que no se cierran', 'Subscriptions that are never closed'],
  'rule.animationLeak': ['Animaciones que no se detienen', 'Animations that never stop'],
  'rule.scrollMap': ['Listas que cargan todo a la vez', 'Lists that load everything at once'],
  'rule.nestedList': ['Listas largas dentro de un ScrollView', 'Long lists inside a ScrollView'],
  'rule.listKey': ['FlatList sin keyExtractor', 'FlatList without keyExtractor'],
  'rule.listRender': ['FlatList que repinta de más', 'FlatList that repaints too often'],
  'rule.inlineContext': ['Contextos que repintan toda la app', 'Contexts that repaint the whole app'],
  'rule.highFreqContext': ['Contextos con reloj que repintan toda la app', 'Contexts with a timer that repaint the whole app'],
  'rule.heavyRender': ['Cálculos que se repiten al pintar', 'Calculations repeated on every render'],
  'rule.animatedJsDriver': ['Animaciones que pueden ir a tirones', 'Animations that can stutter'],

  // Antes de publicar
  'rule.undeclaredPackage': ['Paquetes que faltan en package.json', 'Packages missing from package.json'],
  'rule.missingPermission': ['Permisos que faltan en Android', 'Permissions missing on Android'],
  'rule.missingUsageText': ['Permisos sin explicar en iOS', 'Permissions not explained on iOS'],
  'rule.missingPrivacy': ['Falta el archivo de privacidad de iOS', 'The iOS privacy file is missing'],
  'rule.missingEnv': ['Variables que la app no puede leer', 'Variables the app cannot read'],
  'rule.missingExpoEnv': ['Variables que la app no puede leer', 'Variables the app cannot read'],
  'rule.devUrl': ['Direcciones de tu computadora en la app', 'Addresses of your computer in the app'],
  'rule.debugSigning': ['Versión de Android firmada con la clave de desarrollo', 'Android release signed with the development key'],
  'rule.debuggableRelease': ['Versión de Android que se puede depurar', 'Android release that can be debugged'],
  'rule.consoleInProd': ['Mensajes de consola olvidados', 'Forgotten console messages'],
  'rule.consoleInWeb': ['Mensajes de consola olvidados', 'Forgotten console messages'],

  // Tests
  'rule.testNoAssert': ['Tests que no comprueban nada', 'Tests that check nothing'],
  'rule.testTautology': ['Comprobaciones que siempre pasan', 'Checks that always pass'],
  'rule.testWeak': ['Tests que comprueban muy poco', 'Tests that check very little'],
  'rule.testSkipped': ['Tests desactivados', 'Disabled tests'],
  'rule.testOnly': ['Tests que apagan a los demás', 'Tests that turn the others off'],
  'rule.testMockedSubject': ['Tests que sustituyen lo que prueban', 'Tests that replace what they test'],
  'rule.testSwallowed': ['Tests que esconden su fallo', 'Tests that hide their failure'],
  'rule.testConditional': ['Tests que pueden no comprobar nada', 'Tests that may check nothing'],
  'rule.testAssertsMock': ['Tests que se comprueban a sí mismos', 'Tests that check themselves'],

  // Orden
  'rule.unusedExport': ['Exports que nadie usa', 'Exports nobody uses'],
  'rule.explicitAny': ['Valores sin tipo (any)', 'Untyped values (any)'],
  'rule.tsSuppression': ['Errores de TypeScript silenciados', 'Silenced TypeScript errors'],
  'rule.functionSize': ['Funciones muy largas', 'Very long functions'],
  'rule.fileSize': ['Archivos muy largos', 'Very long files'],
  'rule.componentSize': ['Componentes muy largos', 'Very long components'],
  'rule.hookSize': ['Hooks muy largos', 'Very long hooks'],
  'rule.complexity': ['Funciones difíciles de seguir', 'Functions that are hard to follow'],
  'rule.deepNesting': ['Funciones con demasiados niveles', 'Functions with too many levels'],
  'rule.tooManyParams': ['Funciones con demasiados parámetros', 'Functions with too many parameters'],
  'rule.duplicateFunction': ['Funciones copiadas', 'Copied functions'],
};

/** Un reporte de otra versión puede traer un código que aquí no existe. */
export function titleIn(code: string, fallback: string, language: Locale): string {
  const title = TITLES[code as RuleCode];
  if (!title) return fallback;
  return language === 'es' ? title[0] : title[1];
}
