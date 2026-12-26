// The chart, graph and baseline comparison share the sample project's state.
const chart = get("chart");
const layers = ["domain", "presentation", "data", "infrastructure"];
const rows = layers.map((layer, index) => {
  const row = append(chart, "button", layer);
  append(append(row, "b", ""), "i", "");
  append(row, "span", "");
  append(row, "em", "");
  row.onclick = () => {
    inspect([5, 0, 2, 4][index]);
    nodes[current].focus({ preventScroll: true });
    get("demo").scrollIntoView();
  };
  return row;
});
function health() {
  rows.forEach((row, index) => {
    const group = files.filter(([, layer]) => layer === layers[index]);
    const passed = group.filter(
      ([name, , info]) => !info.findings || (fixed && name === "helperA.ts"),
    ).length;
    const value = (100 * passed) / group.length;
    row.querySelector("i").style.width = value + "%";
    row.querySelector("span").textContent = passed + "/" + group.length;
    row.querySelector("em").textContent = value + "%";
  });
  document
    .querySelectorAll(".stats button")
    .forEach((button, i) =>
      button.setAttribute("aria-pressed", i === Number(fixed)),
    );
  get("diagnosis").textContent = fixed
    ? t(
        "Al quitar el ciclo, 3 de 4 archivos de presentación pasan las reglas. Quedan 4 hallazgos.",
        "Without the cycle, 3 of 4 presentation files pass. Four findings remain.",
      )
    : t(
        "5 de 8 archivos pasan las reglas. Elige una capa para explorar el grafo.",
        "5 of 8 files pass. Pick a layer to explore the graph.",
      );
}
select(".stats", (_, index) => {
  fixed = !!index;
  current = fixed ? 7 : 0;
  updateGraph();
  health();
  compare(index);
  pipeline();
});
get("fix").addEventListener("click", () => {
  health();
  pipeline();
});
health();

const organ = document.querySelector(".art");
const points = [
  [194, 142],
  [317, 185],
  [278, 308],
];
function positionPoints() {
  organ.querySelectorAll("button").forEach((button, i) => {
    const dot = button.querySelector("i");
    dot.style.left =
      (points[i][0] * organ.clientWidth) / 500 - button.offsetLeft + "px";
    dot.style.top =
      (points[i][1] * organ.clientHeight) / 460 - button.offsetTop + "px";
  });
}
new ResizeObserver(positionPoints).observe(organ);
document.fonts.ready.then(() => {
  positionPoints();
  draw();
});
select(".art", (_, index) => {
  get("organ").textContent = [
    t(
      "domain · Define qué eventos puede consultar la app.",
      "domain · Defines which events the app can request.",
    ),
    t(
      "presentation · Muestra los eventos en pantalla.",
      "presentation · Displays events on screen.",
    ),
    t(
      "data · El repositorio obtiene los eventos de la API.",
      "data · The repository fetches events from the API.",
    ),
  ][index];
  inspect([5, 0, 2][index]);
});
function illustrate() {
  const scene = get("scene");
  scene.replaceChildren();
  scene.className = repaired ? "ok" : pattern === 2 ? "lag" : "";
  const captions = [
    ["timer 01", "timer 02", "timer 03"],
    repaired
      ? ["id: 74", "id: 29", "id: 51"]
      : ["index: 0", "index: 1", "index: 2"],
    ["JS", "UI"],
  ][pattern];
  captions.forEach((caption, i) => {
    const idle =
      (pattern === 0 && repaired && i < 2) ||
      (pattern === 2 && repaired && i === 0);
    const track = append(scene, "div", caption, idle ? "idle" : "");
    if (pattern === 1) {
      const item = append(track, "strong", i === 0 ? "A" : i === 1 ? "B" : "C");
      track.classList.add("list-item");
      (repaired ? track : item).style.setProperty("--order", 1 - i);
    } else {
      const lane = append(track, "b", "");
      for (let j = 0; j < 4; j++)
        append(lane, "i", "").style.setProperty(
          "--delay",
          -j * 0.5 - i * 0.11 + "s",
        );
    }
  });
}
document
  .querySelectorAll(".choices button,#repair")
  .forEach((button) => button.addEventListener("click", illustrate));
illustrate();

