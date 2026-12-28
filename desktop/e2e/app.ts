import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { _electron, test as base, type ElectronApplication, type Page } from '@playwright/test';

const ROOT = path.resolve(__dirname, '..');

export interface Opened {
  app: ElectronApplication;
  page: Page;
}

interface Options {
  project?: string;
  lang?: 'es' | 'en';
  /** Por omisión el recorrido se da por visto: solo una prueba lo mira. */
  withTour?: boolean;
}

interface Fixtures {
  /** Carpeta temporal de la prueba: se borra al terminar. */
  folder: string;
  open: (options?: Options) => Promise<Opened>;
}

/** Sin ventana a la vista: así corre igual en un servidor y no roba el foco. */
const FLAGS = process.platform === 'linux' ? ['--no-sandbox', '--ozone-platform=headless', '--disable-gpu', '--no-zygote'] : [];

function environment(): Record<string, string> {
  const { ELECTRON_RUN_AS_NODE: _asNode, ...rest } = process.env;
  return Object.fromEntries(Object.entries(rest).filter((entry): entry is [string, string] => entry[1] !== undefined));
}

export const test = base.extend<Fixtures>({
  folder: async ({}, use) => {
    const folder = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'autopsia-app-')));
    await use(folder);
    fs.rmSync(folder, { recursive: true, force: true, maxRetries: 3 });
  },
  open: async ({ folder }, use) => {
    const opened: ElectronApplication[] = [];
    const failures: string[] = [];
    await use(async ({ project, lang = 'es', withTour = false } = {}) => {
      const app = await _electron.launch({ args: [...FLAGS, `--user-data-dir=${path.join(folder, '.datos')}`, `--lang=${lang}`, ROOT, ...(project ? [project] : [])], env: environment() });
      opened.push(app);
      const page = await app.firstWindow();
      page.on('pageerror', (error) => failures.push(error.message));
      page.on('console', (message) => { if (message.type() === 'error') failures.push(message.text()); });
      if (!withTour) await page.evaluate(() => localStorage.setItem('tour-seen-v2', '1'));
      const other = page.locator(`.lang button[lang=${lang}][aria-pressed=false]`);
      if (await other.count() > 0) await other.click();
      return { app, page };
    });
    for (const app of opened) await app.close();
    base.expect(failures, 'la consola de la app no debe tener errores').toEqual([]);
  },
});

export const { expect } = base;

export const resize = ({ app }: Opened, width: number, height: number): Promise<void> =>
  app.evaluate(({ BrowserWindow }, size) => BrowserWindow.getAllWindows()[0].setContentSize(size.width, size.height), { width, height });

/** Responde al diálogo del sistema, que ninguna prueba puede pulsar. */
export async function answerDialog({ app }: Opened, answer: { open?: string; save?: string }): Promise<void> {
  await app.evaluate(({ dialog }, { open, save }) => {
    dialog.showOpenDialog = () => Promise.resolve({ canceled: !open, filePaths: open ? [open] : [] });
    dialog.showSaveDialog = () => Promise.resolve({ canceled: !save, filePath: save ?? '' });
  }, answer);
}

export const copied = ({ app }: Opened): Promise<string> => app.evaluate(({ clipboard }) => clipboard.readText());
