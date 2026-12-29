import {
  test,
  expect,
  request as pwRequest,
  type APIRequestContext,
  type Browser,
  type BrowserContext,
  type Page,
} from "@playwright/test";
import { execFileSync } from "node:child_process";

// Disposable P1-D production-page fixture described in scripts/p1d_browser_fixture.sql.
// The API runs with synthetic Telegram configuration and without a worker/gateway.
const p1d = process.env.PERSO_P1D_E2E === "1";
const BASE_URL = process.env.PERSO_P1D_BASE_URL || "http://127.0.0.1:3005";
const ownerUsername = process.env.PERSO_P1D_OWNER_USERNAME || "p1d_owner";
const ownerPassword =
  process.env.PERSO_P1D_OWNER_PASSWORD || "p1d-owner-password-123";
const buyerPassword =
  process.env.PERSO_P1D_BUYER_PASSWORD ||
  "e137a566dc8d42414e50b3b5e023cb71f74266429473cc4c";
const DATABASE_URL = process.env.PERSO_P1D_DATABASE_URL || "";

const OWNER_ADMIN = "a0000000-0000-4000-8000-000000000001";
const BUYER_A = "a1111111-1111-4111-8111-111111111111";
const SOURCE_ID = "d0000000-0000-4000-8000-000000000011";
const OFFER_LOW = "10000000-0000-4000-8000-000000000011";
const OFFER_HIGH = "10000000-0000-4000-8000-000000000012";
const OFFER_OVER_CAP = "10000000-0000-4000-8000-000000000013";
const OFFER_UNKNOWN = "10000000-0000-4000-8000-000000000014";
const OFFER_MID = "10000000-0000-4000-8000-000000000015";
const OFFER_TABLET = "10000000-0000-4000-8000-000000000021";
const SELLER = {
  low: 7101,
  high: 7102,
  overCap: 7103,
  unknown: 7104,
  mid: 7105,
  tablet: 7106,
};
const MSG = {
  low: "-1000000007011_1011",
  high: "-1000000007011_1012",
  unknown: "-1000000007011_1014",
  tablet: "-1000000007011_1021",
};
const COMPLETE_PHONE =
  "خرید ۲ عدد آیفون ۱۵ پرو نو تا ۱۰۰۰۰۰۰۰۰ تومان هر عدد در تهران تا ۳ روز";
const COMPLETE_TABLET =
  "خرید ۱ عدد تبلت سامسونگ تا ۵۰۰۰۰۰۰۰ تومان هر عدد در تهران تا ۳ روز";
const INCOMPLETE_PHONE =
  "خرید آیفون ۱۵ پرو تا ۱۰۰۰۰۰۰۰۰ تومان هر عدد در تهران تا ۳ روز";

let admin: APIRequestContext;
let adminCsrf = "";
const createdConversations: string[] = [];

function psql(sql: string) {
  if (!DATABASE_URL) throw new Error("PERSO_P1D_DATABASE_URL is required");
  return execFileSync(
    "psql",
    [DATABASE_URL, "-v", "ON_ERROR_STOP=1", "-Atc", sql],
    { encoding: "utf8" },
  ).trim();
}

function isMutation(
  response: { url(): string; request(): { method(): string } },
  path: RegExp,
  method = "POST",
) {
  return (
    path.test(new URL(response.url()).pathname) &&
    response.request().method() === method
  );
}

async function signIn(page: Page, username: string, password: string) {
  await page.addInitScript(() => localStorage.setItem("perso.language", "en"));
  await page.goto("/");
  const hasSession = p1d
    ? await page.evaluate(async () =>
        (await fetch("/api/v1/session", { credentials: "same-origin" })).ok,
      )
    : false;
  if (!hasSession) {
    await page.getByLabel("Username", { exact: true }).fill(username);
    await page.getByLabel("Password", { exact: true }).fill(password);
    await page.getByRole("button", { name: "Log in", exact: true }).click();
  }
  await expect(page.locator(".live-header")).toBeVisible();
  await expect(page.getByTestId("workspace-tab-buying")).toBeVisible();
  const englishToggle = page.getByRole("button", {
    name: "Change language",
    exact: true,
  });
  if ((await englishToggle.count()) === 0) {
    await page
      .getByRole("button", { name: "تغییر زبان", exact: true })
      .click();
  }
  await expect(englishToggle).toBeVisible();
  await expect(
    page.getByRole("heading", { name: "Offers", exact: true }),
  ).toBeVisible();
}

async function secondPage(
  browser: Browser,
  account: "buyer-a" | "buyer-b" | "owner" = "buyer-a",
): Promise<{
  context: BrowserContext;
  page: Page;
}> {
  const stateDir = process.env.PERSO_P1D_STATE_DIR;
  const context = await browser.newContext({
    baseURL: BASE_URL,
    ...(p1d && stateDir
      ? { storageState: `${stateDir}/${account}.json` }
      : {}),
  });
  const page = await context.newPage();
  return { context, page };
}

async function buyerRequest(
  page: Page,
  path: string,
  method = "GET",
  data?: unknown,
) {
  return await page.evaluate(
    async ({ path, method, data }) => {
      const session = await (
        await fetch("/api/v1/session", { credentials: "same-origin" })
      ).json();
      const headers: Record<string, string> = {
        "Content-Type": "application/json",
      };
      if (method !== "GET") {
        headers["X-CSRF-Token"] = session.data.csrf_token;
      }
      const response = await fetch(`/api/v1${path}`, {
        method,
        credentials: "same-origin",
        headers,
        body: data === undefined ? undefined : JSON.stringify(data),
      });
      const text = await response.text();
      let body: unknown = null;
      try {
        body = text ? JSON.parse(text) : null;
      } catch {
        body = text;
      }
      return { status: response.status, body: body as any };
    },
    { path, method, data },
  );
}

async function adminRequest(method: string, path: string, data?: unknown) {
  const response = await admin.fetch(path, {
    method,
    headers: {
      "Content-Type": "application/json",
      ...(method === "GET" ? {} : { "X-CSRF-Token": adminCsrf }),
    },
    data: data === undefined ? undefined : JSON.stringify(data),
  });
  const text = await response.text();
  let body: unknown = null;
  try {
    body = text ? JSON.parse(text) : null;
  } catch {
    body = text;
  }
  return { status: response.status(), body: body as any };
}

async function openBuying(page: Page) {
  await page.getByTestId("workspace-tab-buying").click();
  await expect(
    page.getByRole("heading", { name: "Purchase request", exact: true }),
  ).toBeVisible();
}

async function previewText(page: Page, text: string) {
  await page
    .getByLabel("Describe what you need", { exact: true })
    .fill(text);
  const responsePromise = page.waitForResponse((response) =>
    isMutation(response, /\/api\/v1\/requirements\/preview$/),
  );
  await page
    .getByRole("button", { name: "Preview request", exact: true })
    .click();
  const response = await responsePromise;
  expect(response.status()).toBe(200);
  const body = await response.json();
  await expect(page.getByTestId("requirement-preview-card")).toBeVisible();
  return body.data;
}

async function confirmPreview(page: Page) {
  const button = page.getByTestId("confirm-requirement");
  await expect(button).toBeEnabled();
  const responsePromise = page.waitForResponse((response) =>
    isMutation(response, /\/api\/v1\/requirements\/[^/]+\/confirm$/),
  );
  await button.click();
  const response = await responsePromise;
  expect(response.status()).toBe(200);
  await expect(page.locator(".live-notice")).toContainText(
    "Request version confirmed.",
  );
  await expect(button).toBeDisabled();
  await expect(button).toContainText("This version is confirmed");
}

async function createConfirmedRequirement(page: Page, text: string) {
  await openBuying(page);
  const data = await previewText(page, text);
  const id = data.requirement.id as string;
  const version = data.preview.version as number;
  const digest = data.preview.digest as string;
  await confirmPreview(page);
  const confirmed = await buyerRequest(page, `/requirements/${id}`);
  expect(confirmed.status).toBe(200);
  expect(confirmed.body.data.confirmed_version).toBe(version);
  expect(confirmed.body.data.current.digest).toBe(digest);
  return { id, version, digest, current: confirmed.body.data.current };
}

async function buildShortlist(page: Page) {
  const responsePromise = page.waitForResponse((response) =>
    isMutation(response, /\/api\/v1\/requirements\/[^/]+\/shortlist$/),
  );
  await page.getByTestId("build-shortlist").click();
  const response = await responsePromise;
  expect(response.status()).toBe(200);
  await expect(page.locator(".live-notice")).toContainText(
    "Comparison shortlist is ready.",
  );
  await expect(page.getByTestId("shortlist-result")).toBeVisible();
  return (await response.json()).data;
}

