import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { defineConfig } from '@playwright/test';

// Ensure local 127.0.0.1 traffic bypasses any ambient HTTP(S)_PROXY in the environment
delete process.env.http_proxy;
delete process.env.HTTP_PROXY;
delete process.env.https_proxy;
delete process.env.HTTPS_PROXY;
process.env.NO_PROXY = '127.0.0.1,localhost';
process.env.no_proxy = '127.0.0.1,localhost';

const E2E_PORT = Number(process.env.NEXUS_E2E_PORT || 3955);
const BASE_URL = `http://127.0.0.1:${E2E_PORT}`;

if (!process.env.NEXUS_E2E_DATA_DIR) {
  process.env.NEXUS_E2E_DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'nexus-e2e-'));
}
const E2E_DATA_DIR = process.env.NEXUS_E2E_DATA_DIR;

function detectChromiumExecutable(): string | undefined {
  const candidates = [
    process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH,
    'C:\\Users\\rajan\\AppData\\Local\\ms-playwright\\chromium-1259\\chrome-win64\\chrome.exe',
    'C:\\Users\\rajan\\AppData\\Local\\ms-playwright\\chromium_headless_shell-1259\\chrome-headless-shell-win64\\chrome-headless-shell.exe',
    'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
    'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe',
  ].filter((p): p is string => Boolean(p));

  for (const p of candidates) {
    if (fs.existsSync(p)) {
      return p;
    }
  }
  return undefined;
}

const executablePath = detectChromiumExecutable();

export default defineConfig({
  testDir: './tests/e2e',
  fullyParallel: false,
  workers: 1,
  retries: 0,
  timeout: 60_000,
  expect: {
    timeout: 10_000,
  },
  reporter: [['list']],
  globalTeardown: './tests/e2e/global-teardown.ts',
  use: {
    baseURL: BASE_URL,
    trace: 'on-first-retry',
    screenshot: 'only-on-failure',
    headless: true,
    acceptDownloads: true,
    launchOptions: executablePath ? { executablePath } : {},
  },
  projects: [
    {
      name: 'chromium',
      use: executablePath
        ? { browserName: 'chromium' }
        : { browserName: 'chromium', channel: 'msedge' },
    },
  ],
  webServer: {
    command: 'node dist/server/index.js',
    url: `${BASE_URL}/api/health`,
    reuseExistingServer: false,
    timeout: 20_000,
    stdout: 'ignore',
    stderr: 'pipe',
    env: {
      ...process.env,
      PORT: String(E2E_PORT),
      NEXUS_DATA_DIR: E2E_DATA_DIR,
    },
  },
});
