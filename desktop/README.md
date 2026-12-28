# Autopsia Desktop (macOS and Linux)

Native-feeling desktop app for Autopsia. It runs the same engine as the CLI (`../src`) in a background process, so results match `npx github:SanBenito12/Autopsia scan`.

This folder is **not** part of the `autopsia` npm package (the root `package.json` only publishes `dist/` and the READMEs).

## Develop

```bash
cd desktop
npm install
npm run dev            # electron-vite with hot reload
npx electron . ../fixtures/sample-app   # after `npm run build`, open a folder directly
npm test               # build, then drive the real app without showing a window
```

On Ubuntu 24.04 and later, Electron needs `npm run dev -- --noSandbox` (or `npx electron --no-sandbox .`) while developing. The packaged app does not.

`e2e/` opens made-up projects and checks the main flows, the keyboard, WCAG 2.2 AA (contrast included) in light and dark, and that nothing overflows at 960 × 620, 1440 × 900 and 200 % zoom.

## Package

```bash
npm run dist:mac       # on a Mac: release/Autopsia-<version>-arm64.dmg and release/Autopsia-<version>.dmg (Intel)
npm run dist:linux     # on Linux: release/Autopsia-<version>.AppImage
```

macOS builds are not signed by Apple: the first time, open the app once, then go to System Settings → Privacy & Security → Open Anyway.

## Layout

- `src/main` — window, native menu, IPC, recent projects, project files
- `src/main/engine/` — utility process that runs the scan, the full check, the release comparison and the settings via `../src/api.ts`
- `src/preload` — typed `window.autopsia` bridge
- `src/renderer` — React UI: `views/` has one file per screen (summary, findings, release, map, settings), `styles/` one sheet per screen over the tokens in `base.css`; only `platform/` touches the preload bridge and browser storage