async function openAvailability(page: Page, offerId: string) {
  const responsePromise = page.waitForResponse((response) =>
    isMutation(
      response,
      /\/api\/v1\/requirements\/[^/]+\/offers\/[^/]+\/availability$/,
    ),
  );
  await page.getByTestId(`request-availability-${offerId}`).click();
  const response = await responsePromise;
  expect(response.status()).toBe(201);
  const body = await response.json();
  const conversationId = body.data.conversation.id as string;
  createdConversations.push(conversationId);
  await expect(page.locator(".live-thread")).toBeVisible({ timeout: 15000 });
  await page.waitForFunction(() => {
    const params = new URLSearchParams(
      window.location.hash.replace(/^#/, ""),
    );
    return params.get("conversation");
  });
  const params = new URLSearchParams(
    new URL(page.url()).hash.replace(/^#/, ""),
  );
  expect(params.get("conversation")).toBe(conversationId);
  return { conversationId, question: body.data.question as string };
}

async function startAvailabilityFromRequirement(
  page: Page,
  requirementId: string,
  offerId: string,
) {
  await page.getByTestId("workspace-tab-buying").click();
  const row = page.getByTestId(`requirement-row-${requirementId}`);
  await expect(row).toBeVisible();
  const responsePromise = page.waitForResponse((response) =>
    isMutation(
      response,
      new RegExp(
        `/api/v1/requirements/${requirementId}/shortlist$`,
      ),
    ),
  );
  await row.getByRole("button", { name: "Compare", exact: true }).click();
  const response = await responsePromise;
  expect(response.status()).toBe(200);
  await expect(page.getByTestId("shortlist-result")).toBeVisible();
  return await openAvailability(page, offerId);
}

async function approveGreeting(page: Page, exactMessage: string) {
  await expect(page.getByTestId("conversation-state")).toHaveText(
    "Awaiting approval",
  );
  const card = page.getByTestId("contact-approval");
  await expect(card).toBeVisible();
  const textarea = card.locator("textarea");
  await expect(textarea).toBeEnabled();
  await expect(textarea).not.toHaveValue("");
  await textarea.fill(exactMessage);
  const responsePromise = page.waitForResponse((response) =>
    isMutation(response, /\/api\/v1\/conversations\/[^/]+\/approve$/),
  );
  await card.getByTestId("approve-contact-message").click();
  const response = await responsePromise;
  expect(response.status()).toBe(200);
  await expect(page.locator(".live-notice")).toContainText("Outreach queued.");
  await expect(page.getByTestId("conversation-state")).toHaveText(
    "Awaiting consent",
  );
  await expect(card).toHaveCount(0);
  const queued = page
    .locator('.live-message[data-delivery-status="queued"]')
    .last();
  await expect(queued).toContainText(exactMessage);
  await expect(queued.locator(".live-delivery-confirmed")).toHaveCount(0);
}

async function reloadConversation(page: Page) {
  await page.reload();
  await expect(page.locator(".live-thread")).toBeVisible({ timeout: 15000 });
}

async function conversationDetail(page: Page, conversationId: string) {
  const result = await buyerRequest(page, `/conversations/${conversationId}`);
  expect(result.status).toBe(200);
  return result.body.data;
}

async function recordSellerQuote(
  conversationId: string,
  ownerId: string,
  sellerId: number,
  amount: number,
  quantity = 2,
  expiresAt?: string,
) {
  const result = await adminRequest(
    "POST",
    `/api/v1/conversations/${conversationId}/quotes`,
    {
      owner_id: ownerId,
      seller_id: sellerId,
      price_amount: amount,
      price_currency: "IRR_TOMAN",
      price_basis: "unit",
      quantity,
      ...(expiresAt ? { expires_at: expiresAt } : {}),
    },
  );
  expect(result.status, JSON.stringify(result.body)).toBe(201);
  return result.body.data;
}

async function declineSellerQuote(
  conversationId: string,
  ownerId: string,
  sellerId: number,
) {
  const result = await adminRequest(
    "POST",
    `/api/v1/conversations/${conversationId}/quotes/decline`,
    { owner_id: ownerId, seller_id: sellerId },
  );
  expect(result.status, JSON.stringify(result.body)).toBe(200);
  return result.body.data;
}

async function createClaim(
  page: Page,
  conversationId: string,
  input: {
    offerId: string;
    sellerId: number;
    sourceMessageId: string;
    field: string;
    valueText: string;
    expiresAt?: string;
  },
) {
  const result = await buyerRequest(
    page,
    `/conversations/${conversationId}/claims`,
    "POST",
    {
      offer_id: input.offerId,
      seller_id: input.sellerId,
      field: input.field,
      value_text: input.valueText,
      provenance: "seller_message",
      source_message_id: input.sourceMessageId,
      ...(input.expiresAt ? { expires_at: input.expiresAt } : {}),
    },
  );
  expect(result.status, JSON.stringify(result.body)).toBe(201);
  return result.body.data;
}

async function prepareCounterApproval(page: Page, amount: number) {
  const card = page.getByTestId("counter-approval");
  await expect(card).toBeVisible();
  await card.getByLabel("Amount", { exact: true }).fill(String(amount));
  const responsePromise = page.waitForResponse((response) =>
    isMutation(response, /\/api\/v1\/action-approvals\/[^/]+\/approve$/),
  );
  await page.getByTestId("review-counter").click();
  const response = await responsePromise;
  expect(response.status()).toBe(200);
  await expect(page.locator(".live-notice")).toContainText(
    "Exact action approval is ready.",
  );
  await expect(page.getByTestId("counter-approval-status")).toContainText(
    "Approved",
  );
  await expect(page.getByTestId("save-counter-draft")).toBeVisible();
  const approvals = await buyerRequest(page, "/action-approvals");
  expect(approvals.status).toBe(200);
  const approval = (approvals.body.data || [])
    .filter(
      (item: any) =>
        item.action_type === "counter" &&
        item.conversation_id &&
        item.status !== "revoked",
    )
    .sort((a: any, b: any) =>
      String(b.created_at).localeCompare(String(a.created_at)),
    )[0];
  expect(approval).toBeTruthy();
  return approval as any;
}

function nonterminalOutboundCount(conversationId: string) {
  return Number(
    psql(
      `SELECT count(*) FROM outbound_messages WHERE conversation_id='${conversationId}' AND status IN ('queued','failed','sending','pending')`,
    ),
  );
}

if (p1d) {
  test.describe.configure({ mode: "serial" });
  test.setTimeout(120000);

  test.beforeAll(async () => {
    admin = await pwRequest.newContext({ baseURL: BASE_URL });
    const login = await admin.post("/api/v1/auth/login", {
      data: { username: ownerUsername, password: ownerPassword },
    });
    expect(login.ok()).toBeTruthy();
    const body = await login.json();
    adminCsrf = body.data.csrf_token;
    expect(adminCsrf).toBeTruthy();
    // Fresh synthetic listing revisions keep reruns isolated under the
    // one-availability-conversation-per-revision production invariant.
    psql(
      `UPDATE offers SET source_revision_at = source_revision_at + INTERVAL '1 millisecond' WHERE id IN ('${OFFER_LOW}','${OFFER_HIGH}','${OFFER_OVER_CAP}','${OFFER_UNKNOWN}','${OFFER_MID}','${OFFER_TABLET}')`,
    );
    // Clear prior synthetic outcomes so repeated disposable runs can record one
    // owner-reported bought outcome for the same fixture product.
    psql(
      `DELETE FROM conversation_outcomes WHERE owner_id IN ('${BUYER_A}','b2222222-2222-4222-8222-222222222222')`,
    );
  });

  test.afterAll(async () => {
    await admin?.dispose();
  });

  test.afterEach(async () => {
    const ids = createdConversations.splice(0);
    const touchedOffers = new Set<string>();
    for (const id of ids) {
      try {
        const current = await adminRequest(
          "GET",
          `/api/v1/conversations/${id}`,
        );
        const conversation = current.body?.data?.conversation;
        if (current.status === 200 && conversation) {
          if (conversation.offer_id) touchedOffers.add(conversation.offer_id);
          if (
            !conversation.invalidated_at &&
            ![
              "COMPLETED",
              "DECLINED",
              "OPTED_OUT",
              "CLOSED",
              "CANCELLED",
            ].includes(conversation.state)
          ) {
            await adminRequest(
              "POST",
              `/api/v1/conversations/${id}/close`,
              {},
            );
          }
        }
      } catch {
        // Best-effort disposable cleanup.
      }
    }
    // Simulate a new external listing revision so the next scenario can start
    // a new availability conversation under the one-per-revision invariant.
    for (const offerId of touchedOffers) {
      try {
        psql(
          `UPDATE offers SET source_revision_at = source_revision_at + INTERVAL '1 second' WHERE id='${offerId}'`,
        );
      } catch {
        // Best-effort disposable cleanup.
      }
    }
  });

  test.describe("P1-D purchasing workflow", () => {
    test("1. Persian preview, clarification, exact confirmation and RTL stay intact", async ({
      page,
    }) => {
      await signIn(page, "p1d_buyer_a", buyerPassword);
      await openBuying(page);
      const first = await previewText(page, INCOMPLETE_PHONE);
      const requirementId = first.requirement.id as string;
      await expect(page.getByTestId("parsed-product")).toHaveText(
        "آیفون ۱۵ پرو",
      );
      await expect(page.getByTestId("parsed-quantity")).toHaveText("Unknown");
      await expect(
        page.getByTestId("blocking-clarification-quantity"),
      ).toContainText("مقدار درخواستی مشخص نیست.");
      await expect(page.getByTestId("confirm-requirement")).toBeDisabled();

      const row = page.getByTestId(`requirement-row-${requirementId}`);
      await row.getByRole("button", { name: "Edit version" }).click();
      const corrected = await previewText(page, COMPLETE_PHONE);
      expect(corrected.requirement.id).toBe(requirementId);
      expect(corrected.preview.version).toBe(2);
      await expect(page.getByTestId("parsed-quantity")).toHaveText("2 unit");
      await expect(page.getByTestId("parsed-price")).toHaveText(
        "100,000,000 toman",
      );
      await expect(page.getByTestId("parsed-basis")).toHaveText("per unit");
      await expect(page.getByTestId("parsed-location")).toHaveText("تهران");
      await expect(page.getByTestId("parsed-deadline")).not.toHaveText(
        "Unknown",
      );
      await expect(page.getByTestId("parsed-attributes")).toHaveText(
        "condition: new",
      );
      await confirmPreview(page);
      const confirmed = await buyerRequest(page, `/requirements/${requirementId}`);
      expect(confirmed.body.data.current_version).toBe(2);
      expect(confirmed.body.data.confirmed_version).toBe(2);
      expect(confirmed.body.data.current.quantity).toBe(2);

      const duplicate = await buyerRequest(
        page,
        `/requirements/${requirementId}/confirm`,
        "POST",
        { version: 2, digest: confirmed.body.data.current.digest },
      );
      expect(duplicate.status).toBe(200);
      expect(duplicate.body.data.confirmed_version).toBe(2);
      const again = await buyerRequest(page, `/requirements/${requirementId}`);
      expect(again.body.data.current_version).toBe(2);
      expect(again.body.data.confirmed_version).toBe(2);

      await page
        .getByRole("button", { name: "Change language", exact: true })
        .click();
      await expect(page.locator("html")).toHaveAttribute("dir", "rtl");
      await expect(
        page
          .locator(".live-panel")
          .getByRole("heading", { name: "درخواست خرید", exact: true }),
      ).toBeVisible();
      await expect(
        page.getByLabel("نیاز خود را به فارسی بنویسید", { exact: true }),
      ).toBeVisible();
      await page
        .getByRole("button", { name: "تغییر زبان", exact: true })
        .click();
      await expect(page.locator("html")).toHaveAttribute("dir", "ltr");
      await expect(
        page.getByRole("heading", { name: "Purchase request", exact: true }),
      ).toBeVisible();
    });

    test("2. stale preview confirmation is rejected and duplicate confirmation is idempotent", async ({
      page,
      browser,
    }) => {
      await signIn(page, "p1d_buyer_a", buyerPassword);
      await openBuying(page);
      const first = await previewText(page, COMPLETE_PHONE);
      const requirementId = first.requirement.id as string;
      expect(first.preview.version).toBe(1);

      const second = await secondPage(browser, "buyer-a");
      try {
        await signIn(second.page, "p1d_buyer_a", buyerPassword);
        await openBuying(second.page);
        const row = second.page.getByTestId(
          `requirement-row-${requirementId}`,
        );
        await expect(row).toBeVisible();
        await row.getByRole("button", { name: "Edit version" }).click();
        const edited = await previewText(
          second.page,
          "خرید ۳ عدد آیفون ۱۵ پرو نو تا ۱۰۰۰۰۰۰۰۰ تومان هر عدد در تهران تا ۳ روز",
        );
        expect(edited.preview.version).toBe(2);
        await confirmPreview(second.page);
        const confirmed = await buyerRequest(
          second.page,
          `/requirements/${requirementId}`,
        );
        expect(confirmed.body.data.confirmed_version).toBe(2);
        expect(confirmed.body.data.current.quantity).toBe(3);
      } finally {
        await second.context.close();
      }

      await expect(page.getByTestId("confirm-requirement")).toBeEnabled();
      const staleResponse = page.waitForResponse((response) =>
        isMutation(response, /\/api\/v1\/requirements\/[^/]+\/confirm$/),
      );
      await page.getByTestId("confirm-requirement").click();
      const stale = await staleResponse;
      expect(stale.status()).toBeGreaterThanOrEqual(400);
      await expect(page.locator('.live-alert[role="alert"]')).toContainText(
        "not current",
      );
      const current = await buyerRequest(
        page,
        `/requirements/${requirementId}`,
      );
      expect(current.body.data.current_version).toBe(2);
      expect(current.body.data.confirmed_version).toBe(2);
      expect(current.body.data.current.quantity).toBe(3);

      const duplicate = await buyerRequest(
        page,
        `/requirements/${requirementId}/confirm`,
        "POST",
        { version: 2, digest: current.body.data.current.digest },
      );
      expect(duplicate.status).toBe(200);
      expect(duplicate.body.data.confirmed_version).toBe(2);
      const list = await buyerRequest(page, "/requirements");
      expect(
        (list.body.data || []).filter((item: any) => item.id === requirementId),
      ).toHaveLength(1);
      const afterDuplicate = await buyerRequest(
        page,
        `/requirements/${requirementId}`,
      );
      expect(afterDuplicate.body.data.current_version).toBe(2);
    });

    test("3. purchasing requirements are isolated per buyer", async ({
      page,
      browser,
    }) => {
      await signIn(page, "p1d_buyer_a", buyerPassword);
      const created = await createConfirmedRequirement(page, COMPLETE_PHONE);
      const second = await secondPage(browser, "buyer-b");
      try {
        await signIn(second.page, "p1d_buyer_b", buyerPassword);
        await openBuying(second.page);
        await expect(
          second.page.locator('[data-testid^="requirement-row-"]'),
        ).toHaveCount(0);
        expect(
          await second.page
            .locator("body")
            .innerText()
            .then((text) => text.includes(COMPLETE_PHONE)),
        ).toBe(false);
        const get = await buyerRequest(
          second.page,
          `/requirements/${created.id}`,
        );
        expect(get.status).toBe(404);
        const confirm = await buyerRequest(
          second.page,
          `/requirements/${created.id}/confirm`,
          "POST",
          { version: created.version, digest: created.digest },
        );
        expect(confirm.status).toBe(404);
        const shortlist = await buyerRequest(
          second.page,
          `/requirements/${created.id}/shortlist`,
          "POST",
          {},
        );
        expect(shortlist.status).toBeGreaterThanOrEqual(400);
      } finally {
        await second.context.close();
      }
    });

    test("4. compatible shortlist ranks offers with rationale and keeps unknown terms separate", async ({
      page,
    }) => {
      await signIn(page, "p1d_buyer_a", buyerPassword);
      await createConfirmedRequirement(page, COMPLETE_PHONE);
      const shortlist = await buildShortlist(page);
      expect(shortlist.abstained).toBe(false);
      expect(shortlist.cohort_key).toBe("IRR_TOMAN|unit|0");
      expect(shortlist.sample_size).toBe(3);
      await expect(page.getByTestId("shortlist-rationale").first()).toBeVisible();

      const low = page.getByTestId(`shortlist-item-${OFFER_LOW}`);
      await expect(low).toContainText("Seller 7101 · #1");
      await expect(low.getByTestId("shortlist-price")).toContainText(
        "90,000,000 toman",
      );
      await expect(low.getByTestId("shortlist-rationale")).toHaveText(
        "lowest unit price in the comparable cohort",
      );
      await expect(low.getByTestId("shortlist-evidence")).toContainText(MSG.low);
      await expect(low.getByTestId("shortlist-evidence")).toContainText(
        "تهران",
      );

      const mid = page.getByTestId(`shortlist-item-${OFFER_MID}`);
      await expect(mid).toContainText("Seller 7105 · #2");
      await expect(mid.getByTestId("shortlist-rationale")).toHaveText(
        "0% above the cohort median",
      );

      const high = page.getByTestId(`shortlist-item-${OFFER_HIGH}`);
      await expect(high).toContainText("Seller 7102 · #3");
      await expect(high.getByTestId("shortlist-rationale")).toHaveText(
        "3% above the cohort median",
      );

      await expect(
        page.getByTestId(`shortlist-item-${OFFER_OVER_CAP}`),
      ).toHaveCount(0);

      const unknown = page.getByTestId(`shortlist-item-${OFFER_UNKNOWN}`);
      await expect(
        unknown.getByTestId("shortlist-clarification"),
      ).toContainText("Requires clarification before comparison.");
      await expect(unknown.getByTestId("shortlist-unknowns")).toContainText(
        "offer price is unknown",
      );
      await expect(
        page.getByTestId(`request-availability-${OFFER_UNKNOWN}`),
      ).toHaveCount(0);

      const alternatives = page.getByTestId("shortlist-alternatives");
      await expect(alternatives).toContainText("IRR_TOMAN|unit|0");
      await expect(alternatives).toContainText("3 samples");
      await expect(alternatives).toContainText("92,000,000");
      await expect(alternatives).toContainText("selected comparable cohort");
    });

    test("5. unknown comparison information abstains instead of fabricating a ranking", async ({
      page,
    }) => {
      await signIn(page, "p1d_buyer_a", buyerPassword);
      await createConfirmedRequirement(page, COMPLETE_TABLET);
      const shortlist = await buildShortlist(page);
      expect(shortlist.abstained).toBe(true);
      const abstention = page.getByTestId("shortlist-abstention");
      await expect(abstention).toContainText(
        "no live eligible offer has comparable price terms",
      );
      await expect(abstention).toContainText(
        "1 offer(s) have unknown price terms",
      );
      const unknown = page.getByTestId(`shortlist-item-${OFFER_TABLET}`);
      await expect(unknown.getByTestId("shortlist-clarification")).toBeVisible();
      await expect(unknown.getByTestId("shortlist-unknowns")).toContainText(
        "offer price is unknown",
      );
      await expect(
        page.locator('[data-testid^="request-availability-"]'),
      ).toHaveCount(0);
    });

    test("6. owner inbox and listing revision updates are visible", async ({
      page,
    }) => {
      await signIn(page, "p1d_buyer_a", buyerPassword);
      const requirement = await createConfirmedRequirement(
        page,
        COMPLETE_PHONE,
      );
      await buildShortlist(page);
      const firstInbox = await buyerRequest(page, "/inbox");
      expect(firstInbox.status).toBe(200);
      const firstItem = (firstInbox.body.data || []).find(
        (item: any) =>
          item.requirement_id === requirement.id &&
          item.kind === "shortlist_ready",
      );
      expect(firstItem).toBeTruthy();
      await expect(page.getByTestId(`inbox-item-${firstItem.id}`)).toBeVisible();
      await expect(
        page.getByTestId(`inbox-item-${firstItem.id}`).getByTestId("inbox-body"),
      ).toContainText("IRR_TOMAN|unit|0");

      const high = page.getByTestId(`shortlist-item-${OFFER_HIGH}`);
      const beforeEvidence = await high
        .getByTestId("shortlist-evidence")
        .innerText();
      const originalRevision = psql(
        `SELECT source_revision_at FROM offers WHERE id='${OFFER_HIGH}'`,
      );
      try {
        psql(
          `UPDATE offers SET source_revision_at=source_revision_at + INTERVAL '1 day' WHERE id='${OFFER_HIGH}'`,
        );
        await buildShortlist(page);
        await expect(
          high.getByTestId("shortlist-evidence"),
        ).not.toHaveText(beforeEvidence);
        const secondInbox = await buyerRequest(page, "/inbox");
        const matching = (secondInbox.body.data || []).filter(
          (item: any) =>
            item.requirement_id === requirement.id &&
            item.kind === "shortlist_ready",
        );
        expect(matching.length).toBeGreaterThanOrEqual(2);
        const latest = matching.sort((a: any, b: any) =>
          String(b.created_at).localeCompare(String(a.created_at)),
        )[0];
        expect(latest.id).not.toBe(firstItem.id);
        await expect(page.getByTestId(`inbox-item-${latest.id}`)).toBeVisible();
      } finally {
        psql(
          `UPDATE offers SET source_revision_at='${originalRevision}'::timestamptz WHERE id='${OFFER_HIGH}'`,
        );
      }
    });

    test("7. owner authorizes an exact availability question and sees it queued, not sent", async ({
      page,
    }) => {
      await signIn(page, "p1d_buyer_a", buyerPassword);
      await createConfirmedRequirement(page, COMPLETE_PHONE);
      await buildShortlist(page);
      const { conversationId } = await openAvailability(page, OFFER_LOW);
      await expect(page.getByTestId("conversation-state")).toHaveText(
        "Awaiting approval",
      );
      await expect(page.getByTestId("contact-approval")).toBeVisible();
      const before = await conversationDetail(page, conversationId);
      expect(before.conversation.state).toBe("AWAITING_APPROVAL");
      expect(before.messages).toHaveLength(0);

      const exact = "P1-D exact availability question about current stock";
      await approveGreeting(page, exact);
      const queued = page.locator('.live-message[data-delivery-status="queued"]');
      await expect(queued).toContainText(exact);
      await expect(queued.locator(".live-delivery-state")).toHaveText(
        "Queued — not sent yet",
      );
      await expect(
        page.locator(".live-message .live-delivery-confirmed"),
      ).toHaveCount(0);
      await expect(
        page
          .getByTestId("conversation-approvals")
          .locator(".live-list-row")
          .filter({ hasText: "contact · Consumed" }),
      ).toBeVisible();
      const after = await conversationDetail(page, conversationId);
      expect(after.conversation.state).toBe("AWAITING_CONSENT");
      expect(after.messages).toHaveLength(1);
      expect(after.messages[0]).toMatchObject({
        status: "queued",
        text: exact,
        approval_status: "used",
        delivered: false,
      });
      expect(nonterminalOutboundCount(conversationId)).toBe(1);
    });

    test("8. conflicting seller evidence is inspected and resolved without claiming independent verification", async ({
      page,
    }) => {
      await signIn(page, "p1d_buyer_a", buyerPassword);
      await createConfirmedRequirement(page, COMPLETE_PHONE);
      await buildShortlist(page);
      const { conversationId } = await openAvailability(page, OFFER_LOW);
      await approveGreeting(page, "P1-D evidence fixture greeting");

      const available = await createClaim(page, conversationId, {
        offerId: OFFER_LOW,
        sellerId: SELLER.low,
        sourceMessageId: MSG.low,
        field: "availability",
        valueText: "available",
      });
      const unavailable = await createClaim(page, conversationId, {
        offerId: OFFER_LOW,
        sellerId: SELLER.low,
        sourceMessageId: MSG.low,
        field: "availability",
        valueText: "unavailable",
      });
      const listed = await buyerRequest(
        page,
        `/conversations/${conversationId}/claims`,
      );
      const rows = listed.body.data || [];
      const firstNow = rows.find((item: any) => item.id === available.id);
      const secondNow = rows.find((item: any) => item.id === unavailable.id);
      expect(firstNow).toMatchObject({ conflict: true, status: "pending" });
      expect(secondNow).toMatchObject({ conflict: true, status: "pending" });
      expect(firstNow.version).toBe(2);

      await reloadConversation(page);
      const conflictRow = page.getByTestId(`claim-row-${available.id}`);
      const chosenRow = page.getByTestId(`claim-row-${unavailable.id}`);
      await expect(conflictRow).toContainText("Conflicting");
      await expect(chosenRow).toContainText("Conflicting");
      await expect(conflictRow).toContainText(
        "Conflicts with another claim and is not treated as verified.",
      );
      await chosenRow
        .getByRole("button", { name: "Accept evidence", exact: true })
        .click();
      await expect(page.locator(".live-notice")).toContainText(
        "Evidence accepted.",
      );
      await reloadConversation(page);
      await expect(page.getByTestId(`claim-row-${unavailable.id}`)).toContainText(
        "Reviewed and current (not independent verification)",
      );
      await expect(page.getByTestId(`claim-row-${unavailable.id}`)).toContainText(
        "unavailable",
      );
      await expect(page.getByTestId(`claim-row-${available.id}`)).toContainText(
        "Superseded",
      );
      await expect(
        page.getByRole("button", { name: "Accept evidence", exact: true }),
      ).toHaveCount(0);
      const resolved = await buyerRequest(
        page,
        `/conversations/${conversationId}/claims`,
      );
      const resolvedRows = resolved.body.data || [];
      expect(
        resolvedRows.find((item: any) => item.id === unavailable.id),
      ).toMatchObject({ status: "approved", conflict: false });
      expect(
        resolvedRows.find((item: any) => item.id === available.id),
      ).toMatchObject({ status: "superseded" });
    });

    test("9. stale and expired evidence cannot ground or authorize review", async ({
      page,
    }) => {
      await signIn(page, "p1d_buyer_a", buyerPassword);
      await createConfirmedRequirement(page, COMPLETE_PHONE);
      await buildShortlist(page);
      const { conversationId } = await openAvailability(page, OFFER_LOW);
      await approveGreeting(page, "P1-D stale evidence fixture greeting");

      const staleClaim = await createClaim(page, conversationId, {
        offerId: OFFER_LOW,
        sellerId: SELLER.low,
        sourceMessageId: MSG.low,
        field: "condition",
        valueText: "new",
      });
      const originalRevision = psql(
        `SELECT source_revision_at FROM offers WHERE id='${OFFER_LOW}'`,
      );
      try {
        psql(
          `UPDATE offers SET source_revision_at=source_revision_at + INTERVAL '1 day' WHERE id='${OFFER_LOW}'`,
        );
        await reloadConversation(page);
        const staleRow = page.getByTestId(`claim-row-${staleClaim.id}`);
        await expect(staleRow).toContainText("Stale");
        await expect(staleRow).toContainText(
          "The listing changed; this evidence is stale for the current decision.",
        );
        await expect(
          staleRow.getByRole("button", { name: "Accept evidence", exact: true }),
        ).toHaveCount(0);
        const staleReview = await buyerRequest(
          page,
          `/claims/${staleClaim.id}/review`,
          "POST",
          {
            approve: true,
            note: "must not accept stale evidence",
            version: staleClaim.version,
          },
        );
        expect(staleReview.status).toBeGreaterThanOrEqual(400);
        const staleList = await buyerRequest(
          page,
          `/conversations/${conversationId}/claims`,
        );
        expect(
          (staleList.body.data || []).find(
            (item: any) => item.id === staleClaim.id,
          ).stale,
        ).toBe(true);
      } finally {
        psql(
          `UPDATE offers SET source_revision_at='${originalRevision}'::timestamptz WHERE id='${OFFER_LOW}'`,
        );
      }

      const expiredClaim = await createClaim(page, conversationId, {
        offerId: OFFER_LOW,
        sellerId: SELLER.low,
        sourceMessageId: MSG.low,
        field: "availability",
        valueText: "available",
        expiresAt: new Date(Date.now() + 15 * 60_000).toISOString(),
      });
      psql(
        `UPDATE seller_claims SET expires_at=NOW() - INTERVAL '1 minute' WHERE id='${expiredClaim.id}'`,
      );
      await reloadConversation(page);
      const expiredRow = page.getByTestId(`claim-row-${expiredClaim.id}`);
      await expect(expiredRow).toContainText("Expired");
      await expect(expiredRow).toContainText("This evidence has expired.");
      await expect(
        expiredRow.getByRole("button", {
          name: "Accept evidence",
          exact: true,
        }),
      ).toHaveCount(0);
      const expiredReview = await buyerRequest(
        page,
        `/claims/${expiredClaim.id}/review`,
        "POST",
        {
          approve: true,
          note: "must not accept expired evidence",
          version: expiredClaim.version,
        },
      );
      expect(expiredReview.status).toBeGreaterThanOrEqual(400);
      const expiredList = await buyerRequest(
        page,
        `/conversations/${conversationId}/claims`,
      );
      expect(
        (expiredList.body.data || []).find(
          (item: any) => item.id === expiredClaim.id,
        ).expired,
      ).toBe(true);
    });

    test("10. nonbinding counteroffer approval queues exact text and reaches the round limit", async ({
      page,
    }) => {
      await signIn(page, "p1d_buyer_a", buyerPassword);
      await createConfirmedRequirement(page, COMPLETE_PHONE);
      await buildShortlist(page);
      const { conversationId } = await openAvailability(page, OFFER_LOW);
      await approveGreeting(page, "P1-D counteroffer fixture greeting");

      const quote = await recordSellerQuote(
        conversationId,
        BUYER_A,
        SELLER.low,
        94_000_000,
      );
      expect(quote).toMatchObject({
        direction: "seller",
        round: 1,
        max_rounds: 2,
        status: "pending",
        nonbinding: true,
      });
      await reloadConversation(page);
      const quoteRow = page.getByTestId(`quote-row-${quote.id}`);
      await expect(quoteRow).toHaveAttribute("data-quote-status", "pending");
      await expect(quoteRow).toHaveAttribute("data-quote-direction", "seller");
      await expect(quoteRow).toContainText("Seller quote");
      await expect(quoteRow).toContainText("94,000,000 toman");
      await expect(quoteRow).toContainText("Round 1/2");
      await expect(quoteRow).toContainText("Nonbinding");
      await expect(quoteRow).toContainText("Listing revision");

      const counter = page.getByTestId("counter-approval");
      await expect(counter).toBeVisible();
      await expect(counter.getByTestId("counter-binding-note")).toContainText(
        "This does not place an order.",
      );
      await expect(counter.getByTestId("counter-binding-note")).toContainText(
        "If the seller changes the quote, the approval is revoked and a fresh review is required.",
      );
      const approval = await prepareCounterApproval(page, 89_000_000);
      await expect(
        page.getByTestId("decline-counter-approval"),
      ).toBeVisible();

      const counterResponse = page.waitForResponse((response) =>
        isMutation(
          response,
          new RegExp(`/api/v1/conversations/${conversationId}/counter$`),
        ),
      );
      await page.getByTestId("save-counter-draft").click();
      const counterResult = await counterResponse;
      expect(counterResult.status()).toBe(201);
      await expect(page.locator(".live-notice")).toContainText(
        "Nonbinding counter draft recorded.",
      );
      await expect(
        page.getByTestId("quote-row-" + quote.id),
      ).toHaveAttribute("data-quote-status", "countered");
      const proposed = (await counterResult.json()).data;
      expect(proposed).toMatchObject({
        direction: "buyer",
        round: 2,
        max_rounds: 2,
        status: "pending",
        nonbinding: true,
        price_amount: 89_000_000,
      });
      const proposedRow = page.getByTestId(`quote-row-${proposed.id}`);
      await expect(proposedRow).toHaveAttribute("data-quote-direction", "buyer");
      await expect(proposedRow).toContainText("Round 2/2");
      await expect(proposedRow).toContainText("89,000,000 toman");
      await expect(
        proposedRow.getByTestId(`quote-exhausted-${proposed.id}`),
      ).toContainText("Negotiation round limit reached");
      await expect(page.getByTestId("counter-approval")).toHaveCount(0);

      const quotes = await buyerRequest(
        page,
        `/conversations/${conversationId}/quotes`,
      );
      expect(quotes.body.data).toHaveLength(2);
      expect(
        quotes.body.data.find((item: any) => item.id === proposed.id),
      ).toMatchObject({ exhausted: true, price_amount: 89_000_000 });
      const detail = await conversationDetail(page, conversationId);
      const queued = detail.messages.find(
        (message: any) =>
          message.status === "queued" &&
          message.text.includes("89000000") &&
          message.text.includes("غیرالزام‌آور"),
      );
      expect(queued).toBeTruthy();
      const approvals = await buyerRequest(page, "/action-approvals");
      expect(
        (approvals.body.data || []).find(
          (item: any) => item.id === approval.id,
        ),
      ).toMatchObject({ status: "used" });
    });

    test("11. a changed seller quote revokes the approved counter and blocks the stale submission", async ({
      page,
    }) => {
      await signIn(page, "p1d_buyer_a", buyerPassword);
      await createConfirmedRequirement(page, COMPLETE_PHONE);
      await buildShortlist(page);
      const { conversationId } = await openAvailability(page, OFFER_LOW);
      await approveGreeting(page, "P1-D changed quote fixture greeting");
      const firstQuote = await recordSellerQuote(
        conversationId,
        BUYER_A,
        SELLER.low,
        94_000_000,
      );
      await reloadConversation(page);
      await approveGreeting(
        page,
        "P1-D follow-up queued before the seller changes the quote",
      );
      const approval = await prepareCounterApproval(page, 89_000_000);
      expect(nonterminalOutboundCount(conversationId)).toBe(1);

      const secondQuote = await recordSellerQuote(
        conversationId,
        BUYER_A,
        SELLER.low,
        93_000_000,
      );
      expect(secondQuote.id).not.toBe(firstQuote.id);
      expect(secondQuote).toMatchObject({
        direction: "seller",
        version: 2,
        round: 1,
        status: "pending",
      });

      const staleCounter = page.waitForResponse((response) =>
        isMutation(
          response,
          new RegExp(`/api/v1/conversations/${conversationId}/counter$`),
        ),
      );
      await page.getByTestId("save-counter-draft").click();
      const rejected = await staleCounter;
      expect(rejected.status()).toBeGreaterThanOrEqual(400);
      await expect(page.locator('.live-alert[role="alert"]')).toBeVisible();

      const quotes = await buyerRequest(
        page,
        `/conversations/${conversationId}/quotes`,
      );
      expect(quotes.body.data).toHaveLength(2);
      expect(
        quotes.body.data.find((item: any) => item.id === firstQuote.id),
      ).toMatchObject({ direction: "seller", status: "superseded" });
      expect(
        quotes.body.data.find((item: any) => item.id === secondQuote.id),
      ).toMatchObject({
        direction: "seller",
        status: "pending",
        price_amount: 93_000_000,
      });
      const approvals = await buyerRequest(page, "/action-approvals");
      expect(
        (approvals.body.data || []).find(
          (item: any) => item.id === approval.id,
        ),
      ).toMatchObject({ status: "revoked" });
      const detail = await conversationDetail(page, conversationId);
      expect(detail.conversation.state).toBe("AWAITING_APPROVAL");
      const cancelled = detail.messages.find((message: any) =>
        message.text.includes(
          "P1-D follow-up queued before the seller changes the quote",
        ),
      );
      expect(cancelled).toMatchObject({
        status: "cancelled",
        cancel_reason: "quote_changed",
      });
      expect(nonterminalOutboundCount(conversationId)).toBe(0);

      await reloadConversation(page);
      await expect(
        page.getByTestId(`quote-row-${firstQuote.id}`),
      ).toHaveAttribute("data-quote-status", "superseded");
      await expect(
        page.getByTestId(`quote-row-${secondQuote.id}`),
      ).toHaveAttribute("data-quote-status", "pending");
      await expect(
        page.getByTestId(`quote-row-${secondQuote.id}`),
      ).toContainText("93,000,000 toman");
      await expect(page.getByTestId("contact-approval")).toBeVisible();
      await expect(page.getByTestId("review-counter")).toBeVisible();
      await expect(page.getByTestId("save-counter-draft")).toHaveCount(0);
      await expect(
        page.getByTestId(`approval-row-${approval.id}`),
      ).toContainText("revoked");
    });

    test("12. seller decline, revoked counter approval and owner cancellation end negotiation", async ({
      page,
    }) => {
      await signIn(page, "p1d_buyer_a", buyerPassword);
      const requirement = await createConfirmedRequirement(
        page,
        COMPLETE_PHONE,
      );
      await buildShortlist(page);

      const declined = await openAvailability(page, OFFER_LOW);
      await approveGreeting(page, "P1-D seller decline fixture greeting");
      const declinedQuote = await recordSellerQuote(
        declined.conversationId,
        BUYER_A,
        SELLER.low,
        94_000_000,
      );
      const declineResult = await declineSellerQuote(
        declined.conversationId,
        BUYER_A,
        SELLER.low,
      );
      expect(declineResult).toMatchObject({
        id: declinedQuote.id,
        status: "declined",
      });
      await reloadConversation(page);
      await expect(page.getByTestId("conversation-state")).toHaveText(
        "Declined",
      );
      await expect(
        page.getByTestId(`quote-row-${declinedQuote.id}`),
      ).toHaveAttribute("data-quote-status", "declined");
      await expect(page.getByTestId("counter-approval")).toHaveCount(0);
      const declinedDetail = await conversationDetail(
        page,
        declined.conversationId,
      );
      expect(declinedDetail.conversation.state).toBe("DECLINED");

      const cancelled = await startAvailabilityFromRequirement(
        page,
        requirement.id,
        OFFER_HIGH,
      );
      await approveGreeting(page, "P1-D owner cancellation fixture greeting");
      await recordSellerQuote(
        cancelled.conversationId,
        BUYER_A,
        SELLER.high,
        95_000_000,
      );
      await reloadConversation(page);
      await approveGreeting(
        page,
        "P1-D queued follow-up before owner cancels",
      );
      const approval = await prepareCounterApproval(page, 90_000_000);
      const revokeResponse = page.waitForResponse((response) =>
        isMutation(response, /\/api\/v1\/action-approvals\/[^/]+\/revoke$/),
      );
      await page.getByTestId("decline-counter-approval").click();
      await revokeResponse;
      await expect(page.locator(".live-notice")).toContainText(
        "Action approval revoked.",
      );
      await expect(page.locator(".live-notice")).toContainText(
        "Messages already being sent may still reach the seller and are not resent automatically.",
      );
      await expect(page.getByTestId("review-counter")).toBeVisible();
      await expect(page.getByTestId("save-counter-draft")).toHaveCount(0);
      const approvals = await buyerRequest(page, "/action-approvals");
      expect(
        (approvals.body.data || []).find(
          (item: any) => item.id === approval.id,
        ),
      ).toMatchObject({ status: "revoked" });
      const quotesBeforeCancel = await buyerRequest(
        page,
        `/conversations/${cancelled.conversationId}/quotes`,
      );
      expect(
        (quotesBeforeCancel.body.data || []).filter(
          (item: any) => item.direction === "buyer",
        ),
      ).toHaveLength(0);

      const cancelResponse = page.waitForResponse((response) =>
        isMutation(
          response,
          new RegExp(
            `/api/v1/conversations/${cancelled.conversationId}/close$`,
          ),
        ),
      );
      await page.getByTestId("cancel-conversation").click();
      await cancelResponse;
      await expect(page.locator(".live-notice")).toContainText(
        "Conversation cancelled.",
      );
      await expect(page.locator(".live-notice")).toContainText(
        "Messages already being sent may still reach the seller and are not resent automatically.",
      );
      await expect(page.getByTestId("conversation-state")).toHaveText(
        "Cancelled by operator",
      );
      await expect(page.getByTestId("counter-approval")).toHaveCount(0);
      await expect(page.getByTestId("cancel-conversation")).toHaveCount(0);
      const cancelledDetail = await conversationDetail(
        page,
        cancelled.conversationId,
      );
      expect(cancelledDetail.conversation.state).toBe("CANCELLED");
      const cancelledMessage = cancelledDetail.messages.find((message: any) =>
        message.text.includes(
          "P1-D queued follow-up before owner cancels",
        ),
      );
      expect(cancelledMessage).toMatchObject({
        status: "cancelled",
        cancel_reason: "operator_cancelled",
      });
      expect(nonterminalOutboundCount(cancelled.conversationId)).toBe(0);
    });

    test("13. owner-reported purchase outcome is explicit and never presented as a completed purchase", async ({
      page,
    }) => {
      await signIn(page, "p1d_buyer_a", buyerPassword);
      await createConfirmedRequirement(page, COMPLETE_PHONE);
      await buildShortlist(page);
      const { conversationId } = await openAvailability(page, OFFER_LOW);
      await approveGreeting(page, "P1-D outcome fixture greeting");
      await recordSellerQuote(
        conversationId,
        BUYER_A,
        SELLER.low,
        92_000_000,
      );
      await reloadConversation(page);
      await approveGreeting(
        page,
        "P1-D follow-up queued before outcome recording",
      );
      const outcomeCard = page.getByTestId("conversation-outcome");
      await expect(outcomeCard).toContainText(
        "This outcome is owner-reported only; Persop does not execute a purchase or payment.",
      );
      await outcomeCard
        .getByLabel("Optional note", { exact: true })
        .fill("Bought directly from the seller after inspection");
      const outcomeResponse = page.waitForResponse((response) =>
        isMutation(
          response,
          new RegExp(`/api/v1/conversations/${conversationId}/outcome$`),
        ),
      );
      await page.getByTestId("report-outcome-bought").click();
      const result = await outcomeResponse;
      expect(result.status()).toBe(200);
      await expect(page.locator(".live-notice")).toContainText(
        "Outcome recorded.",
      );
      await expect(page.getByTestId("conversation-state")).toHaveText(
        "Conversation ended",
      );
      await expect(page.getByTestId("recorded-outcome")).toContainText(
        "Owner reported bought · Bought directly from the seller after inspection",
      );
      await expect(page.getByTestId("report-outcome-bought")).toHaveCount(0);
      await expect(page.getByTestId("report-outcome-declined")).toHaveCount(0);
      await expect(page.getByTestId("report-outcome-abandoned")).toHaveCount(0);
      const detail = await conversationDetail(page, conversationId);
      expect(detail.conversation.state).toBe("COMPLETED");
      const cancelled = detail.messages.find((message: any) =>
        message.text.includes("P1-D follow-up queued before outcome recording"),
      );
      expect(cancelled).toMatchObject({
        status: "cancelled",
        cancel_reason: "outcome_recorded",
      });
      expect(nonterminalOutboundCount(conversationId)).toBe(0);
      const outcome = await buyerRequest(
        page,
        `/conversations/${conversationId}/outcome`,
      );
      expect(outcome.body.data).toMatchObject({
        outcome: "bought",
        notes: "Bought directly from the seller after inspection",
        reported_by: BUYER_A,
      });
      await reloadConversation(page);
      await expect(page.getByTestId("conversation-state")).toHaveText(
        "Conversation ended",
      );
      await expect(page.getByTestId("recorded-outcome")).toContainText(
        "Owner reported bought",
      );
      await expect(page.getByTestId("report-outcome-bought")).toHaveCount(0);
    });

    test("14. private evidence and quotes are isolated from another buyer", async ({
      page,
      browser,
    }) => {
      const secretText = "P1-D private buyer A greeting text";
      const secretClaim = "P1-D private seller evidence secret";
      await signIn(page, "p1d_buyer_a", buyerPassword);
      await createConfirmedRequirement(page, COMPLETE_PHONE);
      await buildShortlist(page);
      const { conversationId } = await openAvailability(page, OFFER_LOW);
      await approveGreeting(page, secretText);
      const claim = await createClaim(page, conversationId, {
        offerId: OFFER_LOW,
        sellerId: SELLER.low,
        sourceMessageId: MSG.low,
        field: "other",
        valueText: secretClaim,
      });
      await recordSellerQuote(
        conversationId,
        BUYER_A,
        SELLER.low,
        97_000_000,
      );

      const second = await secondPage(browser, "buyer-b");
      try {
        await signIn(second.page, "p1d_buyer_b", buyerPassword);
        await openBuying(second.page);
        await expect(
          second.page.locator('[data-testid^="requirement-row-"]'),
        ).toHaveCount(0);
        const directConversation = await buyerRequest(
          second.page,
          `/conversations/${conversationId}`,
        );
        expect(directConversation.status).toBe(404);
        const directClaims = await buyerRequest(
          second.page,
          `/conversations/${conversationId}/claims`,
        );
        expect(directClaims.body.data || []).toHaveLength(0);
        expect(JSON.stringify(directClaims.body)).not.toContain(secretClaim);
        const directQuotes = await buyerRequest(
          second.page,
          `/conversations/${conversationId}/quotes`,
        );
        expect(directQuotes.body.data || []).toHaveLength(0);
        expect(JSON.stringify(directQuotes.body)).not.toContain("97000000");

        const claimAttempt = await buyerRequest(
          second.page,
          `/conversations/${conversationId}/claims`,
          "POST",
          {
            offer_id: OFFER_LOW,
            seller_id: SELLER.low,
            field: "other",
            value_text: "unauthorized claim",
            provenance: "seller_message",
            source_message_id: MSG.low,
          },
        );
        expect(claimAttempt.status).toBeGreaterThanOrEqual(400);
        const reviewAttempt = await buyerRequest(
          second.page,
          `/claims/${claim.id}/review`,
          "POST",
          { approve: true, note: "unauthorized", version: claim.version },
        );
        expect(reviewAttempt.status).toBeGreaterThanOrEqual(400);
        expect(JSON.stringify(reviewAttempt.body)).not.toContain(secretClaim);
        const quoteAttempt = await buyerRequest(
          second.page,
          `/conversations/${conversationId}/quotes`,
          "POST",
          {
            owner_id: BUYER_A,
            seller_id: SELLER.low,
            price_amount: 1,
            price_currency: "IRR_TOMAN",
            price_basis: "unit",
          },
        );
        expect(quoteAttempt.status).toBe(403);
        const counterAttempt = await buyerRequest(
          second.page,
          `/conversations/${conversationId}/counter`,
          "POST",
          { price_amount: 1, price_currency: "IRR_TOMAN", price_basis: "unit" },
        );
        expect(counterAttempt.status).toBeGreaterThanOrEqual(400);

        await second.page.goto(
          `/#tab=conversations&conversation=${conversationId}`,
        );
        await expect(
          second.page.getByText("Conversation not found", { exact: false }),
        ).toBeVisible();
        const bodyText = await second.page.locator("body").innerText();
        expect(bodyText).not.toContain(secretText);
        expect(bodyText).not.toContain(secretClaim);
        expect(bodyText).not.toContain("97,000,000");
      } finally {
        await second.context.close();
      }
    });

    test("15. emergency halt and revoked source authorization stop outstanding effects", async ({
      page,
      browser,
    }) => {
      let haltSet = false;
      let sourcePaused = false;
      let adminContext: BrowserContext | undefined;
      await signIn(page, "p1d_buyer_a", buyerPassword);
      const requirement = await createConfirmedRequirement(
        page,
        COMPLETE_PHONE,
      );
      await buildShortlist(page);
      try {
        const haltConversation = await openAvailability(page, OFFER_LOW);
        await approveGreeting(page, "P1-D halt fixture greeting");
        await recordSellerQuote(
          haltConversation.conversationId,
          BUYER_A,
          SELLER.low,
          94_000_000,
        );
        await reloadConversation(page);
        await approveGreeting(
          page,
          "P1-D queued follow-up before emergency halt",
        );
        const haltApproval = await prepareCounterApproval(page, 89_000_000);
        expect(nonterminalOutboundCount(haltConversation.conversationId)).toBe(
          1,
        );

        const adminPageWrap = await secondPage(browser, "owner");
        adminContext = adminPageWrap.context;
        const adminPage = adminPageWrap.page;
        await signIn(adminPage, ownerUsername, ownerPassword);
        await adminPage.getByTestId("workspace-tab-buying").click();
        await expect(adminPage.getByTestId("halt-control")).toBeVisible();
        await expect(adminPage.getByTestId("halt-boundary-note")).toContainText(
          "Stopping blocks new sends.",
        );
        await expect(adminPage.getByTestId("halt-status")).toContainText(
          "Outreach is not halted",
        );
        const haltResponse = adminPage.waitForResponse((response) =>
          isMutation(response, /\/api\/v1\/controls\/halt$/),
        );
        await adminPage.getByTestId("halt-toggle").click();
        const haltResult = await haltResponse;
        expect(haltResult.status()).toBe(200);
        haltSet = true;
        await expect(adminPage.locator(".live-notice")).toContainText(
          "Outreach halted.",
        );
        await expect(adminPage.locator(".live-notice")).toContainText(
          "may still reach the seller",
        );
        await expect(adminPage.locator("body")).not.toContainText(
          "Halt state updated.",
        );
        await expect(adminPage.getByTestId("halt-status")).toContainText(
          "Outreach is halted",
        );

        await reloadConversation(page);
        await expect(page.getByTestId("outreach-halt-banner")).toContainText(
          "Emergency outreach halt is active",
        );
        await expect(page.getByTestId("review-counter")).toBeDisabled();
        await expect(page.getByTestId("save-counter-draft")).toHaveCount(0);
        await expect(
          page.getByTestId(`approval-row-${haltApproval.id}`),
        ).toContainText("revoked");
        const haltedMessage = page
          .locator('.live-message[data-delivery-status="cancelled"]')
          .filter({
            hasText: "P1-D queued follow-up before emergency halt",
          });
        await expect(haltedMessage).toContainText("Emergency outreach halt");
        expect(nonterminalOutboundCount(haltConversation.conversationId)).toBe(
          0,
        );
        const haltedDetail = await conversationDetail(
          page,
          haltConversation.conversationId,
        );
        expect(haltedDetail.messages).toContainEqual(
          expect.objectContaining({
            status: "cancelled",
            cancel_reason: "emergency_halt",
          }),
        );
        const haltedApprovals = await buyerRequest(page, "/action-approvals");
        expect(
          (haltedApprovals.body.data || []).find(
            (item: any) => item.id === haltApproval.id,
          ),
        ).toMatchObject({ status: "revoked" });
        const blockedCounter = await buyerRequest(
          page,
          `/conversations/${haltConversation.conversationId}/counter`,
          "POST",
          {
            approval_id: haltApproval.id,
            quote_id: haltedDetail.quotes?.[0]?.id,
            price_amount: 89_000_000,
            price_currency: "IRR_TOMAN",
            price_basis: "unit",
          },
        );
        expect(blockedCounter.status).toBeGreaterThanOrEqual(400);
        const haltedQuotes = await buyerRequest(
          page,
          `/conversations/${haltConversation.conversationId}/quotes`,
        );
        expect(
          (haltedQuotes.body.data || []).filter(
            (item: any) => item.direction === "buyer",
          ),
        ).toHaveLength(0);

        const resumeResponse = adminPage.waitForResponse((response) =>
          isMutation(response, /\/api\/v1\/controls\/halt$/),
        );
        await adminPage.getByTestId("halt-toggle").click();
        const resumed = await resumeResponse;
        expect(resumed.status()).toBe(200);
        haltSet = false;
        await expect(adminPage.locator(".live-notice")).toContainText(
          "Outreach resumed.",
        );
        await expect(adminPage.getByTestId("halt-status")).toContainText(
          "Outreach is not halted",
        );
        await reloadConversation(page);
        await expect(page.getByTestId("outreach-halt-banner")).toHaveCount(0);
        await expect(
          page.getByTestId(`approval-row-${haltApproval.id}`),
        ).toContainText("revoked");
        const afterResume = await buyerRequest(page, "/action-approvals");
        expect(
          (afterResume.body.data || []).find(
            (item: any) => item.id === haltApproval.id,
          ),
        ).toMatchObject({ status: "revoked" });
        const resumedCounter = await buyerRequest(
          page,
          `/conversations/${haltConversation.conversationId}/counter`,
          "POST",
          {
            approval_id: haltApproval.id,
            price_amount: 89_000_000,
            price_currency: "IRR_TOMAN",
            price_basis: "unit",
          },
        );
        expect(resumedCounter.status).toBeGreaterThanOrEqual(400);
        const afterResumeQuotes = await buyerRequest(
          page,
          `/conversations/${haltConversation.conversationId}/quotes`,
        );
        expect(
          (afterResumeQuotes.body.data || []).filter(
            (item: any) => item.direction === "buyer",
          ),
        ).toHaveLength(0);

        const sourceConversation = await startAvailabilityFromRequirement(
          page,
          requirement.id,
          OFFER_HIGH,
        );
        await approveGreeting(page, "P1-D source revocation fixture greeting");
        await recordSellerQuote(
          sourceConversation.conversationId,
          BUYER_A,
          SELLER.high,
          93_000_000,
        );
        await reloadConversation(page);
        await approveGreeting(
          page,
          "P1-D queued follow-up before source authorization is revoked",
        );
        const sourceApproval = await prepareCounterApproval(page, 88_000_000);
        expect(nonterminalOutboundCount(sourceConversation.conversationId)).toBe(
          1,
        );

        await adminPage.getByTestId("workspace-tab-sources").click();
        const sourceCard = adminPage
          .locator(".live-source-card")
          .filter({ hasText: "P1-D Authorized Source" });
        await expect(sourceCard).toBeVisible();
        const sourceResponse = adminPage.waitForResponse((response) =>
          isMutation(
            response,
            new RegExp(`/api/v1/sources/${SOURCE_ID}/status$`),
            "PUT",
          ),
        );
        await sourceCard
          .getByRole("button", { name: "Pause", exact: true })
          .click();
        const sourceResult = await sourceResponse;
        expect(sourceResult.status()).toBe(200);
        sourcePaused = true;
        await expect(adminPage.locator(".live-notice")).toContainText(
          "Source paused.",
        );
        await expect(adminPage.locator(".live-notice")).toContainText(
          "Messages already being sent may still reach the seller and are not resent automatically.",
        );
        expect(nonterminalOutboundCount(sourceConversation.conversationId)).toBe(
          0,
        );

        await page.reload();
        await expect(
          page.getByText("Conversation not found", { exact: false }),
        ).toBeVisible();
        await expect(page.getByTestId("conversation-state")).toHaveCount(0);
        const hiddenConversation = await buyerRequest(
          page,
          `/conversations/${sourceConversation.conversationId}`,
        );
        expect(hiddenConversation.status).toBe(404);
        const hiddenClaims = await buyerRequest(
          page,
          `/conversations/${sourceConversation.conversationId}/claims`,
        );
        expect(hiddenClaims.body.data || []).toHaveLength(0);
        const hiddenQuotes = await buyerRequest(
          page,
          `/conversations/${sourceConversation.conversationId}/quotes`,
        );
        expect(hiddenQuotes.body.data || []).toHaveLength(0);
        const sourceBlockedCounter = await buyerRequest(
          page,
          `/conversations/${sourceConversation.conversationId}/counter`,
          "POST",
          {
            approval_id: sourceApproval.id,
            price_amount: 88_000_000,
            price_currency: "IRR_TOMAN",
            price_basis: "unit",
          },
        );
        expect(sourceBlockedCounter.status).toBeGreaterThanOrEqual(400);
        const sourceBlockedClaim = await buyerRequest(
          page,
          `/conversations/${sourceConversation.conversationId}/claims`,
          "POST",
          {
            offer_id: OFFER_HIGH,
            seller_id: SELLER.high,
            field: "availability",
            value_text: "available",
            provenance: "seller_message",
            source_message_id: MSG.high,
          },
        );
        expect(sourceBlockedClaim.status).toBeGreaterThanOrEqual(400);
        const sourceBlockedQuote = await adminRequest(
          "POST",
          `/api/v1/conversations/${sourceConversation.conversationId}/quotes`,
          {
            owner_id: BUYER_A,
            seller_id: SELLER.high,
            price_amount: 90_000_000,
            price_currency: "IRR_TOMAN",
            price_basis: "unit",
            quantity: 2,
          },
        );
        expect(sourceBlockedQuote.status).toBeGreaterThanOrEqual(400);
        const sourceApprovals = await buyerRequest(page, "/action-approvals");
        expect(
          (sourceApprovals.body.data || []).find(
            (item: any) => item.id === sourceApproval.id,
          ),
        ).toMatchObject({ status: "revoked" });

        const adminDetail = await adminRequest(
          "GET",
          `/api/v1/conversations/${sourceConversation.conversationId}`,
        );
        expect(adminDetail.status).toBe(200);
        expect(adminDetail.body.data.conversation.invalidated_reason).toBe(
          "source_disabled",
        );
        expect(adminDetail.body.data.messages).toContainEqual(
          expect.objectContaining({
            status: "cancelled",
            cancel_reason: "source_disabled",
          }),
        );
        await adminPage.goto(
          `/#tab=conversations&conversation=${sourceConversation.conversationId}`,
        );
        await expect(adminPage.locator(".live-thread")).toBeVisible({
          timeout: 15000,
        });
        await expect(
          adminPage.getByTestId("conversation-invalidated"),
        ).toContainText(
          "This conversation is invalidated and shown for history only.",
        );
        await expect(
          adminPage.getByTestId("conversation-invalidated"),
        ).toContainText("No new action is permitted from this page.");
        const adminMessage = adminPage
          .locator('.live-message[data-delivery-status="cancelled"]')
          .filter({
            hasText:
              "P1-D queued follow-up before source authorization is revoked",
          });
        await expect(adminMessage).toContainText(
          "Cancel reason: Source disabled",
        );
        await expect(adminPage.getByTestId("contact-approval")).toHaveCount(0);
        await expect(adminPage.getByTestId("cancel-conversation")).toHaveCount(
          0,
        );
        await expect(adminPage.getByTestId("pause-conversation")).toHaveCount(
          0,
        );
        await expect(
          adminPage.getByTestId("report-outcome-bought"),
        ).toBeDisabled();
      } finally {
        if (haltSet) {
          await adminRequest("POST", "/api/v1/controls/halt", {
            enabled: false,
            reason: "",
          }).catch(() => undefined);
        }
        if (sourcePaused) {
          await adminRequest("PUT", `/api/v1/sources/${SOURCE_ID}/status`, {
            ingestion_status: "active",
            is_active: true,
          }).catch(() => undefined);
        }
        await adminContext?.close();
      }
    });

    test("16. owner inbox opens revalidated request context and persists read state safely", async ({
      page,
    }) => {
      await signIn(page, "p1d_buyer_a", buyerPassword);
      await openBuying(page);

      const TEXT1 =
        "خرید ۲ عدد آیفون ۱۵ پرو نو تا ۱۰۰۰۰۰۰۰۰ تومان هر عدد در تهران تا ۵ روز";
      const TEXT2 =
        "خرید ۲ عدد آیفون ۱۵ پرو نو تا ۱۰۰۰۰۰۰۰۰ تومان هر عدد در تهران تا ۶ روز";
      const TEXT3 =
        "خرید ۲ عدد آیفون ۱۵ پرو نو تا ۱۰۰۰۰۰۰۰۰ تومان هر عدد در تهران تا ۷ روز";
      const TEXT4 =
        "خرید ۲ عدد آیفون ۱۵ پرو نو تا ۱۰۰۰۰۰۰۰۰ تومان هر عدد در تهران تا ۸ روز";
      async function createNotification(text: string) {
        const requirement = await createConfirmedRequirement(page, text);
        await buildShortlist(page);
        const inbox = await buyerRequest(page, "/inbox");
        expect(inbox.status).toBe(200);
        const item = (inbox.body.data || []).find(
          (entry: any) =>
            entry.requirement_id === requirement.id &&
            String(entry.kind).startsWith("shortlist_"),
        );
        expect(item).toBeTruthy();
        return { requirement, notification: item };
      }
      const first = await createNotification(TEXT1);
      const second = await createNotification(TEXT2);
      const deleted = await createNotification(TEXT3);
      const inaccessible = await createNotification(TEXT4);

      // Synthetic historical-target prerequisite: requirements have no product
      // delete UI; deleting this disposable row reproduces the FK's historical
      // NULL target state without falsifying any UI behavior under test.
      psql(
        `DELETE FROM owner_requirements WHERE id='${deleted.requirement.id}'`,
      );

      await page.reload();
      await expect(
        page.getByTestId(`inbox-item-${first.notification.id}`),
      ).toBeVisible();

      const row1 = page.getByTestId(
        `inbox-item-${first.notification.id}`,
      );
      await expect(row1).toContainText(first.notification.subject || "shortlist");
      await expect(row1.getByTestId("inbox-body")).toContainText(
        first.notification.body,
      );
      await expect(row1.getByTestId("inbox-state")).toContainText("Unread");
      const open1 = page.getByTestId(`open-inbox-${first.notification.id}`);
      const read1 = page.getByTestId(
        `mark-inbox-read-${first.notification.id}`,
      );
      await expect(open1).toHaveAccessibleName("Open");
      await expect(read1).toHaveAccessibleName("Mark as read");

      // Keyboard activation opens the server-revalidated requirement context
      // without silently mutating read state.
      const openResponse = page.waitForResponse(
        (response) =>
          response.request().method() === "GET" &&
          new URL(response.url()).pathname ===
            `/api/v1/requirements/${first.requirement.id}`,
      );
      await open1.focus();
      await page.keyboard.press("Enter");
      expect((await openResponse).status()).toBe(200);
      const preview = page.getByTestId("requirement-preview-card");
      await expect(preview).toBeVisible();
      await expect(preview).toContainText(TEXT1);
      await expect(preview).toBeFocused();
      const stillUnread = await buyerRequest(page, "/inbox");
      expect(
        (stillUnread.body.data || []).find(
          (item: any) => item.id === first.notification.id,
        ).read_at,
      ).toBeNull();

      // Keyboard activation marks read and reload preserves the timestamp.
      const readResponse = page.waitForResponse(
        (response) =>
          isMutation(
            response,
            new RegExp(
              `/api/v1/inbox/${first.notification.id}/read$`,
            ),
          ),
      );
      await read1.focus();
      await page.keyboard.press("Enter");
      expect((await readResponse).status()).toBe(200);
      await expect(page.locator(".live-notice")).toContainText(
        "Notification marked read.",
      );
      await expect(row1.getByTestId("inbox-state")).toContainText("Read");
      await expect(read1).toBeDisabled();
      const persistedRead = await buyerRequest(page, "/inbox");
      const firstTimestamp = (persistedRead.body.data || []).find(
        (item: any) => item.id === first.notification.id,
      ).read_at;
      expect(firstTimestamp).toBeTruthy();
      await page.reload();
      await expect(
        page.getByTestId(`inbox-item-${first.notification.id}`),
      ).toBeVisible();
      await expect(
        page
          .getByTestId(`inbox-item-${first.notification.id}`)
          .getByTestId("inbox-state"),
      ).toContainText("Read");
      await expect(
        page.getByTestId(`mark-inbox-read-${first.notification.id}`),
      ).toBeDisabled();
      const afterReload = await buyerRequest(page, "/inbox");
      expect(
        (afterReload.body.data || []).find(
          (item: any) => item.id === first.notification.id,
        ).read_at,
      ).toBe(firstTimestamp);

      // EN/FA labels cover the new controls.
      await page
        .getByRole("button", { name: "Change language", exact: true })
        .click();
      await expect(
        page.getByTestId(`open-inbox-${second.notification.id}`),
      ).toHaveText("باز کردن");
      await expect(
        page.getByTestId(`mark-inbox-read-${second.notification.id}`),
      ).toHaveText("علامت‌گذاری به‌عنوان خوانده‌شده");
      await page
        .getByRole("button", { name: "تغییر زبان", exact: true })
        .click();
      await expect(
        page.getByTestId(`open-inbox-${second.notification.id}`),
      ).toHaveText("Open");

      // Mobile viewport keeps both controls visible without horizontal overflow.
      const originalViewport = page.viewportSize();
      await page.setViewportSize({ width: 390, height: 844 });
      const row2 = page.getByTestId(
        `inbox-item-${second.notification.id}`,
      );
      await expect(row2).toBeVisible();
      const open2 = page.getByTestId(`open-inbox-${second.notification.id}`);
      const read2 = page.getByTestId(
        `mark-inbox-read-${second.notification.id}`,
      );
      await expect(open2).toBeVisible();
      await expect(read2).toBeVisible();
      const metrics = await page.evaluate(() => ({
        scrollWidth: document.documentElement.scrollWidth,
        innerWidth: window.innerWidth,
      }));
      expect(metrics.scrollWidth).toBeLessThanOrEqual(metrics.innerWidth + 1);
      for (const control of [open2, read2]) {
        const box = await control.boundingBox();
        expect(box).not.toBeNull();
        expect(box!.x).toBeGreaterThanOrEqual(0);
        expect(box!.x + box!.width).toBeLessThanOrEqual(391);
      }
      if (originalViewport) {
        await page.setViewportSize(originalViewport);
      } else {
        await page.setViewportSize({ width: 1280, height: 800 });
      }

      // Server failure shows actionable feedback and Retry, never false success.
      await page.route(
        `**/api/v1/requirements/${second.requirement.id}`,
        async (route) => {
          if (route.request().method() === "GET") {
            await route.fulfill({
              status: 500,
              contentType: "application/json",
              body: JSON.stringify({
                success: false,
                error: "Synthetic inbox context failure",
              }),
            });
          } else {
            await route.continue();
          }
        },
      );
      await open2.click();
      const error2 = page.getByTestId(
        `inbox-context-error-${second.notification.id}`,
      );
      await expect(error2).toBeVisible();
      await expect(error2.getByRole("button", { name: "Retry" })).toBeVisible();
      await expect(page.getByTestId("requirement-preview-card")).toHaveCount(0);
      await page.unroute(`**/api/v1/requirements/${second.requirement.id}`);
      const retryResponse = page.waitForResponse(
        (response) =>
          response.request().method() === "GET" &&
          new URL(response.url()).pathname ===
            `/api/v1/requirements/${second.requirement.id}`,
      );
      await error2.getByRole("button", { name: "Retry" }).click();
      expect((await retryResponse).status()).toBe(200);
      await expect(page.getByTestId("requirement-preview-card")).toContainText(
        TEXT2,
      );

      // A double-click on Mark as read sends one mutation and keeps one first timestamp.
      const readPosts: string[] = [];
      const onRequest = (request: any) => {
        if (
          request.method() === "POST" &&
          new URL(request.url()).pathname ===
            `/api/v1/inbox/${second.notification.id}/read`
        ) {
          readPosts.push(request.url());
        }
      };
      page.on("request", onRequest);
      await read2.dblclick();
      await expect(page.locator(".live-notice")).toContainText(
        "Notification marked read.",
      );
      expect(readPosts).toHaveLength(1);
      page.off("request", onRequest);
      const readAfterDouble = await buyerRequest(page, "/inbox");
      const doubleTimestamp = (readAfterDouble.body.data || []).find(
        (item: any) => item.id === second.notification.id,
      ).read_at;
      expect(doubleTimestamp).toBeTruthy();
      const repeated = await buyerRequest(
        page,
        `/inbox/${second.notification.id}/read`,
        "POST",
        {},
      );
      expect(repeated.status).toBe(200);
      expect(repeated.body.data.read_at).toBe(doubleTimestamp);

      // Archived/abandoned requirement still opens safe historical context.
      const abandonResponse = page.waitForResponse(
        (response) =>
          isMutation(
            response,
            new RegExp(`/api/v1/requirements/${second.requirement.id}/abandon$`),
          ),
      );
      await page.getByTestId(
        `abandon-requirement-${second.requirement.id}`,
      ).click();
      expect((await abandonResponse).status()).toBe(200);
      await expect(page.locator(".live-notice")).toContainText(
        "Request abandoned.",
      );
      await page.reload();
      await expect(
        page.getByTestId(`inbox-item-${second.notification.id}`),
      ).toBeVisible();
      await expect(
        page.getByTestId(`abandon-requirement-${second.requirement.id}`),
      ).toBeDisabled();
      const archivedOpen = page.waitForResponse(
        (response) =>
          response.request().method() === "GET" &&
          new URL(response.url()).pathname ===
            `/api/v1/requirements/${second.requirement.id}`,
      );
      await page.getByTestId(`open-inbox-${second.notification.id}`).click();
      expect((await archivedOpen).status()).toBe(200);
      await expect(page.getByTestId("requirement-preview-card")).toContainText(
        TEXT2,
      );

      // Deleted target is represented by the server as NULL and shows safe details only.
      await page.reload();
      await expect(
        page.getByTestId(`inbox-item-${deleted.notification.id}`),
      ).toBeVisible();
      const deletedGets: string[] = [];
      const onDeletedRequest = (request: any) => {
        if (new URL(request.url()).pathname.includes("/api/v1/requirements/")) {
          deletedGets.push(request.url());
        }
      };
      page.on("request", onDeletedRequest);
      await page.getByTestId(`open-inbox-${deleted.notification.id}`).click();
      const deletedUnavailable = page.getByTestId(
        `inbox-context-unavailable-${deleted.notification.id}`,
      );
      await expect(deletedUnavailable).toContainText("safe details");
      await expect(
        page.getByTestId(`inbox-item-${deleted.notification.id}`),
      ).toContainText(deleted.notification.subject || "shortlist");
      await expect(page.getByTestId(`inbox-item-${deleted.notification.id}`).getByTestId("inbox-body")).toContainText(
        deleted.notification.body,
      );
      expect(deletedGets).toHaveLength(0);
      await expect(page.getByTestId("requirement-preview-card")).toHaveCount(0);
      page.off("request", onDeletedRequest);

      // Revoked/inaccessible target is revalidated by the server and cannot restore access.
      await page.route(
        `**/api/v1/requirements/${inaccessible.requirement.id}`,
        async (route) => {
          if (route.request().method() === "GET") {
            await route.fulfill({
              status: 403,
              contentType: "application/json",
              body: JSON.stringify({
                success: false,
                error: "Synthetic inaccessible requirement",
              }),
            });
          } else {
            await route.continue();
          }
        },
      );
      await page
        .getByTestId(`open-inbox-${inaccessible.notification.id}`)
        .click();
      await expect(
        page.getByTestId(
          `inbox-context-unavailable-${inaccessible.notification.id}`,
        ),
      ).toContainText("safe details");
      await expect(page.getByTestId("requirement-preview-card")).toHaveCount(0);
      await page.unroute(
        `**/api/v1/requirements/${inaccessible.requirement.id}`,
      );
    });
  });
}
