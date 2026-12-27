const es = document.documentElement.lang === "es";
const command = document.querySelector(".cmd code");
const statusText = document.querySelector("output");
const copy = document.querySelector(".cmd button");

function select(group, change) {
  const buttons = document.querySelectorAll(group + " button");
  buttons.forEach((button, index) =>
    button.addEventListener("click", () => {
      buttons.forEach((item) =>
        item.setAttribute("aria-pressed", item === button),
      );
      change(button, index);
    }),
  );
}

select(".options", (button) => {
  command.textContent =
    button.dataset.cmd === "agent"
      ? es
        ? "Analiza este proyecto con npx github:SanBenito12/Autopsia. Revisa la configuración, genera el informe HTML y explica los hallazgos sin cambiar el código."
        : "Analyze this project with npx github:SanBenito12/Autopsia. Review the configuration, generate the HTML report and explain the findings without changing the code."
      : ("npx github:SanBenito12/Autopsia " + button.dataset.cmd).trim();
  statusText.textContent = "";
});

let reset;
copy.addEventListener("click", async () => {
  clearTimeout(reset);
  try {
    await navigator.clipboard.writeText(command.textContent);
    statusText.textContent = es ? "Copiado" : "Copied";
  } catch {
    const range = document.createRange();
    range.selectNodeContents(command);
    window.getSelection().removeAllRanges();
    window.getSelection().addRange(range);
    statusText.textContent = es
      ? "Copia con Ctrl/Cmd + C"
      : "Press Ctrl/Cmd + C";
  }
  reset = setTimeout(() => (statusText.textContent = ""), 2400);
});

// Excerpts from fixtures/sample-app, matched to docs/demo-output.txt.
const repository =
  "import { EventRepository } from '../../data/repositories/EventRepository';";
const examples = [
  {
    code: "2  import axios from 'axios';\n3  " + repository,
    findings: [
      [
        "direct-data-access",
        es
          ? "La pantalla llama a Axios directamente. Mueve la petición a un repositorio."
          : "The screen calls Axios directly. Move the request to a repository.",
      ],
      [
        "dependency-direction",
        es
          ? "La pantalla importa la capa de datos. Usa un caso de uso del dominio."
          : "The screen imports the data layer. Call a domain use case instead.",
      ],
    ],
  },
  {
    code: "1  import axios from 'axios';\n3  " + repository,
    findings: [
      [
        "forbidden-external",
        es
          ? "Las reglas del dominio excluyen Axios. Delega la petición a la capa de datos."
          : "Domain rules exclude Axios. Delegate the request to the data layer.",
      ],
      [
        "dependency-direction",
        es
          ? "El dominio depende de una implementación concreta. Define la interfaz del repositorio en el dominio."
          : "The domain depends on a concrete implementation. Define the repository interface in the domain.",
      ],
    ],
  },
  {
    code: "1  import { b } from './helperB';\n2  export const a = () => b() + 1;",
    findings: [
      [
        "circular-deps",
        es
          ? "helperA importa helperB, que a su vez importa helperA. Extrae la lógica común a un tercer módulo."
          : "helperA imports helperB, which imports helperA. Move shared logic to a third module.",
      ],
    ],
  },
];

const t = (spanish, english) => (es ? spanish : english);
const get = (id) => document.getElementById(id);
function append(parent, tag, value, className = "") {
  const node = document.createElement(tag);
  node.textContent = value;
  node.className = className;
  parent.append(node);
  return node;
}

