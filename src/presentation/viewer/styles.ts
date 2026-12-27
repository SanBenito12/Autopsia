/** Hoja de estilos del reporte: va incrustada para que el archivo funcione sin conexión. */
export const STYLES = `  :root {
    color-scheme: dark;
    --page: #0c0b0c;
    --surface: #131113;
    --surface-2: #1d191b;
    --ink: #f4ede6;
    --ink-2: #d5cecb;
    --muted: #aaa09f;
    --hairline: #302c2d;
    --edge: #5c5557;
    --brand: #ff3152;
    --violation: #ff6981;
    --good: #6ed9b0;
    --warning: #ffbf5a;
    --critical: #ff6981;
    --mono: 'Space Mono', ui-monospace, Menlo, Consolas, monospace;
  }
  * { margin: 0; padding: 0; box-sizing: border-box; }
  html, body { height: 100%; }
  body {
    background: var(--page);
    color: var(--ink-2);
    font: 14px/1.5 var(--mono);
    display: flex;
    flex-direction: column;
    overflow: hidden;
  }
  button, input, select { font: inherit; color: inherit; }
  :focus-visible { outline: 2px solid var(--ink); outline-offset: 2px; }

  header {
    display: grid;
    grid-template-columns: minmax(0, 2fr) minmax(0, 3fr);
    align-items: center;
    gap: 12px 40px;
    padding: 16px 24px;
    border-bottom: 1px solid var(--hairline);
    background: radial-gradient(ellipse 46% 180% at 6% 0, #2a0f16, transparent), var(--page);
  }
  header h1 {
    display: flex; align-items: center; gap: 10px;
    font: 400 32px/1.15 Anton, Impact, sans-serif; letter-spacing: -0.01em; text-transform: uppercase; color: #ed2042;
  }
  .logo { height: 36px; }
  header .meta { color: var(--muted); font-size: 13px; margin-top: 6px; overflow-wrap: anywhere; }
  .readiness-bar { display: flex; gap: 6px 18px; flex-wrap: wrap; grid-column: 1 / -1; font-size: 13px; }
  .readiness-bar:empty { display: none; }
  .r-pill { display: inline-flex; align-items: center; gap: 7px; }
  .r-pill.verdict { background: var(--warning); color: #10080a; font-weight: 700; padding: 0 7px; }
  .r-pill.verified { background: var(--good); }
  .r-pill.failing { background: var(--brand); }
  .r-pill i { width: 8px; height: 8px; display: inline-block; }
  .health { display: grid; grid-template-columns: repeat(auto-fit, minmax(150px, 1fr)); gap: 12px 24px; max-height: 136px; overflow: auto; }
  .health .label span:first-child { white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .health .label { display: flex; justify-content: space-between; gap: 8px; font-size: 13px; margin-bottom: 5px; }
  .health .label .pct { color: var(--ink); }
  .health .bar { height: 10px; background: repeating-linear-gradient(-50deg, #373234 0 2px, transparent 2px 5px); }
  .health .bar span { display: block; height: 100%; }

  main { flex: 1; display: flex; min-height: 0; }
  #graph { flex: 1; min-width: 0; position: relative; overflow: hidden; background: radial-gradient(#2c2729 1px, transparent 1px) center / 22px 22px; }
  #graph svg { display: block; width: 100%; height: 100%; cursor: grab; }
  #graph svg:active { cursor: grabbing; }
  #graph text { pointer-events: none; paint-order: stroke; stroke: var(--page); stroke-width: 4px; }
  .file-name { font: 12px var(--mono); fill: var(--ink-2); }
  .file-name.dirty { fill: var(--violation); }
  .layer-name { font: 700 13px var(--mono); }

  .legend { position: absolute; left: 24px; bottom: 18px; display: flex; flex-wrap: wrap; gap: 6px 18px; font-size: 13px; }
  .legend .row { display: flex; align-items: center; gap: 8px; }
  .legend .dot { width: 9px; height: 9px; border-radius: 50%; flex: none; }
  .legend .line { width: 18px; border-top: 2px dashed var(--violation); flex: none; }

  .graph-controls { position: absolute; top: 16px; right: 20px; }
  .btn-control { background: var(--surface-2); border: 0; padding: 7px 14px; font-size: 13px; cursor: pointer; }
  .btn-control:hover { background: var(--brand); color: #10080a; }

  .filters { display: grid; gap: 8px; margin-bottom: 16px; }
  .filters input[type="search"], .filters select {
    width: 100%; background: var(--page); color: var(--ink); border: 1px solid var(--hairline); padding: 8px 10px; font-size: 13px;
  }
  .filters .toggle-row { display: flex; align-items: center; gap: 8px; font-size: 13px; cursor: pointer; }
  .filters input[type="checkbox"] { accent-color: var(--brand); }

  #tooltip {
    position: fixed; pointer-events: none; z-index: 10; max-width: 380px; opacity: 0; transition: opacity 0.1s;
    background: var(--surface-2); border: 1px solid var(--hairline); padding: 9px 12px; font-size: 13px;
  }
  #tooltip .path { color: var(--ink); word-break: break-all; }
  #tooltip .sub { color: var(--muted); margin-top: 3px; display: flex; gap: 14px; }
  #tooltip .viol { color: var(--violation); }

  aside { width: 400px; flex: none; border-left: 1px solid var(--hairline); background: var(--surface); overflow-y: auto; padding: 18px 20px; }
  aside h2 { font: 400 20px/1.4 Anton, Impact, sans-serif; letter-spacing: 0.04em; text-transform: uppercase; color: var(--ink); margin-bottom: 12px; }
  aside .clean { color: var(--good); }
  aside .incomplete { color: var(--warning); }
  .rule-group { margin-bottom: 20px; }
  .rule-name { display: flex; justify-content: space-between; gap: 8px; color: var(--violation); padding-bottom: 6px; border-bottom: 1px solid var(--hairline); }
  .rule-name .count { color: var(--muted); }
  .violation-item {
    display: block; width: 100%; text-align: left; background: none; border: 0; border-left: 2px solid transparent;
    padding: 9px 10px; font-size: 13px; cursor: pointer;
  }
  .violation-item:hover { background: var(--surface-2); }
  .violation-item.active { border-left-color: var(--brand); background: #ff31521c; }
  .violation-item .file { color: var(--ink); word-break: break-all; }
  .violation-item .msg { margin-top: 2px; }
  .violation-item .detail { color: var(--muted); margin-top: 2px; word-break: break-all; }
  @media (max-width: 760px) {
    body { overflow: auto; height: auto; min-height: 100dvh; }
    header { grid-template-columns: minmax(0, 1fr); padding: 16px; }
    .health { max-height: none; }
    main { flex-direction: column; }
    #graph { flex: none; height: 62dvh; }
    .legend { left: 16px; right: 16px; }
    aside { width: 100%; border-left: 0; border-top: 1px solid var(--hairline); padding: 16px; }
  }
  @media (prefers-reduced-motion: reduce) { * { transition: none !important; } }`;
