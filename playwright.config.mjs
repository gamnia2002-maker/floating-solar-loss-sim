import { defineConfig } from '@playwright/test';

// SwiftShader 以 CPU 算圖，每秒只有幾張。GitHub Actions 的核心數比開發機少，等待上限放寬為兩倍
// 只影響最長等多久，條件成立就立即往下，斷言內容與本機相同。測試檔內的個別逾時由 e2e.spec.mjs 的 wait() 套用同一倍率
const SLOW = process.env.CI ? 2 : 1;

export default defineConfig({
  testDir: './tests',
  testMatch: 'e2e.spec.mjs',
  timeout: 300000 * SLOW,
  expect: { timeout: 60000 * SLOW },
  workers: 1,
  retries: 0,
  forbidOnly: !!process.env.CI,
  reporter: process.env.CI ? [['list'], ['html', { open: 'never' }]] : 'list',
  use: {
    browserName: 'chromium',
    headless: true,
    screenshot: 'only-on-failure',
    launchOptions: { args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-webgl', '--ignore-gpu-blocklist', '--disable-dev-shm-usage'] },
  },
});