// File order also determines the keyboard order in the two-column graph.
const files = [
  ["HomeScreen.tsx", "presentation", examples[0]],
  [
    "ProfileScreen.tsx",
    "presentation",
    { code: "2  import { Event } from '../../domain/entities/Event';" },
  ],
  [
    "EventRepository.ts",
    "data",
    { code: "2  import { apiClient } from '../../infrastructure/api/client';" },
  ],
  [
    "Event.ts",
    "domain",
    {
      code: "1  export interface Event {\n2    id: string;\n3    name: string;\n4    date: string;\n5  }",
    },
  ],
  ["client.ts", "infrastructure", { code: "1  import axios from 'axios';" }],
  ["GetEventsUseCase.ts", "domain", examples[1]],
  ["helperA.ts", "presentation", examples[2]],
  [
    "helperB.ts",
    "presentation",
    {
      code: "1  import { a } from './helperA';\n2  export const b = () => a() - 1;",
    },
  ],
];
const edges = [
  [0, 2, "error"],
  [0, 3],
  [1, 3],
  [2, 3],
  [2, 4],
  [5, 3],
  [5, 2, "error"],
  [6, 7, "cycle"],
  [7, 6, "cycle"],
];
// Each group of tabs shows one panel; links to a hidden panel open it first.
function showPanel(id) {
  const panel = get(id);
  if (!panel?.matches(".view")) return;
  const group = panel.parentElement;
  for (const view of group.querySelectorAll(".view"))
    view.hidden = view !== panel;
  for (const tab of group.querySelectorAll(".tabs button"))
    tab.setAttribute("aria-pressed", tab.dataset.panel === id);
}
document.addEventListener("click", ({ target }) => {
  const opener = target.closest("[data-panel],a[href^='#']");
  if (opener) showPanel(opener.dataset.panel ?? opener.hash.slice(1));
});
if (location.hash) {
  showPanel(location.hash.slice(1));
  get(location.hash.slice(1))?.scrollIntoView();
}

let current = 0,
  fixed = false;
