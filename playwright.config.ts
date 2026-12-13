import { defineConfig } from '@playwright/test';
import { existsSync, readFileSync } from 'node:fs';
const localTools = existsSync('.local/toolchain.json')
  ? JSON.parse(readFileSync('.local/toolchain.json', 'utf8'))
  : {};
export default defineConfig({
  testDir: './e2e',
  timeout: 45000,
  fullyParallel: false,
  use: {
    baseURL: 'http://127.0.0.1:5187',
    viewport: { width: 1480, height: 1050 },
    launchOptions: {
      executablePath: process.env.BENCHRESCUE_CHROMIUM || localTools.chromium,
      args: ['--no-sandbox'],
    },
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
  },
  webServer: { command: 'npm run dev', url: 'http://127.0.0.1:5187', reuseExistingServer: !process.env.CI },
});
