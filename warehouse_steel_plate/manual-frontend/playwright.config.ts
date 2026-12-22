import { defineConfig } from '@playwright/test';

export default defineConfig({
  testDir: './tests/e2e', testMatch: '**/*.spec.ts', workers: 1,
  use: { baseURL: 'http://127.0.0.1:3305', viewport: { width: 1440, height: 1000 },
    channel: 'msedge', launchOptions: { args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] }, screenshot: 'only-on-failure' },
  webServer: [
    { command: 'node tests/e2e/tower-api-fixture.mjs', url: 'http://127.0.0.1:3306/health', reuseExistingServer: false },
    { command: 'node node_modules/next/dist/bin/next dev --hostname 127.0.0.1 --port 3305', url: 'http://127.0.0.1:3305/login', timeout: 120000, reuseExistingServer: false,
      env: { API_BASE_INTERNAL: 'http://127.0.0.1:3306', NEXT_DIST_DIR: '.next-e2e', NEXT_PUBLIC_WEBSOCKET_URL: 'http://127.0.0.1:3306' } },
  ],
});