const graph = get("graph");
const nodes = files.map(([name, layer], i) => {
  const node = append(graph, "button", "");
  node.dataset.layer = layer;
  append(node, "small", layer);
  append(node, "span", name);
  node.addEventListener("click", (event) => {
    inspect(i);
    if (event.detail && matchMedia("(max-width: 900px)").matches) {
      get("details").querySelector("h3").scrollIntoView({ block: "nearest" });
    }
  });
  return node;
});
function connections() {
  return fixed ? edges.slice(0, -1) : edges;
}
function draw() {
  const lines = graph.querySelector("g");
  lines.replaceChildren();
  for (const [from, to, type] of connections()) {
    const a = nodes[from],
      b = nodes[to];
    const sameRow = a.offsetTop === b.offsetTop;
    const dx = Math.sign(b.offsetLeft - a.offsetLeft),
      dy = Math.sign(b.offsetTop - a.offsetTop);
    const x = (node) => node.offsetLeft + node.offsetWidth / 2;
    const y = (node) => node.offsetTop + node.offsetHeight / 2;
    let d;
    if (sameRow) {
      const offset = type === "cycle" && !fixed ? -dx * 10 : 0;
      d =
        "M" +
        (x(a) + (dx * a.offsetWidth) / 2) +
        " " +
        (y(a) + offset) +
        " H" +
        (x(b) - dx * (b.offsetWidth / 2 + 3));
    } else {
      const start = y(a) + (dy * a.offsetHeight) / 2,
        end = y(b) - dy * (b.offsetHeight / 2 + 3);
      const mid = (start + end) / 2;
      const l = x(a) + dx * a.offsetWidth * 0.32,
        r = x(b) - dx * b.offsetWidth * 0.32;
      d =
        "M" +
        l +
        " " +
        start +
        " C" +
        l +
        " " +
        mid +
        " " +
        r +
        " " +
        mid +
        " " +
        r +
        " " +
        end;
    }
    const path = document.createElementNS("http://www.w3.org/2000/svg", "path");
    const issue = type && !(fixed && type === "cycle");
    path.setAttribute("d", d);
    path.setAttribute("marker-end", issue ? "url(#error)" : "url(#normal)");
    path.classList.toggle("issue", !!issue);
    path.classList.toggle("cycle", type === "cycle" && !fixed);
    path.classList.toggle("active", current === from || current === to);
    lines.append(path);
  }
}
function inspect(i) {
  current = i;
  const [name, layer, example] = files[i];
  const details = get("details");
  details.replaceChildren();
  nodes.forEach((node, j) => {
    node.setAttribute("aria-pressed", i === j);
    node.classList.toggle(
      "flag",
      !!files[j][2].findings && !(fixed && j === 6),
    );
  });
  append(details, "small", layer);
  append(details, "h3", name);
  append(
    details,
    "code",
    fixed && i === 7 ? "1  export const b = () => 1;" : example.code,
  );
  const findings = fixed && i === 6 ? [] : example.findings || [];
  for (const [rule, description] of findings) {
    append(details, "strong", rule);
    append(details, "p", description);
  }
  if (!findings.length)
    append(
      details,
      "p",
      i === 7 && !fixed
        ? t(
            "Este archivo cierra el ciclo con helperA.ts. El informe cuenta el ciclo una sola vez.",
            "This file closes the loop with helperA.ts. The report counts this cycle once.",
          )
        : t("Sin hallazgos en este archivo.", "No findings in this file."),
      "clean",
    );
  for (const [direction, label] of [
    [0, t("Importa", "Imports")],
    [1, t("Lo usan", "Used by")],
  ]) {
    const links = connections().filter((edge) => edge[direction] === i);
    if (!links.length) continue;
    const row = append(details, "div", "", "related");
    append(row, "small", label);
    for (const edge of links) {
      const j = edge[1 - direction];
      append(row, "button", files[j][0]).onclick = () => {
        inspect(j);
        nodes[j].focus();
      };
    }
  }
  document.dispatchEvent(new Event("autopsia-selection"));
  draw();
}
function updateGraph() {
  get("counts").textContent = t(
    "8 archivos · " +
      connections().length +
      " imports · " +
      (fixed ? 4 : 5) +
      " hallazgos",
    "8 files · " +
      connections().length +
      " imports · " +
      (fixed ? 4 : 5) +
      " findings",
  );
  get("change").textContent = fixed
    ? t(
        "helperB ya no importa helperA. Una infracción resuelta y ninguna nueva.",
        "helperB no longer imports helperA. One issue resolved and no new ones.",
      )
    : t(
        "¿Qué pasa si helperB deja de importar helperA?",
        "What if helperB stops importing helperA?",
      );
  get("fix").textContent = fixed
    ? t("Restaurar ciclo", "Restore cycle")
    : t("Romper ciclo", "Break cycle");
  get("fix").setAttribute("aria-pressed", fixed);
  inspect(current);
}
get("fix").onclick = () => {
  fixed = !fixed;
  current = 7;
  updateGraph();
  compare(fixed ? 1 : 0);
};
new ResizeObserver(draw).observe(graph);
updateGraph();

