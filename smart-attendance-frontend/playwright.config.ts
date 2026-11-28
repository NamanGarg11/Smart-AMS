import { defineConfig } from '@playwright/test';

export default defineConfig({
  testDir: './test/browser',
  fullyParallel: false,
  workers: 1,
  timeout: 30000,
  use: { baseURL: 'http://127.0.0.1:3100', viewport: { width: 390, height: 844 }, trace: 'retain-on-failure' },
  webServer: [{
    command: 'node ../smart-attendance-backend/test/helpers/live-server.js',
    url: 'http://127.0.0.1:3101/health/ready',
    reuseExistingServer: false,
    timeout: 120000,
    gracefulShutdown: { signal: 'SIGTERM', timeout: 10000 },
  }, {
    command: 'npm run dev -- --hostname 127.0.0.1 --port 3100',
    url: 'http://127.0.0.1:3100/auth/login',
    reuseExistingServer: false,
    timeout: 120000,
    env: { API_PROXY_TARGET: 'http://127.0.0.1:3101' },
  }],
});
