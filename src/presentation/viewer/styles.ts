/** Hoja de estilos del reporte: va incrustada para que el archivo funcione sin conexión. Mismos colores que la app. */
export const STYLES = `  :root {
    color-scheme: light dark;
    --surface: #f8f5f1; --raised: #fffdfa; --ink: #201c1d; --ink-2: #514a4b; --muted: #696063;
    --rule: #291e221a; --rule-strong: #291e2238; --edge: #b9aeb0;
    --brand: #bd1233; --error: #b30930; --warning: #865000; --success: #08654b; --selection: #bf123314;
    --layer-1: #5a47e6; --layer-2: #0f9a94; --layer-3: #c4850f; --layer-4: #2f7be0;
    --layer-5: #5f9e1f; --layer-6: #d9681c; --layer-7: #6476a8; --layer-8: #1f9e7a; --layer-none: #a9abb8;
    --violation: var(--error); --page: var(--surface);
    --sans: 'Inter Tight', system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif;
    --mono: 'Space Mono', ui-monospace, Menlo, Consolas, monospace;
  }
  @media (prefers-color-scheme: dark) {
    :root {
      --surface: #0c0b0c; --raised: #171516; --ink: #e6e1de; --ink-2: #c9c1bf; --muted: #aaa09f;
      --rule: #eee1de1c; --rule-strong: #eee1de38; --edge: #5c5557;
      --brand: #ff3152; --error: #ff6981; --warning: #ffbf5a; --success: #6ed9b0; --selection: #ff315224;
      --layer-1: #8f80ff; --layer-2: #34c6c0; --layer-3: #f2b04f; --layer-4: #5aa2ff;
      --layer-5: #a6dc63; --layer-6: #ff9a52; --layer-7: #95a6d8; --layer-8: #6fe0bd; --layer-none: #8b8e9c;
    }
  }
  * { margin: 0; padding: 0; box-sizing: border-box; scrollbar-width: thin; scrollbar-color: var(--rule-strong) transparent; }
  html, body { height: 100%; }
  body { display: flex; flex-direction: column; overflow: hidden; background: var(--surface); color: var(--ink); font: 14px/1.5 var(--sans); }
  button, input, select { font: inherit; color: inherit; }
  button { background: none; border: 0; cursor: pointer; text-align: left; }
  [hidden] { display: none !important; }
  :focus-visible { outline: 2px solid var(--brand); outline-offset: 2px; }

  header { display: grid; grid-template-columns: minmax(0, 1fr) auto; column-gap: 32px; padding: 20px 28px 22px; border-bottom: 1px solid var(--rule); }
  .project { font-size: 18px; line-height: 1.4; font-weight: 650; overflow-wrap: anywhere; }
  .brand { grid-column: 2; grid-row: 1; display: flex; align-items: center; gap: 8px; font: 22px Anton, Impact, sans-serif; text-transform: uppercase; }
  .logo { height: 28px; }
  .verdict { grid-column: 1 / -1; font: 400 clamp(40px, 7vw, 84px)/1.22 Anton, Impact, sans-serif; text-transform: uppercase; }
  .verdict.ready { color: var(--success); }
  .verdict.not-ready { color: var(--brand); }
  .reason { grid-column: 1 / -1; max-width: 68ch; font-size: 17px; color: var(--ink-2); }
  .about { grid-column: 1 / -1; display: flex; flex-wrap: wrap; gap: 0 16px; margin-top: 6px; color: var(--muted); font-size: 12.5px; }

  main { flex: 1; display: grid; grid-template-columns: minmax(340px, 5fr) minmax(0, 7fr); min-height: 0; }
  .findings { overflow-y: auto; padding: 16px 20px 32px; border-right: 1px solid var(--rule); }
  .filters { display: flex; gap: 8px; margin-bottom: 8px; }
  .filters input { flex: 1; min-width: 0; }
  .filters select { max-width: 45%; }
  .filters input, .filters select, .graph-controls button, .graph-controls label {
    height: 32px; padding: 0 10px; border: 0; border-radius: 6px; background: var(--raised); box-shadow: inset 0 0 0 1px var(--rule-strong);
  }
  summary { display: flex; align-items: center; gap: 10px; padding: 8px; cursor: pointer; list-style: none; border-radius: 6px; }
  summary::before { content: ''; flex: none; width: 6px; height: 6px; margin: 0 3px; border: solid var(--muted); border-width: 0 1.6px 1.6px 0; transform: rotate(-45deg); }
  details[open] > summary::before { transform: rotate(45deg); }
  summary:hover { background: var(--rule); }
  .count { margin-left: auto; color: var(--muted); font-size: 12.5px; font-variant-numeric: tabular-nums; }
  .section > summary { font-weight: 650; min-height: 42px; }
  .section.blocks > summary, .section.blocks > summary .count { color: var(--error); }
  .group { margin-left: 16px; }
  .group .advice { padding: 0 8px 8px 30px; color: var(--ink-2); max-width: 68ch; }
  .place { display: grid; width: calc(100% - 22px); margin-left: 22px; padding: 6px 8px; border-radius: 6px; }
  .place:hover { background: var(--rule); }
  .place.active { background: var(--selection); box-shadow: inset 2px 0 var(--brand); }
  .place .file { font: 12px/1.5 var(--mono); overflow-wrap: anywhere; }
  .place .message { overflow-wrap: anywhere; color: var(--ink-2); }
  .place .advice { padding: 0; color: var(--muted); font-size: 12.5px; }
  .section ul { padding: 0 8px 12px 46px; }
  .section li { margin: 4px 0; }
  .section li::marker { content: '✓  '; color: var(--success); }
  table { width: calc(100% - 40px); margin: 0 8px 12px 32px; border-collapse: collapse; }
  th, td { padding: 5px 0; border-bottom: 1px solid var(--rule); text-align: right; font-weight: 400; font-variant-numeric: tabular-nums; }
  th { text-align: left; }
  thead td { color: var(--muted); font-size: 12.5px; }
  th i, .legend .dot { display: inline-block; width: 8px; height: 8px; margin-right: 8px; border-radius: 50%; }
  #no-matches { padding: 12px 8px; color: var(--ink-2); }
  #no-matches:empty { display: none; }

  #graph { position: relative; min-width: 0; overflow: hidden; background: radial-gradient(var(--rule-strong) 1px, transparent 1px) center / 22px 22px; }
  #graph svg { display: block; width: 100%; height: 100%; cursor: grab; }
  #graph svg:active { cursor: grabbing; }
  #graph text { pointer-events: none; paint-order: stroke; stroke: var(--surface); stroke-width: 4px; }
  .file-name { font: 12px var(--sans); fill: var(--ink-2); }
  .file-name.dirty { fill: var(--error); }
  .layer-name { font: 650 13px var(--sans); }
  .graph-controls { position: absolute; top: 16px; right: 20px; display: flex; gap: 8px; }
  .graph-controls label { display: flex; align-items: center; gap: 8px; }
  .graph-controls input { accent-color: var(--brand); }
  .legend { position: absolute; left: 20px; right: 20px; bottom: 16px; display: flex; flex-wrap: wrap; gap: 4px 16px; color: var(--ink-2); font-size: 12.5px; }
  .legend .line { display: inline-block; width: 18px; margin-right: 8px; vertical-align: middle; border-top: 2px dashed var(--error); }
  #tooltip { position: fixed; z-index: 10; max-width: 380px; padding: 8px 12px; border-radius: 6px; background: var(--raised); box-shadow: 0 8px 24px #0003, 0 0 0 1px var(--rule-strong); opacity: 0; pointer-events: none; }
  #tooltip .path { overflow-wrap: anywhere; }
  #tooltip .sub { display: flex; gap: 14px; margin-top: 2px; color: var(--muted); font-size: 12.5px; }
  #tooltip .viol { color: var(--error); }

  @media (max-width: 800px) {
    body { overflow: auto; height: auto; }
    header { padding: 16px; }
    main { grid-template-columns: minmax(0, 1fr); }
    .findings { overflow: visible; padding: 12px 8px; border-right: 0; }
    #graph { height: 70dvh; border-top: 1px solid var(--rule); }
  }
  @media print {
    body { display: block; overflow: visible; }
    main { display: block; }
    .findings { overflow: visible; border: 0; }
    .filters, #graph { display: none; }
  }`;
