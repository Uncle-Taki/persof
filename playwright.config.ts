import { defineConfig } from "@playwright/test";
import { existsSync } from "node:fs";

const port = process.env.PLAYWRIGHT_PORT || 3005;
const chromePath =
  process.env.CHROMIUM_PATH ||
  (existsSync("/usr/bin/google-chrome")
    ? "/usr/bin/google-chrome"
    : existsSync("/usr/bin/chromium")
      ? "/usr/bin/chromium"
      : undefined);

export default defineConfig({
  testDir: "./tests",
  workers: 1,
  timeout: 45000,
  use: {
    baseURL: `http://127.0.0.1:${port}`,
    locale: "en-US",
    trace: "retain-on-failure",
    launchOptions: chromePath ? { executablePath: chromePath } : {},
  },
  webServer: {
    command: `API_PROXY_TARGET=http://127.0.0.1:3000 npm run dev -- --host 127.0.0.1 --port ${port}`,
    url: `http://127.0.0.1:${port}`,
    reuseExistingServer: !process.env.CI,
  },
  reporter: [["list"], ["html", { open: "never" }]],
});
