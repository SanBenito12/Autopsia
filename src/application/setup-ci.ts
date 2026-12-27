import * as path from 'path';
import { RUN } from '../shared/i18n/command';
import { ProjectFolder } from './ports';

export const GITHUB_WORKFLOW_TEMPLATE = `name: Autopsia Architecture Check

on:
  push:
    branches: [main, master, develop]
  pull_request:
    branches: [main, master, develop]

jobs:
  architecture:
    name: Clean Architecture Guard
    runs-on: ubuntu-latest

    steps:
      - name: Checkout code
        uses: actions/checkout@v4

      - name: Set up Node.js
        uses: actions/setup-node@v4
        with:
          node-version: 22
          cache: npm

      - name: Install dependencies
        run: npm ci || npm install

      - name: Run Autopsia Architecture Check
        run: ${RUN} ci --format github --html autopsia-report.html

      - name: Upload Architecture Report
        if: always()
        uses: actions/upload-artifact@v4
        with:
          name: autopsia-architecture-report
          path: autopsia-report.html
`;

export const WORKFLOW_FILE = '.github/workflows/autopsia.yml';

export interface SetupCiResult {
  status: 'created' | 'exists' | 'preview';
  file: string;
}

/** Crea el workflow de GitHub Actions. Nunca sobrescribe uno existente salvo con force=true. */
export function setupCi(project: ProjectFolder, options: { force?: boolean; dryRun?: boolean } = {}): SetupCiResult {
  const file = path.join(project.root, WORKFLOW_FILE);
  if (options.dryRun) return { status: 'preview', file };
  if (project.exists(WORKFLOW_FILE) && !options.force) return { status: 'exists', file };
  project.writeText(WORKFLOW_FILE, GITHUB_WORKFLOW_TEMPLATE);
  return { status: 'created', file };
}
