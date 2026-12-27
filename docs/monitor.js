// The chart, graph and baseline comparison share the sample project's state.
const chart = get("chart");
const layers = ["presentation", "domain", "data", "infrastructure"];
const layerNames = es
  ? ["Presentación", "Dominio", "Datos", "Infraestructura"]
  : ["Presentation", "Domain", "Data", "Infrastructure"];
let selectedFile = 6;
const arcs = files.map((_, i) => {
  const arc = document.createElementNS("http://www.w3.org/2000/svg", "circle");
  for (const [name, value] of Object.entries({
    cx: 100, cy: 100, r: 91, pathLength: 360,
    "stroke-dasharray": "41 319", transform: "rotate(" + (i * 45 - 88) + " 100 100)",
  })) arc.setAttribute(name, value);
  get("segments").append(arc);
  return arc;
});
const fileButtons = files.map(([name], i) => {
  const button = append(get("layer-files"), "button", "");
  button.title = name;
  button.onclick = () => {
    selectedFile = i;
    health();
  };
  return button;
});
const rows = layers.map((layer, index) => {
  const row = append(chart, "button", "");
  append(row, "span", layerNames[index]);
  const meter = append(append(row, "i", ""), "i", "");
  const fraction = append(row, "b", "");
  const group = files.flatMap(([, group], i) => group === layer ? [i] : []);
  row.onclick = () => {
    selectedFile = group.find(i => fileFindings(i).length) ?? group[0];
    health();
  };
  return { row, fraction, meter, group };
});
function health() {
  const passed = files.map((_, i) => !fileFindings(i).length);
  const [name, layer] = files[selectedFile];
  fileButtons.forEach((button, i) => {
    const [filename, group] = files[i];
    button.hidden = group !== layer;
    button.textContent = (passed[i] ? "✓ " : "× ") + filename;
    button.classList.toggle("issue", !passed[i]);
    button.setAttribute("aria-pressed", i === selectedFile);
    arcs[i].classList.toggle("issue", !passed[i]);
    arcs[i].classList.toggle("selected", i === selectedFile);
  });
  rows.forEach(({ row, fraction, meter, group }, index) => {
    const count = group.filter(i => passed[i]).length;
    const percent = 100 * count / group.length;
    meter.style.width = percent + "%";
    fraction.textContent = count + "/" + group.length + " · " + percent + "%";
    row.setAttribute("aria-pressed", layer === layers[index]);
  });
  get("passing").textContent = passed.filter(Boolean).length + "/" + files.length;
  document.querySelectorAll(".stats button").forEach((button, i) =>
    button.setAttribute("aria-pressed", i === Number(fixed)),
  );
  const notes = {
    "HomeScreen.tsx": t("Acceso directo a Axios y al repositorio", "Direct Axios and repository access"),
    "GetEventsUseCase.ts": t("El dominio importa Axios y el repositorio", "Domain imports Axios and the repository"),
    "helperA.ts": fixed
      ? t("Ciclo resuelto · Presentación 50 % → 75 %", "Cycle fixed · Presentation 50% → 75%")
      : t("Ciclo con helperB.ts", "Cycle with helperB.ts"),
    "helperB.ts": !fixed && t("Ciclo registrado en helperA.ts", "Cycle counted under helperA.ts"),
  };
  get("diagnosis").textContent = notes[name] || t("Sin hallazgos", "No findings");
  get("locate").setAttribute("aria-label", t("Ver en el grafo ", "Show in graph ") + name);
}
get("locate").onclick = () => inspect(selectedFile);
select(".stats", (_, index) => {
  fixed = !!index;
  selectedFile = 6;
  current = 6;
  updateGraph();
  health();
  compare(index);
});
get("fix").addEventListener("click", () => {
  selectedFile = 6;
  health();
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
  const file = [5, 0, 2][index];
  const link = organ.querySelector(".inspect");
  link.hidden = false;
  link.textContent = files[file][0] + " ↓";
  link.onclick = () => inspect(file);
  inspect(file);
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
    const fail = get("ci").classList.contains("blocked");
    signal(fail ? 220 : 670, 0, 0.19, fail);
    signal(fail ? 162 : 900, 0.09, 0.17, fail);
  } else
    signal(target === sound ? 720 : 520, 0, target === sound ? 0.17 : 0.08);
});

// Draw the two modules as branching neurons. Keep the same silhouette on reload.
function drawNeurons() {
  let seed = 19;
  const random = () => (seed = seed * 16807 % 2147483647) / 2147483647;
  const paths = Array.from({length: 5}, () => []);
  function branch(x, y, angle, length, depth) {
    let path = "M" + x.toFixed(1) + " " + y.toFixed(1);
    for (let i = 0; i < 6; i++) {
      angle += (random() - .5) * .68;
      x += Math.cos(angle) * length / 6;
      y += Math.sin(angle) * length / 6;
      path += "L" + x.toFixed(1) + " " + y.toFixed(1);
      if (depth && i === 2) branch(x, y, angle - .8, length * .54, depth - 1);
    }
    paths[depth].push(path);
    if (depth) {
      branch(x, y, angle + .52, length * .68, depth - 1);
      branch(x, y, angle - .28, length * .73, depth - 1);
    }
  }
  for (const x of [165, 555]) {
    for (let i = 0; i < 13; i++) branch(x, 105, i * Math.PI * 2 / 13, 26 + random() * 24, 4);
  }
  function svg(tag, attrs) {
    const element = document.createElementNS("http://www.w3.org/2000/svg", tag);
    for (const [name, value] of Object.entries(attrs)) element.setAttribute(name, value);
    get("neurons").append(element);
  }
  paths.forEach((parts, i) => {
    if (parts.length) svg("path", { d: parts.join(""), "stroke-width": [.55,.8,1.1,1.9,3][i], opacity: .38 + i * .13 });
  });
  for (const cx of [165, 555]) {
    for (const r of [17, 11, 6]) svg("circle", {cx, cy: 105, r, fill: r === 6 ? "var(--red)" : "#101010"});
  }
}
drawNeurons();
