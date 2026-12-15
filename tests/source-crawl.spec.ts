import { test, expect, type Page } from "@playwright/test";
import type { SourceCrawl } from "../src/api/client";

const sourceID = "10000000-0000-0000-0000-000000000001";
function crawl(status: SourceCrawl["status"] = "queued"): SourceCrawl {
  return {
    id: "20000000-0000-0000-0000-000000000001", source_id: sourceID,
    workspace_id: "workspace", requested_by: "admin", status,
    start_at: "2024-01-01T20:30:00Z", end_at: "2026-11-27T21:00:00Z",
    available_at: "2026-11-27T21:00:00Z", last_error: "",
    offset_id: 100, scanned: 1234, new_count: 30, updated_count: 4,
    skipped_count: 1200, oldest_at: "2024-01-02T00:00:00Z", attempts: 0,
    created_at: "2026-11-27T21:00:00Z", updated_at: "2026-11-27T21:00:00Z",
  };
}
async function fixture(page: Page, options: {
  job?: SourceCrawl | null; language?: "fa" | "en"; buyer?: boolean; latin?: boolean;
} = {}) {
  const state = { job: options.job ?? null as SourceCrawl | null, requests: [] as string[], failNext: false, loads: 0 };
  const preferences = { language: options.language || "en", number_format: options.latin ? "latin" : "locale", default_sort: "best_offer", preferred_city: "", preferred_area: "" };
  const user = { id: "admin", username: "owner", active: true, role: options.buyer ? "buyer" : "admin", preferences };
  await page.route("**/api/v1/**", async (route) => {
    const request = route.request();
    const path = new URL(request.url()).pathname.replace("/api/v1", "");
    let data: unknown = [];
    if (path === "/session") data = { user, marketplace_access: true, demo: false, csrf_token: "test-csrf", permissions: [], outreach_enabled: false };
    else if (path === "/me") data = user;
    else if (path === "/users") data = [user];
    else if (path === "/telegram/status") data = { connected: true, mock: true };
    else if (path === "/sources") data = [{ id: sourceID, title: "History source", username: "history", telegram_peer_id: 100, source_type: "broadcast_channel", is_active: true, ingestion_status: "active", capabilities: { can_read_history: true } }];
    else if (path.endsWith("/crawls/latest")) { state.loads++; data = { job: state.job }; }
    else if (path.includes("/crawls")) {
      expect(request.headers()["x-csrf-token"]).toBe("test-csrf");
      state.requests.push(path);
      if (state.failNext) {
        state.failNext = false;
        await route.fulfill({ status: 409, json: { success: false, error: "Crawl conflict" } });
        return;
      }
      if (path.endsWith("/crawls")) {
        expect(request.postDataJSON()).toEqual({ start_date: "2024-01-02" });
        state.job = crawl();
      } else {
        const action = path.split("/").at(-1);
        if (!state.job) throw new Error("Missing crawl fixture");
        state.job = { ...state.job, status: action === "pause" ? "paused" : action === "cancel" ? "cancelled" : "queued" };
      }
      data = state.job;
    }
    await route.fulfill({ status: request.method() === "POST" && path.endsWith("/crawls") ? 202 : 200, json: { success: true, data } });
  });
  await page.goto("/#tab=sources");
  await expect(page.getByRole("heading", { name: "History source" })).toBeVisible();
  return state;
}

