import { test, expect, type Page } from "@playwright/test";
import { ApiError } from "../src/api/client";
import { translateError } from "../src/live/translations";
import { validPasswordLength } from "../src/live/password";

test("error copy distinguishes permissions, login limits, and unknown failures", () => {
  expect(translateError(new ApiError("Access denied", 403), true)).toContain("اجازهٔ دسترسی");
  expect(translateError(new ApiError("Too many login attempts; retry later", 429), true)).toContain("تعداد درخواست‌ها");
  expect(translateError(new Error("Failed to persist private database details"), true)).not.toMatch(/اینترنت|private|database|ارتباط/);
  expect(translateError(new ApiError("Invalid username or password", 401), true)).toContain("نام کاربری یا رمز عبور");
  expect(translateError(new ApiError("Keep at least one active super_admin", 409), true)).toContain("یک مدیر ارشد");
  expect(translateError(new Error("Request timed out"), true)).toContain("پیش از تکرار، وضعیت را بررسی کنید");
  expect(translateError(new ApiError("Access denied", 403), false)).toBe("Access denied");
});

test("password limits count Persian and emoji characters rather than bytes", () => {
  for (const character of ["a", "ا", "🔑"]) {
    expect(validPasswordLength(character.repeat(7))).toBe(false);
    expect(validPasswordLength(character.repeat(8))).toBe(true);
    expect(validPasswordLength(character.repeat(64))).toBe(true);
    expect(validPasswordLength(character.repeat(65))).toBe(false);
  }
});

async function workspace(page: Page, options: { admin?: boolean; offers?: boolean; productError?: boolean; disconnected?: boolean; language?: "fa" | "en" } = {}) {
  const product = { id: "p1", name: "محصول نمونه", brand: "Example", model: "Model-1", category: "medical_consumables", unit: "عدد", pack_size: 10 };
  const rows = [
    { id: "o1", price_amount: 100_000, price_currency: "IRR_RIAL", price_basis: "unknown", branded: true, branded_known: false },
    { id: "o2", price_amount: 20_000, price_currency: "IRR_TOMAN", price_basis: "box", pack_size: 10, branded: true, branded_known: true },
  ].map((fields) => ({
    offer: { ...fields, product_id: "p1", product, source_message_id: "-1000000000001_1", condition: "new", quantity: 1, price_confidence: 0.8, created_at: "2026-11-19T00:00:00Z" },
    score_breakdown: { final_score: 85, explanation: "امتیاز تطبیق نمونه" },
  }));
  await page.route("**/api/v1/**", async (route) => {
    const path = new URL(route.request().url()).pathname;
    if (path === "/api/v1/products" && options.productError) {
      await route.fulfill({ status: 503, json: { success: false, error: "Failed to list products" } });
      return;
    }
    let data: unknown = [];
    if (path === "/api/v1/session") data = {
      user: { id: "u1", username: "test_owner", full_name: "حساب نمونه", role: options.admin ? "super_admin" : "buyer", active: true,
        preferences: { language: options.language || "fa", default_sort: "best_offer", number_format: "latin", preferred_city: "", preferred_area: "" } },
      marketplace_access: true, outreach_enabled: false, demo: false,
    };
    else if (path === "/api/v1/products") data = [product];
    else if (path === "/api/v1/offers") data = options.offers ? rows : [];
    else if (path === "/api/v1/telegram/status") data = { connected: !options.disconnected, mock: false, authorization_required: false };
    await route.fulfill({ json: { success: true, data, meta: { total: Array.isArray(data) ? data.length : 1, limit: 20, offset: 0 } } });
  });
}

