import { defineConfig } from "@playwright/test";
import { existsSync } from "node:fs";

const port = Number(process.env.E2E_PORT || 3005);
const origin = `http://127.0.0.1:${port}`;
const apiTarget = process.env.API_PROXY_TARGET || "http://127.0.0.1:8080";
const chromePath =
  process.env.CHROMIUM_PATH ||
  (existsSync("/usr/bin/google-chrome")
    ? "/usr/bin/google-chrome"
    : existsSync("/usr/bin/chromium")
      ? "/usr/bin/chromium"
      : undefined);

export default defineConfig({
  testDir: "./tests",
  globalSetup: "./tests/global-setup.ts",
  workers: 1,
  timeout: 45000,
  use: {
    baseURL: origin,
    locale: "en-US",
    trace: "retain-on-failure",
    ...(process.env.PERSO_P1D_E2E === "1" && process.env.PERSO_P1D_STATE_DIR
      ? { storageState: `${process.env.PERSO_P1D_STATE_DIR}/buyer-a.json` }
      : {}),
    launchOptions: chromePath ? { executablePath: chromePath } : {},
  },
  webServer: {
    command: "npm run dev -- --host 127.0.0.1",
    url: origin,
    reuseExistingServer: !process.env.CI,
    env: {
      ...process.env,
      E2E_PORT: String(port),
      API_PROXY_TARGET: apiTarget,
    },
  },
  reporter: [["list"], ["html", { open: "never" }]],
});