function pipeline() {
  const state = [...document.querySelectorAll(".scenarios button")].findIndex(
    (b) => b.getAttribute("aria-pressed") === "true",
  );
  const accent = state === 2 ? "#ff3152" : "#8bd6ae";
  const diagram = get("pipeline");
  diagram.replaceChildren();
  function svg(tag, attrs, value = "") {
    const node = document.createElementNS("http://www.w3.org/2000/svg", tag);
    for (const [key, v] of Object.entries(attrs)) node.setAttribute(key, v);
    node.textContent = value;
    diagram.append(node);
  }
  svg("path", {
    d: "M64 34H210C263 34 246 65 309 65H415C475 65 470 34 527 34H596",
    stroke: accent,
    fill: "none",
    "stroke-width": 2,
    "stroke-dasharray": "7 5",
  });
  for (const [x, y, caption] of [
    [64, 34, "baseline · 5"],
    [330, 65, "scan · " + [5, 4, 6][state]],
    [596, 34, state === 2 ? "CI ×" : "CI ✓"],
  ]) {
    svg("circle", {
      cx: x,
      cy: y,
      r: 9,
      stroke: accent,
      fill: "#111",
      "stroke-width": 3,
    });
    svg(
      "text",
      {
        x,
        y: y + 34,
        fill: "#ece8e6",
        "font-size": 17,
        "text-anchor": "middle",
      },
      caption,
    );
  }
}
document.querySelector(".scenarios").addEventListener("click", pipeline);
pipeline();
const menu = document.querySelector("header details");
document.addEventListener("keydown", (event) => {
  if (event.key === "Escape" && menu.open) {
    menu.open = false;
    menu.querySelector("summary").focus();
  }
});
document.querySelector(".options").addEventListener("click", () => {
  document
    .querySelector(".cmd")
    .classList.toggle(
      "agent",
      document
        .querySelector("[data-cmd=agent]")
        .getAttribute("aria-pressed") === "true",
    );
});

// Sonify the selected layer, its outgoing edges and the CI verdict.
const sound = get("sound");
let enabled = true,
  context;
try {
  enabled = localStorage.getItem("autopsia-audio") !== "off";
} catch {}
function syncAudio() {
  sound.setAttribute("aria-pressed", enabled);
  sound.title = enabled
    ? t("Silenciar", "Mute")
    : t("Activar sonido", "Enable sound");
}
syncAudio();
function signal(hz, when = 0, length = 0.105, rough = false) {
  if (!enabled || !window.AudioContext) return;
  context ??= new AudioContext();
  if (context.state === "suspended") context.resume().catch(() => {});
  const at = context.currentTime + when;
  const osc = context.createOscillator(),
    gain = context.createGain();
  osc.type = rough ? "triangle" : "sine";
  osc.frequency.setValueAtTime(hz, at);
  osc.frequency.exponentialRampToValueAtTime(hz * 0.86, at + length);
  gain.gain.setValueAtTime(0, at);
  gain.gain.linearRampToValueAtTime(0.075, at + 0.006);
  gain.gain.exponentialRampToValueAtTime(0.0001, at + length);
  osc.connect(gain).connect(context.destination);
  osc.start(at);
  osc.stop(at + length);
}
sound.onclick = () => {
  enabled = !enabled;
  syncAudio();
  try {
    localStorage.setItem("autopsia-audio", enabled ? "on" : "off");
  } catch {}
  if (!enabled && context) {
    context.close();
    context = null;
  }
};
document.addEventListener("click", (event) => {
  if (!event.target.closest("summary")) menu.open = false;
  const target = event.target.closest("button,a,summary");
  if (!target || !enabled || target.id === "cycle3d") return;
  if (target.closest("#graph,.art,#chart,.related")) {
    const layer = layers.indexOf(files[current][1]);
    signal(315 + layer * 115);
    connections()
      .filter((edge) => edge[0] === current)
      .forEach(([, to, issue], i) => {
        signal(
          360 + layers.indexOf(files[to][1]) * 115,
          0.062 * (i + 1),
          0.13,
          !!issue,
        );
      });
  } else if (target.closest(".scenarios,#fix,.stats")) {
    const fail = get("verdict").classList.contains("failed");
    signal(fail ? 220 : 670, 0, 0.19, fail);
    signal(fail ? 162 : 900, 0.09, 0.17, fail);
  } else
    signal(target === sound ? 720 : 520, 0, target === sound ? 0.17 : 0.08);
});
