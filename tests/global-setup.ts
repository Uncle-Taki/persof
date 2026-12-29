import type { FullConfig } from "@playwright/test";
import { request } from "@playwright/test";
import { mkdir } from "node:fs/promises";
import { join } from "node:path";

// The browser talks to the API only through the Vite dev proxy. Wait for both
// the direct backend and the proxied readiness endpoint, using the same
// API_PROXY_TARGET the dev server consumes. A mismatch fails the run before
// any test executes instead of surfacing as an ambiguous UI failure.
const timeoutMs = Number(process.env.E2E_HEALTH_TIMEOUT_MS || 60000);
const apiTarget = (
  process.env.API_PROXY_TARGET || "http://127.0.0.1:8080"
).replace(/\/+$/, "");
const origin = (
  process.env.E2E_ORIGIN || `http://127.0.0.1:${process.env.E2E_PORT || 3005}`
).replace(/\/+$/, "");

type Probe = { name: string; url: string };
const probes: Probe[] = [
  { name: "direct", url: `${apiTarget}/ready` },
  { name: "proxied", url: `${origin}/ready` },
];

async function probe(url: string): Promise<string> {
  try {
    const response = await fetch(url, { signal: AbortSignal.timeout(5000) });
    if (response.status !== 200) return `status ${response.status}`;
    const body = await response.text();
    return `200 ${body.slice(0, 120)}`;
  } catch (error) {
    return error instanceof Error ? error.message : String(error);
  }
}

export default async function globalSetup(_config: FullConfig) {
  const deadline = Date.now() + timeoutMs;
  const last: Record<string, string> = {};
  while (Date.now() < deadline) {
    let ready = 0;
    for (const item of probes) {
      const result = await probe(item.url);
      last[item.name] = result;
      if (result.startsWith("200 ")) ready++;
    }
    if (ready === probes.length) {
      if (process.env.PERSO_P1D_E2E === "1") {
        const stateDir = process.env.PERSO_P1D_STATE_DIR;
        if (!stateDir) throw new Error("PERSO_P1D_STATE_DIR is required");
        await mkdir(stateDir, { recursive: true });
        const accounts = [
          {
            key: "buyer-a",
            username: "p1d_buyer_a",
            password:
              process.env.PERSO_P1D_BUYER_PASSWORD ||
              "e137a566dc8d42414e50b3b5e023cb71f74266429473cc4c",
          },
          {
            key: "buyer-b",
            username: "p1d_buyer_b",
            password:
              process.env.PERSO_P1D_BUYER_PASSWORD ||
              "e137a566dc8d42414e50b3b5e023cb71f74266429473cc4c",
          },
          {
            key: "owner",
            username: process.env.PERSO_P1D_OWNER_USERNAME || "p1d_owner",
            password:
              process.env.PERSO_P1D_OWNER_PASSWORD || "p1d-owner-password-123",
          },
        ];
        for (const account of accounts) {
          const context = await request.newContext({ baseURL: origin });
          try {
            const login = await context.post("/api/v1/auth/login", {
              data: { username: account.username, password: account.password },
            });
            if (!login.ok()) {
              throw new Error(
                `P1-D ${account.key} session setup failed: HTTP ${login.status()}`,
              );
            }
            await context.storageState({
              path: join(stateDir, `${account.key}.json`),
            });
          } finally {
            await context.dispose();
          }
        }
      }
      return;
    }
    await new Promise((resolve) => setTimeout(resolve, 1000));
  }
  const detail = probes
    .map(
      (item) => `${item.name} ${item.url}: ${last[item.name] ?? "not probed"}`,
    )
    .join("; ");
  throw new Error(
    `E2E health check failed after ${timeoutMs}ms (${detail}). ` +
      `The dev proxy and checks must target the same API_PROXY_TARGET. ` +
      `See artifacts/backend.log for backend startup errors.`,
  );
}
