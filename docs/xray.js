// Perspective projection of the same eight modules used by the dependency report.
(() => {
  const canvas = get("scan3d"),
    ctx = canvas.getContext("2d");
  const positions = [
    [-1.35, -1.32, 0.65],
    [1.18, -1.32, 0.85],
    [-0.86, 0.53, 0.35],
    [1.17, -0.43, 0.47],
    [0.3, 1.43, -0.27],
    [-0.86, -0.43, -0.48],
    [-0.85, -1.32, -1.05],
    [0.95, -1.32, -1.06],
  ];
  const colors = ["#8f80ff", "#34c6c0", "#f2b04f", "#5aa2ff"];
  const depth = [-1.32, -0.43, 0.53, 1.43];
  const order = ["presentation", "domain", "data", "infrastructure"];
  const reduced = matchMedia("(prefers-reduced-motion: reduce)");
  let yaw = 0.49,
    pitch = 0.44,
    zoom = 1,
    rotate = !reduced.matches,
    visible = false,
    frame,
    last = 0,
    drag,
    points = [];
  const choose = get("scan-file");
  files.forEach(
    ([name, layer], i) =>
      (append(choose, "option", layer + " / " + name).value = i),
  );
  const play = get("spin");
  function spinning(value) {
    rotate = value;
    play.setAttribute("aria-pressed", value);
    play.textContent = value
      ? t("Pausar giro", "Pause spin")
      : t("Girar", "Spin");
    request();
  }
  function project([x, y, z]) {
    const a = x * Math.cos(yaw) - z * Math.sin(yaw),
      b = x * Math.sin(yaw) + z * Math.cos(yaw);
    const d = b * Math.cos(pitch) - y * Math.sin(pitch),
      s = 7 / (7 - d);
    const scale =
      Math.min(canvas.clientWidth / 5.1, canvas.clientHeight / 4.85) * zoom * s;
    return [
      canvas.clientWidth / 2 + a * scale,
      canvas.clientHeight * 0.52 +
        (y * Math.cos(pitch) + b * Math.sin(pitch)) * scale,
      d,
      s,
    ];
  }
  function line(a, b, color, width = 1) {
    ctx.beginPath();
    ctx.moveTo(...a.slice(0, 2));
    ctx.lineTo(...b.slice(0, 2));
    ctx.strokeStyle = color;
    ctx.lineWidth = width;
    ctx.stroke();
  }
  function circle(x, y, r, color, fill = true) {
    ctx.beginPath();
    ctx.arc(x, y, r, 0, 2 * Math.PI);
    if (fill) {
      ctx.fillStyle = color;
      ctx.fill();
    } else {
      ctx.strokeStyle = color;
      ctx.lineWidth = 1.4;
      ctx.stroke();
    }
  }
  function render(time) {
    frame = 0;
    if (!visible || document.hidden) return;
    if (rotate && last && time - last < 32) {
      request();
      return;
    }
    if (rotate && last) yaw += Math.min(65, time - last) * 0.00019;
    last = time;
    const w = canvas.clientWidth,
      h = canvas.clientHeight,
      dpr = Math.min(2, window.devicePixelRatio);
    if (
      canvas.width !== Math.round(w * dpr) ||
      canvas.height !== Math.round(h * dpr)
    ) {
      canvas.width = Math.round(w * dpr);
      canvas.height = Math.round(h * dpr);
    }
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);
    points = positions.map(project);
    depth.forEach((y, i) => {
      const p = (x, z) => project([x, y, z]);
      for (let k = -6; k <= 6; k++) {
        line(p(k * 0.27, -1.32), p(k * 0.27, 1.32), colors[i] + "27");
        line(p(-1.62, k * 0.22), p(1.62, k * 0.22), colors[i] + "27");
      }
    });
    for (const [from, to, type] of connections()) {
      const a = points[from],
        b = points[to],
        active = from === current || to === current;
      const color =
        type && !(type === "cycle" && fixed)
          ? "#ff3258"
          : active
            ? "#faf4dd"
            : "#758694";
      const offset = type === "cycle" && !fixed ? (from === 6 ? -11 : 11) : 0;
      const mid = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2 + offset];
      line(a, mid, color, active ? 2 : 1);
      line(mid, b, color, active ? 2 : 1);
      const f = rotate ? (time / 1500 + from * 0.17) % 1 : 0.65;
      const l = f < 0.5 ? a : mid,
        r = f < 0.5 ? mid : b;
      circle(
        l[0] + (r[0] - l[0]) * ((f * 2) % 1),
        l[1] + (r[1] - l[1]) * ((f * 2) % 1),
        3,
        color,
      );
    }
    const sorted = points
      .map((_, i) => i)
      .sort((a, b) => points[a][2] - points[b][2]);
    const labels = [];
    for (const i of sorted) {
      const [x, y, , s] = points[i],
        color = colors[order.indexOf(files[i][1])];
      const r = 7 * s;
      const glow = ctx.createRadialGradient(x, y, 0, x, y, r * 4);
      glow.addColorStop(0, color + "88");
      glow.addColorStop(1, color + "00");
      circle(x, y, r * 4, glow);
      circle(x, y, r, "#090b0d");
      circle(x, y, r, color, false);
      circle(x, y, 3, color);
      if (i === current) {
        circle(x, y, r + 6, "white", false);
        circle(x, y, r + 10, color, false);
      }
    }
    ctx.font = "13px monospace";
    for (const i of [current, ...sorted.filter((i) => i !== current)]) {
      const [x, y] = points[i];
      if (w < 500 && i !== current) continue;
      const name = files[i][0].split(".")[0],
        width = ctx.measureText(name).width + 10;
      const left = Math.max(2, Math.min(w - width - 2, x - width / 2));
      const top = y > h - 40 ? y - 36 : y + 16;
      if (
        top < 0 ||
        top > h - 20 ||
        labels.some(
          ([a, b, c]) =>
            Math.abs(top - b) < 20 && left < a + c && left + width > a,
        )
      )
        continue;
      labels.push([left, top, width]);
      ctx.fillStyle = "#0b0a0beb";
      ctx.fillRect(left, top, width, 19);
      ctx.fillStyle = i === current ? "#fff" : "#c5c2c6";
      ctx.fillText(name, left + 5, top + 14);
    }
    if (rotate) request();
  }
  function request() {
    if (!frame && visible && !document.hidden)
      frame = requestAnimationFrame(render);
  }
  function refresh() {
    choose.value = current;
    get("cycle3d").textContent = fixed
      ? t("Restaurar ciclo", "Restore cycle")
      : t("Romper ciclo", "Break cycle");
    const outgoing = connections()
      .filter((e) => e[0] === current)
      .map((e) => files[e[1]][0]);
    const incoming = connections()
      .filter((e) => e[1] === current)
      .map((e) => files[e[0]][0]);
    get("scan-readout").textContent =
      t("Importa ", "Imports ") +
      (outgoing.join(", ") || "—") +
      t("  ·  Lo usan ", "  ·  Used by ") +
      (incoming.join(", ") || "—");
    request();
  }
  function pick(i) {
    inspect(i);
    signal(300 + 70 * i);
  }
  get("cycle3d").onclick = () => get("fix").click();
  choose.onchange = () => pick(Number(choose.value));
  play.onclick = () => spinning(!rotate);
  get("zoom").oninput = (e) => {
    zoom = Number(e.target.value);
    request();
  };
  get("reset3d").onclick = () => {
    yaw = 0.49;
    pitch = 0.44;
    zoom = 1;
    get("zoom").value = 1;
    spinning(false);
  };
  canvas.onpointerdown = (e) => {
    canvas.setPointerCapture(e.pointerId);
    drag = [e.clientX, e.clientY, yaw, pitch];
    spinning(false);
  };
  canvas.onpointermove = (e) => {
    if (!drag) return;
    yaw = drag[2] + (e.clientX - drag[0]) * 0.009;
    pitch = Math.max(
      -1.3,
      Math.min(1.3, drag[3] + (e.clientY - drag[1]) * 0.008),
    );
    request();
  };
  canvas.onpointerup = (e) => {
    if (drag && Math.hypot(e.clientX - drag[0], e.clientY - drag[1]) < 6) {
      const rect = canvas.getBoundingClientRect();
      const dist = points.map(([x, y]) =>
        Math.hypot(x + rect.left - e.clientX, y + rect.top - e.clientY),
      );
      if (Math.min(...dist) < 24) pick(dist.indexOf(Math.min(...dist)));
    }
    drag = null;
  };
  canvas.onlostpointercapture = () => (drag = null);
  canvas.onkeydown = (e) => {
    if (!["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown"].includes(e.key))
      return;
    e.preventDefault();
    spinning(false);
    yaw += e.key === "ArrowLeft" ? -0.14 : e.key === "ArrowRight" ? 0.14 : 0;
    pitch = Math.max(
      -1.3,
      Math.min(
        1.3,
        pitch +
          (e.key === "ArrowUp" ? -0.12 : e.key === "ArrowDown" ? 0.12 : 0),
      ),
    );
  };
  new IntersectionObserver(([entry]) => {
    visible = entry.isIntersecting;
    last = 0;
    request();
  }).observe(canvas);
  new ResizeObserver(request).observe(canvas);
  document.addEventListener("visibilitychange", request);
  document.addEventListener("autopsia-selection", refresh);
  reduced.onchange = () => spinning(false);
  spinning(rotate);
  refresh();
})();