test("login rate limits explain recovery without claiming the server is offline", async ({ page }) => {
  await page.route("**/api/v1/**", (route) => route.fulfill({
    status: route.request().url().includes("/auth/login") ? 429 : 401,
    json: { success: false, error: route.request().url().includes("/auth/login") ? "Too many login attempts; retry later" : "Sign in required" },
  }));
  await page.goto("/");
  await page.getByLabel("نام کاربری", { exact: true }).fill("test");
  await page.getByLabel("رمز عبور", { exact: true }).fill("test-password");
  await page.getByRole("button", { name: "ورود", exact: true }).click();
  await expect(page.getByRole("alert")).toContainText("تعداد درخواست‌ها زیاد است");
  await expect(page.getByRole("alert")).not.toContainText("ارتباط با سرور");
});

test("buyers with no sources get assignment guidance, not an add-source instruction", async ({ page }) => {
  await workspace(page);
  await page.goto("/");
  await page.getByTestId("workspace-tab-sources").click();
  await expect(page.getByRole("heading", { name: "هنوز منبعی به حساب شما اختصاص داده نشده است" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "اولین منبع را اضافه کنید" })).toHaveCount(0);
  await expect(page.locator(".live-empty")).toContainText("مدیر سامانه");
});

test("purchase request preview is reachable from the normal Persian workspace on mobile", async ({ page }) => {
  await workspace(page);
  const requirementID = "00000000-0000-4000-8000-000000000021";
  const preview = { requirement_id: requirementID, version: 1, raw_text: "۲۰ بسته دستکش متوسط تا هفته آینده در تهران", product_id: "p1", product_candidates: [{ product_id: "p1", name: "محصول نمونه", confidence: 1, reason: "catalog match" }], quantity: 20, unit: "pack", digest: "request-v1-digest", status: "draft", clarifications: [] };
  const requirement = { id: requirementID, status: "draft", current_version: 1, current: preview, created_at: "2026-12-17T00:00:00Z", updated_at: "2026-12-17T00:00:00Z" };
  await page.route("**/api/v1/requirements/preview", (route) => route.fulfill({ json: { success: true, data: { requirement, preview } } }));
  await page.route(`**/api/v1/requirements/${requirementID}/confirm`, (route) => route.fulfill({ json: { success: true, data: { ...requirement, status: "confirmed", confirmed_version: 1, current: { ...preview, status: "confirmed" } } } }));
  await page.route(`**/api/v1/requirements/${requirementID}/shortlist`, (route) => route.fulfill({ json: { success: true, data: { id: "run-1", requirement_id: requirementID, requirement_version: 1, abstained: false, reason: "comparable offers", uncertainty: "small sample", items: [{ offer_id: "offer-1", seller_id: 81001, rank: 1, rationale: "lowest comparable unit price", evidence: { source_message_id: "source-10", revision_at: "2026-12-16T00:00:00Z", content_hash: "hash-1", seller_city: "تهران" } }], alternatives: [{ key: "unit|toman|single", sample_size: 2, priced_size: 2, median_toman: 120000, reason: "selected comparable cohort" }] } } }));
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/");
  await page.locator(".live-bottom-nav").getByRole("button", { name: "درخواست خرید", exact: true }).click();
  await expect(page.locator("h1", { hasText: "درخواست خرید" })).toBeVisible();
  const requestInput = page.getByLabel("نیاز خود را به فارسی بنویسید", { exact: true });
  await expect(requestInput).toBeVisible();
  await expect(page.getByText("خرید و تعهد مالی از این صفحه انجام نمی‌شود.", { exact: false })).toBeVisible();
  await requestInput.fill("۲۰ بسته دستکش متوسط تا هفته آینده در تهران");
  await page.getByRole("button", { name: "پیش‌نمایش درخواست", exact: true }).click();
  await expect(page.getByText("پیش‌نمایش نسخه", { exact: false })).toBeVisible();
  await page.getByRole("button", { name: "تأیید همین نسخه", exact: true }).click();
  await page.getByRole("button", { name: "مقایسهٔ پیشنهادها", exact: true }).click();
  await expect(page.getByText("lowest comparable unit price")).toBeVisible();
  await expect(page.getByText("source-10", { exact: false })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});

test("operator cancellation stays distinct from seller decline and uncertain delivery has no resend", async ({ page }) => {
  await workspace(page);
  const cancelled = { id: "cancelled-thread", product_id: "p1", seller_id: 81001, state: "CANCELLED", updated_at: "2026-12-17T00:00:00Z", missing_fields: [] };
  const uncertain = { id: "uncertain-thread", product_id: "p1", seller_id: 81002, state: "WAITING_FOR_REPLY", updated_at: "2026-12-17T00:00:00Z", missing_fields: [] };
  await page.route("**/api/v1/conversations?**", (route) => route.fulfill({ json: { success: true, data: [cancelled, uncertain], meta: { total: 2, limit: 20, offset: 0 } } }));
  await page.route("**/api/v1/conversations/cancelled-thread", (route) => route.fulfill({ json: { success: true, data: { conversation: cancelled, messages: [] } } }));
  await page.route("**/api/v1/conversations/uncertain-thread", (route) => route.fulfill({ json: { success: true, data: { conversation: uncertain, messages: [{ id: "m1", sender: "assistant", text: "synthetic prompt", sent_at: "2026-12-17T00:00:00Z", delivered: false, status: "uncertain", last_error: "Delivery outcome requires review" }] } } }));
  await page.goto("/");
  await page.getByTestId("workspace-tab-conversations").click();
  const cancelledRow = page.locator(".live-conversation-row").filter({ hasText: "لغوشده توسط اپراتور" });
  await expect(cancelledRow).toBeVisible();
  await expect(cancelledRow).not.toContainText("ردشده");
  await cancelledRow.click();
  await expect(page.locator(".live-thread > .live-pill")).toContainText("لغوشده توسط اپراتور");
  await expect(page.getByRole("button", { name: /بستن گفت‌وگو/ })).toHaveCount(0);
  await page.getByRole("button", { name: "همه گفت‌وگوها", exact: true }).click();
  await page.locator(".live-conversation-row").nth(1).click();
  await expect(page.getByText("خطا در ارسال پیام به تلگرام", { exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: "بررسی مجدد", exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: /ارسال مجدد|Resend|تکرار ارسال/ })).toHaveCount(0);
});

test("filtered offers are distinguished from first-use empty state", async ({ page }) => {
  await workspace(page);
  await page.goto("/#tab=offers&category=medical_consumables");
  await expect(page.locator(".live-empty")).toContainText("پیشنهادی پیدا نشد");
  await page.getByRole("button", { name: "پاک کردن فیلترها", exact: true }).click();
  await expect(page.locator(".live-empty")).toContainText("هنوز پیشنهادی نیست");
});

test("catalog failures are not shown as an empty catalog", async ({ page }) => {
  await workspace(page, { productError: true });
  await page.goto("/#tab=interests");
  await expect(page.getByRole("alert")).toBeVisible();
  await expect(page.locator(".live-empty")).toHaveCount(0);
});

test("comparison preserves currency and distinguishes seller claims from verification", async ({ page }, testInfo) => {
  await workspace(page, { offers: true });
  await page.goto("/");
  await page.getByRole("button", { name: "مقایسه", exact: true }).first().click();
  const modal = page.getByRole("dialog", { name: /مقایسه/ });
  await expect(modal).toBeVisible();
  expect(await page.evaluate(() => !!document.activeElement?.closest("dialog"))).toBe(true);
  const firstColumn = modal.locator("tbody tr").nth(1).locator("td").first();
  await expect(firstColumn).toContainText("100,000 ریال");
  await expect(firstColumn).not.toContainText("قیمت تقریبی هر واحد");
  await expect(modal).toContainText("وضعیت برند اعلام نشده");
  await expect(modal).toContainText("برنددار، به گفتهٔ فروشنده");
  await expect(modal).not.toContainText("اصالت تأیید شده");
  await expect(modal.locator("thead th").nth(1)).toContainText("پیشنهاد 1");
  await page.screenshot({ path: testInfo.outputPath("comparison-desktop.png"), fullPage: true });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.screenshot({ path: testInfo.outputPath("comparison-mobile.png"), fullPage: true });
  await page.evaluate(() => document.documentElement.dataset.theme = "dark");
  await page.screenshot({ path: testInfo.outputPath("comparison-dark-mobile.png"), fullPage: true });
  await page.keyboard.press("Escape");
  await expect(modal).toHaveCount(0);
  await expect(page.getByRole("button", {name: "مقایسه", exact: true}).first()).toBeFocused();
});

test("catalog fields have persistent labels and account names are directionally isolated", async ({ page }, testInfo) => {
  await workspace(page, { admin: true });
  await page.goto("/#tab=interests");
  await page.getByRole("button", { name: "افزودن محصول", exact: true }).click();
  await page.getByRole("button", { name: "محصول جدید", exact: true }).click();
  for (const label of ["نام محصول", "دسته‌بندی", "واحد بسته‌بندی", "تعداد در هر بسته"]) {
    await expect(page.locator(".live-input-action label").filter({ hasText: label })).toBeVisible();
  }
  await page.setViewportSize({width:390,height:844});
  await page.screenshot({path:testInfo.outputPath("create-product-mobile.png"),fullPage:true});
  await page.getByRole("dialog").getByRole("button", { name: "Close / بستن" }).click();
  await page.setViewportSize({width:1280,height:900});
  await page.getByTestId("workspace-tab-settings").click();
  await expect(page.locator('.live-account bdi[dir="ltr"]').first()).toHaveText("test_owner");
  await expect(page.getByText("۸ تا ۶۴ کاراکتر", { exact: true })).toBeVisible();
  await expect(page.getByText("UTF-8", {exact: false})).toHaveCount(0);
});


test("minimal login keeps display tools above the form", async ({ page }, testInfo) => {
  await page.route("**/api/v1/**", route => route.fulfill({status: 401, json: {success: false, error: "Sign in required"}}));
  await page.setViewportSize({width: 390, height: 844});
  await page.goto("/");
  await expect(page.getByRole("heading", {name: "تلگرام تو، به سبک تو"})).toBeVisible();
  await expect(page.getByRole("heading", {name: "ورود به فضای کاربری"})).toBeVisible();
  await expect(page.locator(".persop-logo__wordmark")).toHaveCount(0);
  await expect(page.getByRole("link", {name: "پیش‌نمایش", exact: true})).toHaveAttribute("href", "?mode=demo");
  const tools = await page.locator(".live-login-tools").boundingBox();
  const form = await page.locator(".live-login-form").boundingBox();
  expect(tools!.y + tools!.height).toBeLessThan(form!.y);
  for (const mode of ["light", "dark"]) {
    await page.evaluate(mode => document.documentElement.dataset.theme = mode, mode);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    await page.screenshot({path: testInfo.outputPath(`login-${mode}.png`), fullPage: true});
  }
  await page.getByRole("button", {name: "English", exact: true}).click();
  await expect(page.getByRole("button", {name: "Log in", exact: true})).toBeVisible();
  await expect(page.getByRole("link", {name: "Preview", exact: true})).toBeVisible();
});

test("workspace pages use the selected short names at desktop and mobile widths", async ({page}, testInfo) => {
  await workspace(page, {admin: true, offers: true});
  await page.goto("/");
  await expect(page.getByTestId("workspace-tab-interests")).toHaveAccessibleName("نشان‌ها");
  await expect(page.getByTestId("workspace-tab-sources")).toHaveAccessibleName("منابع");
  for (const width of [1440, 390]) {
    await page.setViewportSize({width, height: 900});
    for (const tab of ["offers", "interests", "sources", "conversations", "settings"]) {
      await page.locator(width < 600 ? ".live-bottom-nav" : ".live-sidebar").getByRole("button").nth(["offers", "interests", "sources", "conversations", "settings"].indexOf(tab)).click();
      await expect(page.locator(".live-page-heading h1")).toBeVisible();
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
      await page.screenshot({path: testInfo.outputPath(`${tab}-${width}.png`), fullPage: true});
    }
  }
});


test("connection warning and password rules use short familiar labels", async ({page}, testInfo) => {
  await workspace(page, {admin: true, disconnected: true});
  await page.goto("/#tab=settings");
  await expect(page.locator(".live-status")).toHaveText("اتصال تلگرام");
  await expect(page.locator(".live-status")).toHaveClass(/is-warning/);
  await expect(page.locator(".live-status")).toHaveAccessibleName("اتصال تلگرام؛ نیاز به بررسی");
  await expect(page.getByText("مدیر، حساب‌های خریدار", {exact: false})).toHaveCount(0);
  const password = page.getByLabel("رمز عبور جدید", {exact: true});
  await password.fill("ا".repeat(7));
  expect(await password.evaluate((input: HTMLInputElement) => input.validationMessage)).toBe("۸ تا ۶۴ کاراکتر");
  await password.fill("ا".repeat(40));
  expect(await password.evaluate((input: HTMLInputElement) => input.checkValidity())).toBe(true);
  await password.fill("");
  await page.setViewportSize({width:390,height:844});
  await page.screenshot({path:testInfo.outputPath("settings-minimal.png"), fullPage:true});
});


test("bookmarks use a product picker, one search border, and confirmed admin deletion", async ({page}, testInfo) => {
  await workspace(page, {admin: true});
  const product = {id: "p1", name: "ویاس", category: "medical_consumables", unit: "قوطی", pack_size: 30};
  let saved = false, deleted = false, failDelete = true;
  await page.route("**/api/v1/products*", route => route.fulfill({json: {success: true, data: deleted ? [] : [product], meta: {total: deleted ? 0 : 1, limit: 20, offset: 0}}}));
  await page.route("**/api/v1/products/p1", route => {
    expect(route.request().method()).toBe("DELETE");
    if (failDelete) return route.fulfill({status:503,json:{success:false,error:"Failed to delete product"}});
    deleted = true; saved = false;
    return route.fulfill({status: 204});
  });
  await page.route("**/api/v1/interests*", route => {
    if (route.request().method() === "POST") saved = true;
    return route.fulfill({json: {success: true, data: saved ? [{id:"i1", product_id:"p1", product}] : []}});
  });
  await page.setViewportSize({width:390, height:844});
  await page.goto("/#tab=interests");
  await expect(page.locator(".live-catalog-card")).toHaveCount(0);
  await page.getByRole("button", {name:"افزودن محصول", exact:true}).click();
  const picker = page.getByRole("dialog", {name:"افزودن محصول", exact:true});
  await expect(picker).toBeVisible();
  for (const theme of ["light", "dark"]) {
    await page.evaluate(mode => document.documentElement.dataset.theme = mode, theme);
    expect(await picker.locator(".live-search input").evaluate(el => getComputedStyle(el).borderWidth)).toBe("0px");
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    await page.screenshot({path:testInfo.outputPath(`picker-${theme}.png`), fullPage:true});
  }
  await picker.getByRole("button", {name:"افزودن", exact:true}).click();
  await expect(picker.getByRole("button", {name:"نشان‌شده", exact:true})).toBeDisabled();
  await page.keyboard.press("Escape");
  await expect(page.locator(".live-catalog-card")).toHaveCount(1);
  await page.locator(".live-catalog-card").getByRole("button", {name:"حذف محصول", exact:true}).click();
  const confirmation = page.getByRole("dialog", {name:"حذف محصول؟", exact:true});
  await confirmation.getByRole("button", {name:"انصراف", exact:true}).click();
  expect(deleted).toBe(false);
  await page.locator(".live-catalog-card").getByRole("button", {name:"حذف محصول", exact:true}).click();
  await confirmation.getByRole("button", {name:"حذف محصول", exact:true}).click();
  await expect(confirmation.getByRole("alert")).toBeVisible();
  expect(deleted).toBe(false);
  failDelete = false;
  await confirmation.getByRole("button", {name:"حذف محصول", exact:true}).click();
  await expect(page.locator(".live-catalog-card")).toHaveCount(0);
  expect(deleted).toBe(true);
});

test("buyers cannot delete catalog products", async ({page}) => {
  await workspace(page);
  await page.goto("/#tab=interests");
  await page.getByRole("button", {name:"افزودن محصول",exact:true}).click();
  await expect(page.getByRole("button", {name:/حذف محصول/})).toHaveCount(0);
  await expect(page.getByRole("button", {name:"محصول جدید",exact:true})).toHaveCount(0);
});


test("settings share aligned edges in Persian and English", async ({page}, testInfo) => {
  for (const language of ["fa", "en"] as const) {
    await workspace(page, {admin:true, language});
    await page.goto("/#tab=settings");
    await expect(page.locator(".live-account")).toBeVisible();
    for (const width of [1920, 390]) {
      await page.setViewportSize({width,height:900});
      await page.evaluate(() => document.documentElement.dataset.theme = "dark");
      const heading = await page.locator(".live-page-heading").boundingBox();
      const account = await page.locator(".live-account").boundingBox();
      expect(Math.abs(heading!.x - account!.x)).toBeLessThan(1);
      expect(Math.abs(heading!.width - account!.width)).toBeLessThan(1);
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
      await page.screenshot({path:testInfo.outputPath(`settings-${language}-${width}.png`), fullPage:true});
    }
    await page.unroute("**/api/v1/**");
  }
});


test("offer details lazily show raw message text, edits and retry without rendering HTML", async ({page}, testInfo) => {
  await workspace(page, {offers:true});
  let requests=0, status=200;
  const text="فروش ویاس\nهر قوطی ۳۰ عدد\n<img src=x onerror=alert(1)>\n" + "https://example.test/" + "a".repeat(160);
  await page.route("**/api/v1/offers/o1/message", route => {
    requests++;
    return route.fulfill({status,json:status===200 ? {success:true,data:{text,original_text:"فروش ویاس، نسخهٔ اولیه",edited_at:"2026-11-26T01:00:00Z"}} : {success:false,error:"Source messages unavailable"}});
  });
  await page.setViewportSize({width:390,height:844});
  await page.goto("/");
  await expect(page.locator(".live-offer").first()).toBeVisible();
  expect(requests).toBe(0);
  const details=page.locator(".live-offer").first().locator(":scope > details");
  const toggle=details.locator(":scope > summary");
  await toggle.click();
  await expect(details.locator(".live-source-message-text").first()).toHaveText(text);
  await expect(details.locator(".live-source-message img")).toHaveCount(0);
  expect(await details.locator(".live-source-message-text").first().evaluate(el=>getComputedStyle(el).whiteSpace)).toBe("pre-wrap");
  await details.getByText("نسخهٔ اولیه",{exact:true}).click();
  await expect(details.locator(".live-source-message-text").last()).toHaveText("فروش ویاس، نسخهٔ اولیه");
  for (const mode of ["light","dark"]) {
    await page.evaluate(mode=>document.documentElement.dataset.theme=mode,mode);
    expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
    await page.screenshot({path:testInfo.outputPath(`raw-message-${mode}.png`),fullPage:true});
  }
  await toggle.click(); status=503;
  await toggle.click();
  await expect(details.getByRole("alert")).toContainText("دریافت متن پیام ناموفق بود.");
  status=200;
  await details.getByRole("button",{name:"تلاش مجدد",exact:true}).click();
  await expect(details.locator(".live-source-message-text").first()).toHaveText(text);
  await toggle.click(); status=410;
  await toggle.click();
  await expect(details.getByText("پیام حذف شده است.",{exact:true})).toBeVisible();
  await expect(details.locator(".live-source-message-text")).toHaveCount(0);
});