const patterns = [
  {
    rule: "memory-leak",
    title: t("Un temporizador que sigue activo", "A timer that keeps running"),
    before: t(
      "Cada vez que se monta la pantalla, empieza otro intervalo. Si sales y vuelves, puedes terminar haciendo varias peticiones a la vez.",
      "Every mount starts another interval. Leave and return, and you may end up sending several requests at once.",
    ),
    after: t(
      "React ejecuta la función de limpieza al desmontar la pantalla. Así se detiene el intervalo.",
      "React calls the cleanup function on unmount, stopping the interval.",
    ),
    lines: [
      "useEffect(() => {",
      "  const id = setInterval(loadEvents, 5000);",
      [null, "  return () => clearInterval(id);"],
      "}, []);",
    ],
  },
  {
    rule: "flatlist-performance",
    title: t("Una clave estable para cada fila", "A stable key for each row"),
    before: t(
      "Si los eventos cambian de posición y no tienen una clave estable, React puede asociar una fila con el evento equivocado.",
      "If events move and lack stable keys, React can associate a row with the wrong event.",
    ),
    after: t(
      "Con un identificador único y estable, la lista reconoce el mismo evento aunque cambie de posición.",
      "With a stable, unique ID, the list recognizes the same event even if its position changes.",
    ),
    lines: [
      "<FlatList",
      "  data={events}",
      [null, "  keyExtractor={event => event.id}"],
      "  renderItem={renderEvent}",
      "/>",
    ],
  },
  {
    rule: "render-bottleneck",
    title: t(
      "Una animación que depende de JavaScript",
      "An animation that depends on JavaScript",
    ),
    before: t(
      "Si el hilo de JavaScript está ocupado, una transición de opacidad puede perder fluidez.",
      "If the JavaScript thread is busy, an opacity transition may stutter.",
    ),
    after: t(
      "La opacidad admite el controlador nativo. La animación puede continuar mientras JavaScript procesa otros eventos.",
      "Opacity supports the native driver. The animation can continue while JavaScript processes other events.",
    ),
    lines: [
      "Animated.timing(opacity, {",
      "  toValue: 1,",
      "  duration: 300,",
      ["  useNativeDriver: false,", "  useNativeDriver: true,"],
      "}).start();",
    ],
  },
];
let pattern = 0,
  repaired = false;
function showPattern() {
  const item = patterns[pattern];
  const reason = get("reason");
  reason.replaceChildren();
  append(reason, "h3", item.title);
  append(reason, "p", repaired ? item.after : item.before);
  get("rule").textContent = item.rule;
  get("repair").textContent = repaired
    ? t("Ver original", "Show original")
    : t("Ver corrección", "Show fix");
  get("repair").setAttribute("aria-pressed", repaired);
  const snippet = get("snippet");
  snippet.replaceChildren();
  for (const line of item.lines) {
    const change = Array.isArray(line);
    const value = change ? line[Number(repaired)] : line;
    if (value !== null)
      append(
        snippet,
        "span",
        value,
        change ? (repaired ? "added" : "removed") : "",
      );
  }
}
select(".choices", (_, i) => {
  pattern = i;
  repaired = false;
  showPattern();
});
get("repair").onclick = () => {
  repaired = !repaired;
  showPattern();
};
showPattern();

function compare(index) {
  const failed = index === 2;
  document
    .querySelectorAll(".scenarios button")
    .forEach((button, i) => button.setAttribute("aria-pressed", i === index));
  const verdict = get("verdict");
  verdict.textContent = failed
    ? t("× CI bloqueada", "× CI failed")
    : t("✓ CI aprobada", "✓ CI passed");
  verdict.className = failed ? "failed" : "clean";
  const comparison = get("comparison");
  comparison.replaceChildren();
  const count = index === 1 ? 4 : 5;
  const meter = append(comparison, "div", "", "meter");
  for (let n = 0; n < 5; n++)
    append(meter, "span", n < count ? "" : "✓", n < count ? "" : "resolved");
  if (failed) append(meter, "span", "+", "fresh");
  const captions = [
    t(
      "Los cinco hallazgos ya estaban en la referencia. El análisis termina sin errores nuevos.",
      "All five findings were in the baseline. The scan finishes without new errors.",
    ),
    t(
      "Al romper el ciclo quedan cuatro hallazgos conocidos. Se resolvió uno y no apareció ninguno nuevo.",
      "Breaking the cycle leaves four known issues. One is resolved and none are new.",
    ),
    t(
      "Simulación de un pull request que añade una llamada a Axios en ProfileScreen. Este sexto hallazgo es nuevo y bloquea el cambio.",
      "Simulated pull request adding an Axios call to ProfileScreen. This sixth finding is new and blocks the change.",
    ),
  ];
  append(comparison, "p", captions[index]);
}
select(".scenarios", (_, i) => compare(i));
compare(0);