test.describe("Source history crawl", () => {
  test.use({ timezoneId: "Pacific/Honolulu" });
  test("starts with Tehran dates, persists progress and controls the original crawl", async ({ page }) => {
    await page.clock.setFixedTime(new Date("2026-11-27T21:00:00Z"));
    const state = await fixture(page);
    const panel = page.getByRole("region", { name: "History crawl", exact: true });
    const opener = panel.getByRole("button", { name: "Crawl history", exact: true });
    await opener.click();
    let dialog = page.getByRole("dialog", { name: "Crawl history", exact: true });
    const input = dialog.getByLabel("Gregorian start date (YYYY-MM-DD)");
    await expect(input).toHaveAttribute("max", "2026-11-28");
    await input.fill("2026-11-29");
    await expect(dialog.getByRole("button", { name: "Start crawl", exact: true })).toBeDisabled();
    await page.keyboard.press("Escape");
    await expect(opener).toBeFocused();
    await opener.click();
    dialog = page.getByRole("dialog", { name: "Crawl history", exact: true });
    await dialog.getByLabel("Gregorian start date (YYYY-MM-DD)").fill("2024-01-02");
    await expect(dialog).toContainText("2 Jan 2024");
    await expect(dialog).toContainText("Asia/Tehran");
    await dialog.getByRole("button", { name: "Start crawl", exact: true }).click();
    await expect(dialog).not.toBeVisible();
    await expect(panel).toContainText("Queued");
    await expect(panel).toContainText("1,234");
    await expect(panel).toContainText("28 Nov 2026, 00:30");
    await panel.getByRole("button", { name: "Pause crawl", exact: true }).click();
    await expect(panel).toContainText("Paused");
    await page.reload();
    await expect(panel).toContainText("Paused");
    await panel.getByRole("button", { name: "Resume crawl", exact: true }).click();
    await expect(panel).toContainText("Queued");
    await panel.getByRole("button", { name: "Cancel crawl", exact: true }).click();
    await expect(panel).toContainText("Cancelled");
    await expect(panel.getByRole("button", { name: "Crawl history", exact: true })).toBeEnabled();
    expect(state.requests.map((p) => p.split("/").at(-1))).toEqual(["crawls", "pause", "resume", "cancel"]);
  });

  test("retries failed work and refreshes a conflicting job without losing recovery controls", async ({ page }) => {
    const state = await fixture(page, { job: crawl("failed") });
    const panel = page.getByRole("region", { name: "History crawl", exact: true });
    await expect(panel).toContainText("saved checkpoint");
    state.failNext = true;
    await panel.getByRole("button", { name: "Retry crawl", exact: true }).click();
    await expect(panel.getByRole("alert")).toContainText("Check the refreshed status");
    await expect(panel.getByRole("button", { name: "Retry crawl", exact: true })).toBeEnabled();
    await panel.getByRole("button", { name: "Retry crawl", exact: true }).click();
    await expect(panel).toContainText("Queued");
    expect(state.job?.start_at).toBe(crawl().start_at);
    expect(state.job?.end_at).toBe(crawl().end_at);
  });

  test("polls active work only while Sources is visible", async ({ page }) => {
    const state = await fixture(page, { job: crawl("running") });
    const before = state.loads;
    state.job = crawl("completed");
    await expect(page.getByRole("region", { name: "History crawl" })).toContainText("Collection complete", { timeout: 8000 });
    expect(state.loads).toBeGreaterThan(before);
    await page.getByTestId("workspace-tab-interests").click();
    const stopped = state.loads;
    await page.waitForTimeout(5200);
    expect(state.loads).toBe(stopped);
  });

  test("Persian progress respects number preferences and fits a narrow screen", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await fixture(page, { job: crawl("paused"), language: "fa", latin: true });
    const panel = page.getByRole("region", { name: "دریافت پیام‌های گذشته", exact: true });
    await expect(page.locator("html")).toHaveAttribute("dir", "rtl");
    await expect(panel).toContainText("1,234");
    await expect(panel.getByRole("button", { name: "ادامهٔ دریافت", exact: true })).toBeEnabled();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    await page.screenshot({ path: "test-results/source-crawl-mobile-fa.png", fullPage: true });
  });

  test("buyers have no history controls or crawl requests", async ({ page }) => {
    const state = await fixture(page, { buyer: true });
    await expect(page.getByRole("region", { name: "History crawl" })).toHaveCount(0);
    expect(state.loads).toBe(0);
    expect(state.requests).toEqual([]);
  });
});
