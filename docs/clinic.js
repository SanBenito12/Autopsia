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
    [
      `import express from 'express';

const users = express.Router();
users.post('/', async (req, res) => {
  const user = req.body;
  res.status(201).json(await saveUser(user));
});`,
      `import express from 'express';

const users = express.Router();
users.post('/', async (req, res) => {
  const user = userSchema.parse(req.body);
  res.status(201).json(await saveUser(user));
});`,
    ],
  ];
  const files = ["presentation / Events.tsx", "presentation / Events.tsx", "presentation / Events.tsx", "routes / users.ts", "routes / users.ts"];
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
  /** Lee c.req.json() o req.body en una ruta sin validador y sin pasarlo por un esquema. */
  function unvalidatedBody(route) {
    if (!["post", "put", "patch"].includes(route.callee?.property?.name)) return;
    const handler = route.arguments.at(-1);
    const isValidator = (argument) =>
      /validator$/i.test(argument.callee?.name ?? "");
    if (!handler?.body || route.arguments.some(isValidator)) return;
    let read;
    walk(handler.body, (n) => {
      if (
        n.type === "MemberExpression" &&
        n.object.name === "req" &&
        handler.params?.[0]?.name === "req" &&
        n.property.name === "body"
      ) read = n;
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
          body.type === "MemberExpression"
            ? t(
                "Valida req.body con un esquema antes de usar los datos.",
                "Validate req.body against a schema before using the data.",
              )
            : t(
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
  function checkSnippet(parser, source) {
    return findings(parser.parse(source, {
      sourceType: "module",
      plugins: ["typescript", "jsx"],
    }));
  }

  // Time only parsing and the demo rules. Never run code or read editor drafts.
  const measure = get("measure");
  const workloads = document.querySelectorAll(".runs button");
  const pixels = get("pixels");
  const samples = templates.flat();
  const summary = get("scan-summary");
  let count = 100;
  function prepare() {
    pixels.style.setProperty("--columns", count === 500 ? 50 : count === 100 ? 25 : 10);
    pixels.replaceChildren();
    for (let i = 0; i < count; i++) append(pixels, "i", "");
    get("elapsed").textContent = "— ms";
    summary.textContent = t("Un punto por fragmento", "One dot per snippet");
  }
  select(".runs", (button) => {
    count = Number(button.textContent);
    prepare();
  });
  prepare();
  measure.onclick = async () => {
    measure.disabled = true;
    summary.parentElement.setAttribute("aria-busy", "true");
    workloads.forEach(button => button.disabled = true);
    prepare();
    summary.textContent = t("Analizando…", "Scanning…");
    try {
      const parser = (await import("./assets/parser.mjs")).default;
      let elapsed = 0, total = 0;
      const batch = count / 25;
      for (let start = 0; start < count; start += batch) {
        // Yield to input without tying the benchmark to the display frame rate.
        if (globalThis.scheduler?.yield) await globalThis.scheduler.yield();
        else await new Promise(resolve => setTimeout(resolve, 0));
        const results = [];
        const begin = performance.now();
        for (let i = start; i < start + batch; i++) {
          results.push(checkSnippet(parser, samples[i % samples.length]).length);
        }
        elapsed += performance.now() - begin;
        results.forEach((n, j) => {
          pixels.children[start + j].className = n ? "issue" : "passed";
          total += n;
        });
        get("elapsed").textContent = elapsed.toFixed(1) + " ms";
      }
      summary.textContent = total + t(" hallazgos en rojo", " findings in red");
    } catch {
      summary.textContent = t("Error del analizador. Vuelve a intentarlo.", "Analyzer error. Try again.");
    } finally {
      summary.parentElement.setAttribute("aria-busy", "false");
      measure.disabled = false;
      workloads.forEach(button => button.disabled = false);
    }
  };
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
      const issues = checkSnippet(parser, editor.value);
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
  const cleanup = get("cleanup");
  const leakCaption = captions.memory;
  let cleaned = false;
  // One simulated retained interval per cell, up to the slider limit.
  const cells = Array.from({ length: Number(step.max) }, (_, i) => {
    const cell = append(get("bloodstream"), "i", "");
    cell.style.setProperty("--turn", ((i * 47) % 140 - 70) + "deg");
    cell.style.setProperty("--delay", -i * .71 + "s");
    return cell;
  });
  cleanup.onclick = () => {
    cleaned = !cleaned;
    plot();
  };
  function plot() {
    const n = Number(step.value);
    trace.replaceChildren();
    function shape(tag, attrs, label = "") {
      const el = document.createElementNS("http://www.w3.org/2000/svg", tag);
      for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, v);
      el.textContent = label;
      trace.append(el);
    }
    const active = cleaned ? 0 : n;
    cells.forEach((cell, i) => {
      cell.classList.toggle("retained", i < active);
      cell.classList.toggle("released", cleaned && i < n);
    });
    captions.memory = cleaned
      ? t("clearInterval detiene el temporizador al salir.", "clearInterval stops the timer on exit.")
      : leakCaption;
    if (!get("memory").hidden) get("practice-caption").textContent = captions.memory;
    for (let i = 0; i <= 4; i++) {
      shape("path", {d: "M8 " + (92 - i * 20) + "H612", stroke: "#383436", "stroke-dasharray": "2 5"});
    }
    const staircase = "M8 92" + "h30v-4".repeat(n);
    const line = cleaned ? "M8 92h" + 30 * n : staircase;
    const color = cleaned ? "#8bd6ae" : "#ff3152";
    shape("path", {d: staircase + "V92Z", fill: "#ff31521a"});
    if (cleaned) shape("path", {d: staircase, fill: "none", stroke: "#c05d6f", "stroke-dasharray": "5 4"});
    shape("path", { d: line, fill: "none", stroke: color, "stroke-width": 3 });
    shape("circle", { cx: 8 + 30 * n, cy: 92 - active * 4, r: 6, fill: color });
    get("leak").textContent = active * 2 + " MB";
    get("timers").textContent = cleaned
      ? n * 2 + t(" MB liberados", " MB released")
      : active + (active === 1 ? t(" intervalo activo", " active timer") : t(" intervalos activos", " active timers"));
    cleanup.setAttribute("aria-pressed", cleaned);
    cleanup.textContent = cleaned ? t("Restaurar fuga", "Restore leak") : t("Corregir fuga", "Fix leak");
    get("cleanup-line").textContent = cleaned ? "+ return () => clearInterval(id);" : t("// Falta limpiar el intervalo", "// Missing cleanup");
    trace.setAttribute("aria-label", active * 2 + t(" MB retenidos", " MB retained"));
    get("memory").classList.toggle("cleaned", cleaned);
    get("visits").textContent = n + (n === 1 ? t(" visita", " visit") : t(" visitas", " visits"));
    get("visit").disabled = n === 20;
    if (!interval) auto.textContent = n === 20 ? t("Repetir", "Replay") : t("Simular", "Simulate");
  }
  function stop() {
    clearInterval(interval);
    interval = null;
    auto.setAttribute("aria-pressed", false);
    auto.textContent = step.value === step.max ? t("Repetir", "Replay") : t("Simular", "Simulate");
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
    step.value = 0;
    stop();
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
  new MutationObserver(() => { if (get("memory").hidden) stop(); })
    .observe(get("memory"), { attributes: true, attributeFilter: ["hidden"] });
  plot();
})();
