(() => {
  const templates = [
    [
      `import { useEffect } from 'react';

export function Events() {
  useEffect(() => {
    const timer = setInterval(loadEvents, 5000);
  }, []);
  return null;
}`,
      `import { useEffect } from 'react';

export function Events() {
  useEffect(() => {
    const timer = setInterval(loadEvents, 5000);
    return () => clearInterval(timer);
  }, []);
  return null;
}`,
    ],
    [
      "import axios from 'axios';\n\nexport const load = () => axios.get('/events');",
      "import { getEvents } from '../domain/getEvents';\n\nexport const load = () => getEvents();",
    ],
    [
      "<FlatList\n  data={events}\n  renderItem={renderEvent}\n/>",
      "<FlatList\n  data={events}\n  keyExtractor={event => event.id}\n  renderItem={renderEvent}\n/>",
    ],
    [
      `import { Hono } from 'hono';

const users = new Hono();

users.post('/', async (c) => {
  const user = await c.req.json();
  return c.json(await saveUser(user), 201);
});`,
      `import { Hono } from 'hono';
import { zValidator } from '@hono/zod-validator';

const users = new Hono();

users.post('/', zValidator('json', userSchema), async (c) => {
  const user = c.req.valid('json');
  return c.json(await saveUser(user), 201);
});`,
    ],
  ];
  const files = ["presentation / Events.tsx", "presentation / Events.tsx", "presentation / Events.tsx", "routes / users.ts"];
  const editor = get("editor"),
    result = get("result");
  let example = 0,
    corrected = false,
    pending,
    revision = 0;
  const drafts = templates.map(([before]) => before);
  function walk(root, visit) {
    const stack = [root];
    while (stack.length) {
      const item = stack.pop();
      if (!item || typeof item !== "object") continue;
      if (item.type && visit(item) === false) continue;
      for (const child of Object.values(item))
        if (child && typeof child === "object") stack.push(child);
    }
  }
  /** Lee c.req.json() en una ruta sin validador y sin pasarlo por un esquema. */
  function unvalidatedBody(route) {
    if (!["post", "put", "patch"].includes(route.callee?.property?.name)) return;
    const handler = route.arguments.at(-1);
    const isValidator = (argument) =>
      /validator$/i.test(argument.callee?.name ?? "");
    if (!handler?.body || route.arguments.some(isValidator)) return;
    let read;
    walk(handler.body, (n) => {
      if (n.type !== "CallExpression") return;
      const method = n.callee.property?.name;
      if (/^(safeParse|parse)(Async)?$/.test(method)) return false;
      if (method === "json" && n.callee.object.property?.name === "req")
        read = n;
    });
    return read;
  }
  function findings(tree) {
    const issues = [];
    function flag(node, name, tip) {
      issues.push({ line: node.loc.start.line, name, tip });
    }
    walk(tree, (node) => {
      if (
        node.type === "ImportDeclaration" &&
        node.source.value === "axios" &&
        node.importKind !== "type"
      )
        flag(
          node,
          "direct-data-access",
          t(
            "Mueve la petición al repositorio y llama al caso de uso desde la pantalla.",
            "Move the request to a repository and call the use case from your screen.",
          ),
        );
      if (
        node.type === "JSXOpeningElement" &&
        node.name.name === "FlatList" &&
        !node.attributes.some((a) => a.name?.name === "keyExtractor")
      )
        flag(
          node,
          "flatlist-performance",
          t(
            "Usa keyExtractor con un identificador estable.",
            "Use keyExtractor with a stable ID.",
          ),
        );
      const body = node.type === "CallExpression" && unvalidatedBody(node);
      if (body)
        flag(
          body,
          "contracts",
          t(
            "Valida los datos con zValidator y léelos con c.req.valid('json').",
            "Validate the data with zValidator and read it with c.req.valid('json').",
          ),
        );
      if (
        node.type !== "CallExpression" ||
        (node.callee.name ?? node.callee.property?.name) !== "useEffect"
      )
        return;
      const effect = node.arguments[0]?.body;
      if (!effect) return;
      const timers = new Map(),
        cleared = new Set();
      walk(effect, (n) => {
        if (
          n.type === "ReturnStatement" &&
          ["ArrowFunctionExpression", "FunctionExpression"].includes(
            n.argument?.type,
          )
        ) {
          walk(n.argument.body, (c) => {
            if (
              c.type === "CallExpression" &&
              c.callee.name === "clearInterval" &&
              c.arguments[0]?.name
            )
              cleared.add(c.arguments[0].name);
          });
          return false;
        }
        if (
          n.type === "VariableDeclarator" &&
          n.init?.type === "CallExpression" &&
          n.init.callee.name === "setInterval"
        )
          timers.set(n.init, n.id.name);
        if (
          n.type === "CallExpression" &&
          n.callee.name === "setInterval" &&
          !timers.has(n)
        )
          timers.set(n, null);
      });
      for (const [call, id] of timers)
        if (!cleared.has(id))
          flag(
            call,
            "memory-leak",
            t(
              "Devuelve una función desde useEffect que llame a clearInterval con el identificador del intervalo.",
              "Return a cleanup function from useEffect and pass the timer ID to clearInterval.",
            ),
          );
    });
    return issues.sort((a, b) => a.line - b.line);
  }
  async function analyze() {
    clearTimeout(pending);
    const id = ++revision;
    result.replaceChildren();
    if (!editor.value.trim()) {
      result.textContent = t(
        "Escribe o pega un fragmento TSX.",
        "Enter or paste a TSX snippet.",
      );
      return;
    }
    let parser;
    try {
      parser = (await import("./assets/parser.mjs")).default;
    } catch {
      result.textContent = t(
        "No se pudo cargar el analizador local. Recarga la página.",
        "Could not load the local parser. Reload the page.",
      );
      return;
    }
    if (id !== revision) return;
    try {
      const tree = parser.parse(editor.value, {
        sourceType: "module",
        plugins: ["typescript", "jsx"],
      });
      const issues = findings(tree);
      if (!issues.length)
        append(
          result,
          "span",
          t(
            "✓ Sin hallazgos en estas cuatro comprobaciones.",
            "✓ No findings in these four checks.",
          ),
          "clean",
        );
      for (const { line, name, tip } of issues) {
        const row = append(result, "div", "");
        append(
          row,
          "button",
          t("Línea ", "Line ") + line + " · " + name,
        ).onclick = () => {
          const lines = editor.value.split("\n");
          const start = lines
            .slice(0, line - 1)
            .reduce((a, s) => a + s.length + 1, 0);
          editor.focus();
          editor.setSelectionRange(start, start + lines[line - 1].length);
        };
        append(row, "p", tip);
      }
    } catch (error) {
      append(
        result,
        "p",
        t("Revisa la sintaxis", "Check syntax") + " · " + error.message,
        "failed",
      );
    }
  }
  function loadExample() {
    editor.value = corrected ? templates[example][1] : drafts[example];
    get("sample").textContent = files[example];
    get("prescribe").textContent = corrected
      ? t("Volver a mi código", "Back to my code")
      : t("Ver ejemplo corregido", "Show fixed example");
    analyze();
  }
  select(".samples", (_, i) => {
    example = i;
    corrected = false;
    loadExample();
  });
  get("restore").onclick = () => {
    drafts[example] = templates[example][0];
    corrected = false;
    loadExample();
  };
  get("prescribe").onclick = () => {
    corrected = !corrected;
    loadExample();
  };
  get("run").onclick = analyze;
  editor.onkeydown = (e) => {
    if ((e.ctrlKey || e.metaKey) && e.key === "Enter") {
      e.preventDefault();
      analyze();
    }
  };
  editor.oninput = () => {
    drafts[example] = editor.value;
    corrected = false;
    get("prescribe").textContent = t(
      "Ver ejemplo corregido",
      "Show fixed example",
    );
    revision++;
    clearTimeout(pending);
    pending = setTimeout(analyze, 240);
  };
  editor.value = drafts[0];
  new IntersectionObserver(([entry], observer) => {
    if (entry.isIntersecting) {
      observer.disconnect();
      analyze();
    }
  }).observe(editor);

  const step = get("step"),
    trace = get("trace"),
    auto = get("auto");
  let interval;
  function plot() {
    const n = Number(step.value);
    trace.replaceChildren();
    function shape(tag, attrs, label = "") {
      const el = document.createElementNS("http://www.w3.org/2000/svg", tag);
      for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, v);
      el.textContent = label;
      trace.append(el);
    }
    for (let i = 0; i <= 4; i++) {
      const y = 180 - 39 * i;
      shape("path", {
        d: "M46 " + y + "H598",
        stroke: "#373034",
        "stroke-dasharray": "3 5",
      });
      shape(
        "text",
        { x: 10, y: y + 6, fill: "#afa7aa", "font-size": 18 },
        i * 10,
      );
    }
    let d = "M46 180";
    for (let i = 1; i <= n; i++) d += "h27v-7.8";
    shape("path", { d: d + "V180Z", fill: "#ff315222" });
    shape("path", { d, fill: "none", stroke: "#ff3152", "stroke-width": 3 });
    shape("path", {
      d: "M46 180h" + 27 * n,
      stroke: "#8bd6ae",
      "stroke-width": 3,
    });
    shape("circle", {
      cx: 46 + 27 * n,
      cy: 180 - n * 7.8,
      r: 6,
      fill: "#ff3152",
    });
    get("leak").textContent = n * 2 + " MB";
    get("visits").textContent = n + t(" visitas", " visits");
    get("visit").disabled = n === 20;
  }
  function stop() {
    clearInterval(interval);
    interval = null;
    auto.setAttribute("aria-pressed", false);
    auto.textContent = t("Simular", "Simulate");
  }
  function next() {
    step.stepUp();
    plot();
    if (step.value === "20") stop();
  }
  get("visit").onclick = () => {
    stop();
    next();
  };
  get("clear").onclick = () => {
    stop();
    step.value = 0;
    plot();
  };
  step.oninput = () => {
    stop();
    plot();
  };
  auto.onclick = () => {
    if (interval) {
      stop();
      return;
    }
    if (step.value === "20") {
      step.value = 0;
      plot();
    }
    auto.textContent = t("Pausar", "Pause");
    auto.setAttribute("aria-pressed", true);
    interval = setInterval(next, 480);
  };
  document.addEventListener("visibilitychange", () => {
    if (document.hidden) stop();
  });
  plot();
})();
