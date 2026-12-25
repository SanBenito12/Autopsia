/** Hoja de estilos del reporte: va incrustada para que el archivo funcione sin conexión. */
export const STYLES = `  :root {
    color-scheme: dark;
    --page: #0d0d0d;
    --surface: #1a1a19;
    --surface-2: #222220;
    --ink: #ffffff;
    --ink-2: #c3c2b7;
    --muted: #898781;
    --hairline: rgba(255, 255, 255, 0.10);
    --edge: #4a4a46;
    --violation: #e34948;
    --good: #0ca30c;
    --warning: #fab219;
    --critical: #d03b3b;
  }
  * { margin: 0; padding: 0; box-sizing: border-box; }
  html, body { height: 100%; }
  body {
    background: var(--page);
    color: var(--ink-2);
    font: 14px/1.45 system-ui, -apple-system, "Segoe UI", sans-serif;
    display: flex;
    flex-direction: column;
    overflow: hidden;
  }

  header {
    display: flex;
    align-items: center;
    gap: 32px;
    padding: 14px 20px;
    border-bottom: 1px solid var(--hairline);
    background: var(--surface);
    flex-wrap: wrap;
  }
  header h1 { font-size: 16px; color: var(--ink); font-weight: 650; white-space: nowrap; }
  header .meta { color: var(--muted); font-size: 12px; }
  .readiness-bar { display: flex; gap: 6px; flex-wrap: wrap; margin-top: 6px; }
  .r-pill {
    display: inline-flex; align-items: center; gap: 5px;
    font-size: 11px; padding: 2px 8px; border-radius: 5px;
    background: var(--surface-2); border: 1px solid var(--hairline); color: var(--ink-2);
  }
  .r-pill i { width: 6px; height: 6px; border-radius: 50%; display: inline-block; }
  .health { display: flex; gap: 20px; flex-wrap: wrap; margin-left: auto; }
  .health .item { min-width: 130px; }
  .health .label {
    display: flex; justify-content: space-between; gap: 8px;
    font-size: 11px; color: var(--ink-2); margin-bottom: 3px;
  }
  .health .label .pct { color: var(--muted); font-variant-numeric: tabular-nums; }
  .health .bar { height: 5px; border-radius: 3px; background: var(--surface-2); overflow: hidden; }
  .health .bar span { display: block; height: 100%; border-radius: 3px; }

  main { flex: 1; display: flex; min-height: 0; }
  #graph { flex: 1; position: relative; }
  #graph svg { display: block; width: 100%; height: 100%; cursor: grab; }
  #graph svg:active { cursor: grabbing; }

  .legend {
    position: absolute; top: 12px; left: 12px;
    background: color-mix(in srgb, var(--surface) 88%, transparent);
    border: 1px solid var(--hairline);
    border-radius: 8px;
    padding: 10px 12px;
    font-size: 12px;
    display: grid; gap: 6px;
  }
  .legend .row { display: flex; align-items: center; gap: 8px; }
  .legend .dot { width: 10px; height: 10px; border-radius: 50%; flex: none; }
  .legend .line { width: 16px; height: 0; border-top: 2.5px solid var(--violation); flex: none; }

  .graph-controls {
    position: absolute; top: 12px; right: 12px;
    display: flex; gap: 8px;
  }
  .btn-control {
    background: color-mix(in srgb, var(--surface) 88%, transparent);
    color: var(--ink-2);
    border: 1px solid var(--hairline);
    border-radius: 6px;
    padding: 6px 10px;
    font-size: 12px;
    cursor: pointer;
  }
  .btn-control:hover { background: var(--surface-2); color: var(--ink); }

  .filters {
    display: flex;
    flex-direction: column;
    gap: 8px;
    margin-bottom: 14px;
    padding-bottom: 12px;
    border-bottom: 1px solid var(--hairline);
  }
  .filters input[type="search"], .filters select {
    width: 100%;
    background: var(--surface-2);
    color: var(--ink);
    border: 1px solid var(--hairline);
    border-radius: 6px;
    padding: 6px 9px;
    font-size: 12px;
    outline: none;
  }
  .filters input[type="search"]:focus, .filters select:focus {
    border-color: var(--ink-2);
  }
  .filters .toggle-row {
    display: flex;
    align-items: center;
    gap: 7px;
    font-size: 12px;
    color: var(--ink-2);
    cursor: pointer;
    user-select: none;
  }

  #tooltip {
    position: fixed;
    pointer-events: none;
    background: var(--surface-2);
    border: 1px solid var(--hairline);
    border-radius: 6px;
    padding: 8px 10px;
    font-size: 12px;
    max-width: 340px;
    opacity: 0;
    transition: opacity 0.1s;
    z-index: 10;
  }
  #tooltip .path { color: var(--ink); font-weight: 600; word-break: break-all; }
  #tooltip .sub { color: var(--muted); margin-top: 3px; display: flex; gap: 10px; }
  #tooltip .viol { color: var(--violation); }

  aside {
    width: 340px;
    flex: none;
    border-left: 1px solid var(--hairline);
    background: var(--surface);
    overflow-y: auto;
    padding: 14px;
  }
  aside h2 {
    font-size: 12px; font-weight: 650; color: var(--ink);
    text-transform: uppercase; letter-spacing: 0.06em;
    margin-bottom: 10px;
  }
  aside .clean { color: var(--good); font-size: 13px; }
  aside .incomplete { color: var(--warning); font-size: 13px; }
  .rule-group { margin-bottom: 16px; }
  .rule-group .rule-name {
    display: flex; align-items: center; gap: 8px;
    font-size: 12px; font-weight: 650; color: var(--violation);
    margin-bottom: 6px;
  }
  .rule-group .count {
    background: var(--surface-2); color: var(--ink-2);
    border-radius: 10px; padding: 0 7px; font-size: 11px; font-weight: 500;
  }
  .violation-item {
    border: 1px solid var(--hairline);
    border-radius: 6px;
    padding: 8px 10px;
    margin-bottom: 6px;
    cursor: pointer;
    font-size: 12px;
  }
  .violation-item:hover { background: var(--surface-2); }
  .violation-item.active { border-color: var(--violation); background: var(--surface-2); }
  .violation-item .file { color: var(--ink); word-break: break-all; }
  .violation-item .msg { color: var(--ink-2); margin-top: 2px; }
  .violation-item .detail { color: var(--muted); margin-top: 2px; word-break: break-all; }
  @media (max-width: 640px) {
    body { overflow: auto; height: auto; min-height: 100dvh; }
    main { flex-direction: column; min-height: 80dvh; }
    #graph { min-height: 45dvh; }
    aside { width: 100%; max-height: none; border-left: 0; border-top: 1px solid var(--hairline); }
    header { gap: 16px; padding: 14px; }
    .meta { overflow-wrap: anywhere; }
  }`;
