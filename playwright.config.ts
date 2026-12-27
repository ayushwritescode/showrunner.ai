import { defineConfig } from "@playwright/test";
export default defineConfig({
  testDir: "tests", testMatch: "*.browser.ts", fullyParallel: true, workers: 3, timeout: 25_000, reporter: [["list"], ["json", { outputFile: "test-results/result.json" }]],
  // The browser that Windows already has. A build server sets FACTORY_BROWSER=chromium.
  use: { baseURL: "http://127.0.0.1:5191", channel: process.env.FACTORY_BROWSER ?? "msedge", viewport: { width: 1440, height: 860 }, screenshot: "only-on-failure" },
  webServer: { command: "npx vite --config tests/explorer/vite.config.ts", url: "http://127.0.0.1:5191", reuseExistingServer: false },
});
