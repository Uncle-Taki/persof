import {
  test,
  expect,
  request as pwRequest,
  type APIRequestContext,
  type Browser,
  type BrowserContext,
  type Page,
} from "@playwright/test";
import {
  execFileSync,
  spawn,
  spawnSync,
  type ChildProcess,
} from "node:child_process";
import {
  appendFileSync,
  closeSync,
  existsSync,
  mkdirSync,
  openSync,
  readFileSync,
} from "node:fs";
import { join, resolve } from "node:path";

// Disposable P1-H H02 browser/operator fixture described in
// scripts/p1h_h02_browser_fixture.sql. The API uses synthetic gateway/mock
// settings and keeps no outbound send worker running. Operator dead-letter and
// raw-revision replay are exercised through the production CLI commands.
const h02 = process.env.PERSO_P1H_H02_E2E === "1";
const BASE_URL =
  process.env.PERSO_P1H_H02_BASE_URL || "http://127.0.0.1:3016";
const BACKEND_BIN = process.env.PERSO_P1H_H02_BACKEND_BIN || "";
const MONGO_HELPER = process.env.PERSO_P1H_H02_MONGO_HELPER || "";
const DATABASE_URL = process.env.PERSO_P1H_H02_DATABASE_URL || "";
const REDIS_PORT = process.env.PERSO_P1H_H02_REDIS_PORT || "56389";
const STREAM_KEY =
  process.env.PERSO_P1H_H02_STREAM_KEY || "p1h_h02:telegram:messages";
const GROUP =
  process.env.PERSO_P1H_H02_GROUP || "perso:message_workers";
const DEAD_KEY = `${STREAM_KEY}:dead`;
const ownerUsername =
  process.env.PERSO_P1H_H02_OWNER_USERNAME || "p1d_owner";
const ownerPassword =
  process.env.PERSO_P1H_H02_OWNER_PASSWORD || "p1d-owner-password-123";
const buyerPassword =
  process.env.PERSO_P1H_H02_BUYER_PASSWORD ||
  "e137a566dc8d42414e50b3b5e023cb71f74266429473cc4c";
const LOG_DIR = process.env.PERSO_P1H_H02_LOG_DIR
  ? resolve(process.env.PERSO_P1H_H02_LOG_DIR)
  : resolve(process.cwd(), "../artifacts/acceptance/p1h/logs");

const OWNER_ADMIN = "a0000000-0000-4000-8000-000000000001";
const BUYER_A = "a1111111-1111-4111-8111-111111111111";
const SOURCE_PHONE = "d0000000-0000-4000-8000-000000000011";
const SOURCE_DELETE = "d0000000-0000-4000-8000-000000000012";
const SOURCE_LINKED = "d0000000-0000-4000-8000-000000000013";
const PRODUCT_PHONE = "c0000000-0000-4000-8000-000000000011";
const PRODUCT_TABLET = "c0000000-0000-4000-8000-000000000012";
const PRODUCT_IPHONE15 = "c0000000-0000-4000-8000-000000000099";
const OFFER_LOW = "10000000-0000-4000-8000-000000000011";
const OFFER_HIGH = "10000000-0000-4000-8000-000000000012";
const OFFER_SOURCE2 = "10000000-0000-4000-8000-000000000051";
const OFFER_EXPIRED = "10000000-0000-4000-8000-000000000041";
const OFFER_DELETED = "10000000-0000-4000-8000-000000000042";
const OFFER_MISSING = "10000000-0000-4000-8000-000000000043";
const SELLER = { low: 7101, high: 7102, overCap: 7103, unknown: 7104 };
const MSG = { low: "-1000000007011_1011" };
const COMPLETE_PHONE =
  "خرید ۲ عدد آیفون ۱۵ پرو نو تا ۱۰۰۰۰۰۰۰۰ تومان هر عدد در تهران تا ۳ روز";
const CONV_SENT = "20000000-0000-4000-8000-000000000031";
const CONV_FAILED = "20000000-0000-4000-8000-000000000032";
const CONV_EXHAUSTED = "20000000-0000-4000-8000-000000000033";
const CONV_UNCERTAIN = "20000000-0000-4000-8000-000000000034";
const CONV_INVALID_EXPIRED = "20000000-0000-4000-8000-000000000041";
const CONV_INVALID_DELETED = "20000000-0000-4000-8000-000000000042";
const CONV_INVALID_MISSING = "20000000-0000-4000-8000-000000000043";
const CONV_SOURCE_DELETE = "20000000-0000-4000-8000-000000000051";
const OUTBOUND_SOURCE_DELETE = "40000000-0000-4000-8000-000000000051";

let admin: APIRequestContext;
let adminCsrf = "";

function appendLog(content: string) {
  mkdirSync(LOG_DIR, { recursive: true });
  appendFileSync(join(LOG_DIR, "h02-operator.log"), content);
}

function psql(sql: string) {
  if (!DATABASE_URL) throw new Error("PERSO_P1H_H02_DATABASE_URL is required");
  return execFileSync(
    "psql",
    [DATABASE_URL, "-v", "ON_ERROR_STOP=1", "-Atc", sql],
    { encoding: "utf8" },
  ).trim();
}

function mongo(args: string[]) {
  if (!MONGO_HELPER || !existsSync(MONGO_HELPER)) {
    throw new Error("PERSO_P1H_H02_MONGO_HELPER is required");
  }
  const out = execFileSync(MONGO_HELPER, args, {
    encoding: "utf8",
    env: process.env,
  }).trim();
  return JSON.parse(out);
}

function redis(...args: string[]) {
  return execFileSync(
    "redis-cli",
    ["-p", REDIS_PORT, ...args],
    { encoding: "utf8" },
  ).trim();
}

function deadLetters() {
  const raw = redis("--json", "XRANGE", DEAD_KEY, "-", "+");
  const parsed = JSON.parse(raw) as [string, string[]][];
  return parsed.map(([id, values]) => {
    const fields: Record<string, string> = {};
    for (let i = 0; i < values.length; i += 2) {
      fields[values[i]] = values[i + 1];
    }
    return { id, fields };
  });
}

function runCLI(command: string) {
  if (!BACKEND_BIN) throw new Error("PERSO_P1H_H02_BACKEND_BIN is required");
  const result = spawnSync(BACKEND_BIN, [command], {
    encoding: "utf8",
    env: { ...process.env, OUTREACH_ENABLED: "false" },
  });
  appendLog(
    `\n=== ${command} exit=${result.status} ===\n${result.stdout || ""}${result.stderr || ""}`,
  );
  return result;
}

function startWorker(): { proc: ChildProcess; logPath: string } {
  if (!BACKEND_BIN) throw new Error("PERSO_P1H_H02_BACKEND_BIN is required");
  mkdirSync(LOG_DIR, { recursive: true });
  const logPath = join(LOG_DIR, `h02-worker-${Date.now()}.log`);
  const fd = openSync(logPath, "a");
  const proc = spawn(BACKEND_BIN, ["worker"], {
    env: { ...process.env, OUTREACH_ENABLED: "false" },
    stdio: ["ignore", fd, fd],
  });
  closeSync(fd);
  return { proc, logPath };
}

async function stopWorker(handle: { proc: ChildProcess; logPath: string }) {
  if (handle.proc.exitCode === null) {
    handle.proc.kill("SIGTERM");
    await Promise.race([
      new Promise((resolve) => handle.proc.once("exit", resolve)),
      new Promise((resolve) => setTimeout(resolve, 5000)),
    ]);
    if (handle.proc.exitCode === null) handle.proc.kill("SIGKILL");
  }
  if (existsSync(handle.logPath)) {
    appendLog(`\n=== worker ${handle.logPath} ===\n${readFileSync(handle.logPath, "utf8")}`);
  }
}

async function waitFor<T>(
  label: string,
  check: () => T | null | undefined | false,
  timeoutMs = 45000,
): Promise<T> {
  const deadline = Date.now() + timeoutMs;
  let lastError: unknown = null;
  while (Date.now() < deadline) {
    try {
      const value = check();
      if (value) return value;
    } catch (error) {
      lastError = error;
    }
    await new Promise((resolve) => setTimeout(resolve, 500));
  }
  throw new Error(
    `timed out waiting for ${label}${lastError ? `: ${String(lastError)}` : ""}`,
  );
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
  await page.getByLabel("Username", { exact: true }).fill(username);
  await page.getByLabel("Password", { exact: true }).fill(password);
  await page.getByRole("button", { name: "Log in", exact: true }).click();
  await expect(page.locator(".live-header")).toBeVisible();
  await expect(page.getByTestId("workspace-tab-buying")).toBeVisible();
  await expect(
    page.getByRole("heading", { name: "Offers", exact: true }),
  ).toBeVisible();
}

async function secondPage(browser: Browser): Promise<{
  context: BrowserContext;
  page: Page;
}> {
  const context = await browser.newContext({ baseURL: BASE_URL });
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

async function probeSessionCookie(name: string, value: string) {
  const probe = await pwRequest.newContext({
    baseURL: BASE_URL,
    extraHTTPHeaders: { Cookie: `${name}=${value}` },
  });
  try {
    return (await probe.get("/api/v1/session")).status();
  } finally {
    await probe.dispose();
  }
}

async function sessionCookie(context: BrowserContext) {
  const cookie = (await context.cookies()).find(
    (item) => item.name === "perso_session",
  );
  expect(cookie, "perso_session cookie").toBeTruthy();
  return cookie!;
}

async function openConversation(page: Page, conversationID: string) {
  await page.goto(`/#tab=conversations&conversation=${conversationID}`);
  await expect(page.locator(".live-thread")).toBeVisible({ timeout: 15000 });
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
  await confirmPreview(page);
  const confirmed = await buyerRequest(page, `/requirements/${id}`);
  expect(confirmed.status).toBe(200);
  expect(confirmed.body.data.confirmed_version).toBe(version);
  return { id, version };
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
  await expect(page.locator(".live-thread")).toBeVisible({ timeout: 15000 });
  await page.waitForFunction(() => {
    const params = new URLSearchParams(
      window.location.hash.replace(/^#/, ""),
    );
    return params.get("conversation");
  });
  return { conversationId };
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
      new RegExp(`/api/v1/requirements/${requirementId}/shortlist$`),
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
    },
  );
  expect(result.status, JSON.stringify(result.body)).toBe(201);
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

if (h02) {
  test.describe.configure({ mode: "serial" });
  test.setTimeout(240000);

  test.beforeAll(async () => {
    admin = await pwRequest.newContext({ baseURL: BASE_URL });
    const login = await admin.post("/api/v1/auth/login", {
      data: { username: ownerUsername, password: ownerPassword },
    });
    expect(login.status()).toBe(200);
    const cookieHeader = login.headers()["set-cookie"] || "";
    adminCsrf =
      cookieHeader.match(/perso_csrf=([^;]+)/)?.[1] ||
      cookieHeader.match(/csrf=([^;]+)/)?.[1] ||
      "";
    if (!adminCsrf) {
      const session = await admin.get("/api/v1/session");
      expect(session.status()).toBe(200);
      adminCsrf = (await session.json()).data.csrf_token;
    }
  });

  test.afterAll(async () => {
    await admin?.dispose();
  });

  test("1. operator dead-letter replay creates an actionable draft, cancellation persists, and exact replay does not resend", async ({
    page,
  }) => {
    const text =
      "فروش ۱ عدد آیفون ۱۵ پرو ۲۵۶ گیگ در حد نو قیمت ۸۸ میلیون تومان تهران";
    const inserted = mongo([
      "-mode",
      "insert",
      "-chat",
      "-1000000007011",
      "-msg",
      "1201",
      "-text",
      text,
      "-age-seconds",
      "600",
      "-attempts",
      "3",
    ]);
    expect(inserted.revision_key).toMatch(/^[0-9a-f]{64}$/);

    const reconcile = runCLI("reconcile");
    expect(reconcile.status, reconcile.stderr).toBe(0);
    const exhausted = mongo([
      "-mode",
      "inspect",
      "-chat",
      "-1000000007011",
      "-msg",
      "1201",
    ]);
    expect(exhausted.reconcile_exhausted).toBe(true);
    expect(exhausted.revision_key).toBe(inserted.revision_key);

    const dead = deadLetters();
    const tombstone = dead.find(
      (entry) => entry.fields.revision_key === inserted.revision_key,
    );
    expect(tombstone).toBeTruthy();
    expect(tombstone!.fields.reason).toBe("reconcile_attempts_exhausted");
    expect(JSON.stringify(tombstone!.fields)).not.toContain(text);
    expect(
      psql(
        `SELECT count(*) FROM audit_logs WHERE action='raw.reconcile_exhausted' AND entity_type='telegram_message' AND entity_id='-1000000007011_1201:${inserted.revision_key}'`,
      ),
    ).toBe("1");

    const replay = runCLI("replay-dead");
    expect(replay.status, replay.stderr).toBe(0);
    expect(
      deadLetters().filter(
        (entry) => entry.fields.revision_key === inserted.revision_key,
      ),
    ).toHaveLength(0);
    const afterReplay = mongo([
      "-mode",
      "inspect",
      "-chat",
      "-1000000007011",
      "-msg",
      "1201",
    ]);
    expect(afterReplay.reconcile_exhausted).toBe(false);
    expect(afterReplay.reconcile_attempts).toBe(0);
    expect(afterReplay.dispatch_stream_id).not.toBe("");
    expect(afterReplay.processing_status).toBe("pending");
    expect(
      psql(
        `SELECT count(*) FROM audit_logs WHERE action='raw.dead_letter_replayed' AND entity_id='-1000000007011_1201:${inserted.revision_key}'`,
      ),
    ).toBe("1");

    // Production worker consumes the replayed stream entry and creates the
    // offer plus an actionable listing-intake draft for buyer A.
    const worker = startWorker();
    let createdConversation = "";
    try {
      createdConversation = await waitFor("worker draft conversation", () => {
        const id = psql(
          `SELECT c.id FROM conversations c JOIN offers o ON o.id=c.offer_id WHERE o.source_message_id='-1000000007011_1201' AND c.owner_id='${BUYER_A}' AND c.state='AWAITING_APPROVAL' ORDER BY c.created_at DESC LIMIT 1`,
        );
        if (!id) return null;
        const raw = mongo([
          "-mode",
          "inspect",
          "-chat",
          "-1000000007011",
          "-msg",
          "1201",
        ]);
        if (raw.processing_status !== "processed") return null;
        return id;
      });
    } finally {
      await stopWorker(worker);
    }
    expect(createdConversation).toMatch(
      /^[0-9a-f-]{36}$/i,
    );

    await signIn(page, "p1d_buyer_a", buyerPassword);
    await openConversation(page, createdConversation);
    await expect(page.locator(".live-thread h2")).toContainText(
      "iPhone 15 Pro",
    );
    await expect(page.getByTestId("conversation-state")).toHaveText(
      "Awaiting approval",
    );
    await expect(page.getByTestId("contact-approval")).toBeVisible();
    await expect(page.getByTestId("contact-approval").locator("textarea")).not.toHaveValue("");

    const cancelResponse = page.waitForResponse((response) =>
      isMutation(
        response,
        new RegExp(`/api/v1/conversations/${createdConversation}/close$`),
      ),
    );
    await page.getByTestId("cancel-conversation").click();
    expect((await cancelResponse).status()).toBe(200);
    await expect(page.locator(".live-notice")).toContainText(
      "Conversation cancelled.",
    );
    await expect(page.getByTestId("conversation-state")).toHaveText(
      "Cancelled by operator",
    );
    await expect(page.getByTestId("contact-approval")).toHaveCount(0);

    // Exact raw replay after cancellation: the watermark already contains this
    // raw revision, so the operator command audits and drops the tombstone
    // without publishing another stream entry or creating a new draft.
    const beforeExact = mongo([
      "-mode",
      "inspect",
      "-chat",
      "-1000000007011",
      "-msg",
      "1201",
    ]);
    const streamBefore = Number(redis("XLEN", STREAM_KEY));
    execFileSync(
      "redis-cli",
      [
        "-p",
        REDIS_PORT,
        "XADD",
        DEAD_KEY,
        "*",
        "original_id",
        "-1000000007011_1201",
        "group",
        GROUP,
        "reason",
        "reconcile_attempts_exhausted",
        "chat_id",
        "-1000000007011",
        "msg_id",
        "1201",
        "revision_at",
        beforeExact.revision_at,
        "revision_key",
        beforeExact.revision_key,
        "tombstone_key",
        beforeExact.revision_key,
      ],
      { encoding: "utf8" },
    );
    const exactReplay = runCLI("replay-dead");
    expect(exactReplay.status, exactReplay.stderr).toBe(0);
    expect(
      psql(
        `SELECT count(*) FROM audit_logs WHERE action='raw.dead_letter_already_committed' AND entity_id='-1000000007011_1201:${beforeExact.revision_key}'`,
      ),
    ).toBe("1");
    expect(Number(redis("XLEN", STREAM_KEY))).toBe(streamBefore);
    expect(
      deadLetters().filter(
        (entry) => entry.fields.revision_key === beforeExact.revision_key,
      ),
    ).toHaveLength(0);
    const afterExact = mongo([
      "-mode",
      "inspect",
      "-chat",
      "-1000000007011",
      "-msg",
      "1201",
    ]);
    expect(afterExact.processing_status).toBe("processed");
    expect(afterExact.dispatch_stream_id).toBe(
      beforeExact.dispatch_stream_id,
    );
    expect(
      psql(
        `SELECT count(*) FROM conversations c JOIN offers o ON o.id=c.offer_id WHERE c.product_id='${PRODUCT_IPHONE15}' AND o.source_message_id='-1000000007011_1201' AND c.owner_id='${BUYER_A}'`,
      ),
    ).toBe("1");
    expect(
      psql(
        `SELECT count(*) FROM offers WHERE product_id='${PRODUCT_IPHONE15}' AND source_message_id='-1000000007011_1201'`,
      ),
    ).toBe("1");

    await page.reload();
    await expect(page.locator(".live-thread")).toBeVisible({ timeout: 15000 });
    await expect(page.getByTestId("conversation-state")).toHaveText(
      "Cancelled by operator",
    );
    await expect(page.getByTestId("contact-approval")).toHaveCount(0);
  });

  test("2. offers pagination, sort/filter actions, refresh, empty-state link, history and bookmark filter persistence", async ({
    page,
  }) => {
    await signIn(page, "p1d_buyer_a", buyerPassword);
    const offersProbe = await buyerRequest(page, "/offers?limit=1");
    const totalOffers = Number(offersProbe.body.meta.total);
    expect(totalOffers).toBeGreaterThanOrEqual(31);
    await expect(page.locator(".live-result-count")).toContainText(
      String(totalOffers),
    );
    await expect(page.locator(".live-offer")).toHaveCount(20);
    await expect(page.locator(".live-pagination")).toContainText(
      `1–20 / ${totalOffers}`,
    );

    const nextResponse = page.waitForResponse(
      (response) =>
        response.request().method() === "GET" &&
        /\/api\/v1\/offers\?/.test(response.url()) &&
        new URL(response.url()).searchParams.get("offset") === "20",
    );
    await page
      .locator(".live-pagination")
      .getByRole("button", { name: "Next", exact: true })
      .click();
    await nextResponse;
    await expect(page.locator(".live-offer")).toHaveCount(totalOffers - 20);
    await expect(page.locator(".live-pagination")).toContainText(
      `21–${totalOffers} / ${totalOffers}`,
    );

    const previousResponse = page.waitForResponse(
      (response) =>
        response.request().method() === "GET" &&
        /\/api\/v1\/offers\?/.test(response.url()) &&
        new URL(response.url()).searchParams.get("offset") === "0",
    );
    await page
      .locator(".live-pagination")
      .getByRole("button", { name: "Previous", exact: true })
      .click();
    await previousResponse;
    await expect(page.locator(".live-offer")).toHaveCount(20);

    const sortResponse = page.waitForResponse(
      (response) =>
        response.request().method() === "GET" &&
        /\/api\/v1\/offers\?/.test(response.url()) &&
        new URL(response.url()).searchParams.get("sort_by") ===
          "highest_price",
    );
    await page.getByLabel("Sort", { exact: true }).selectOption("highest_price");
    await sortResponse;
    const firstCard = page.locator(".live-offer").first();
    await expect(firstCard).toContainText("140,000,000");
    await expect(
      firstCard.getByRole("button", { name: "Compare", exact: true }),
    ).toBeVisible();
    await expect(
      firstCard.getByRole("button", { name: "Filter", exact: true }),
    ).toBeVisible();

    const phoneProbe = await buyerRequest(
      page,
      `/offers?limit=1&product_id=${PRODUCT_PHONE}`,
    );
    const phoneTotal = Number(phoneProbe.body.meta.total);
    expect(phoneTotal).toBeGreaterThanOrEqual(20);
    const filterResponse = page.waitForResponse(
      (response) =>
        response.request().method() === "GET" &&
        /\/api\/v1\/offers\?/.test(response.url()) &&
        new URL(response.url()).searchParams.get("product_id") ===
          PRODUCT_PHONE,
    );
    await firstCard
      .getByRole("button", { name: "Filter", exact: true })
      .click();
    await filterResponse;
    await expect(page.locator(".live-result-count")).toContainText(
      String(phoneTotal),
    );
    await expect(page.locator(".live-pagination")).toContainText(
      `1–20 / ${phoneTotal}`,
    );
    await expect(page.locator(".live-offer")).toHaveCount(20);

    const resetResponse = page.waitForResponse(
      (response) =>
        response.request().method() === "GET" &&
        /\/api\/v1\/offers\?/.test(response.url()) &&
        !new URL(response.url()).searchParams.has("product_id") &&
        !new URL(response.url()).searchParams.has("search"),
    );
    await page.getByTestId("workspace-tab-offers").click();
    await resetResponse;
    await expect(page.locator(".live-result-count")).toContainText(
      String(totalOffers),
    );

    const searchResponse = page.waitForResponse(
      (response) =>
        response.request().method() === "GET" &&
        /\/api\/v1\/offers\?/.test(response.url()) &&
        new URL(response.url()).searchParams.get("search") ===
          "p1h-no-such-product-xyz",
    );
    await page
      .locator("#offers-search")
      .fill("p1h-no-such-product-xyz");
    await searchResponse;
    await expect(
      page.getByRole("heading", { name: "No matching offers found" }),
    ).toBeVisible();
    const clearResponse = page.waitForResponse(
      (response) =>
        response.request().method() === "GET" &&
        /\/api\/v1\/offers\?/.test(response.url()) &&
        !new URL(response.url()).searchParams.has("search"),
    );
    await page.getByRole("button", { name: "Clear filters", exact: true }).click();
    await clearResponse;
    await expect(page.locator("#offers-search")).toHaveValue("");
    await expect(page.locator(".live-offer")).toHaveCount(20);

    // Reset the non-default sort so hash-route synchronization does not add a
    // second history entry while exercising back/forward across tabs.
    const bestSortResponse = page.waitForResponse(
      (response) =>
        response.request().method() === "GET" &&
        /\/api\/v1\/offers\?/.test(response.url()) &&
        new URL(response.url()).searchParams.get("sort_by") === "best_offer",
    );
    await page.getByLabel("Sort", { exact: true }).selectOption("best_offer");
    await bestSortResponse;

    // Explicit Refresh plus disclosed synthetic empty-offers route to exercise
    // the unfiltered empty state and its View sources link.
    await page.route("**/api/v1/offers?*", async (route) => {
      if (route.request().method() === "GET") {
        await route.fulfill({
          status: 200,
          contentType: "application/json",
          body: JSON.stringify({
            success: true,
            data: [],
            meta: { total: 0, limit: 20, offset: 0 },
          }),
        });
      } else {
        await route.continue();
      }
    });
    const refreshResponse = page.waitForResponse(
      (response) =>
        response.request().method() === "GET" &&
        /\/api\/v1\/offers\?/.test(response.url()),
    );
    await page
      .getByRole("button", { name: "Refresh", exact: true })
      .click();
    await refreshResponse;
    await expect(
      page.getByRole("heading", { name: "No offers yet" }),
    ).toBeVisible();
    await page.getByRole("button", { name: "View sources", exact: true }).click();
    await expect(page).toHaveURL(/#tab=sources/);
    await expect(
      page.getByRole("heading", { name: "Sources", exact: true }),
    ).toBeVisible();
    await page.goBack();
    await expect(page).toHaveURL(/#tab=offers/);
    await expect(
      page.getByRole("heading", { name: "Offers", exact: true }),
    ).toBeVisible();
    await page.goForward();
    await expect(page).toHaveURL(/#tab=sources/);
    await expect(
      page.getByRole("heading", { name: "Sources", exact: true }),
    ).toBeVisible();
    await page.unroute("**/api/v1/offers?*");
    const restoredResponse = page.waitForResponse(
      (response) =>
        response.request().method() === "GET" &&
        /\/api\/v1\/offers\?/.test(response.url()),
    );
    await page.getByTestId("workspace-tab-offers").click();
    await restoredResponse;
    await expect(page.locator(".live-offer")).toHaveCount(20);

    // Bookmark a product in the catalog picker and save filters through the
    // existing Filters form; persistence survives reload.
    await page.getByTestId("workspace-tab-interests").click();
    await expect(
      page.getByRole("heading", { name: "Bookmarks", exact: true }),
    ).toBeVisible();
    const bookmarkResponse = page.waitForResponse((response) =>
      isMutation(response, /\/api\/v1\/interests$/, "POST"),
    );
    await page.getByRole("button", { name: "Add product", exact: true }).click();
    const pickerOption = page
      .locator(".live-product-option")
      .filter({ has: page.getByText("تبلت سامسونگ", { exact: true }) });
    await expect(pickerOption).toBeVisible();
    await pickerOption.getByRole("button", { name: "Add", exact: true }).click();
    expect((await bookmarkResponse).status()).toBe(201);
    await expect(page.locator(".live-notice")).toContainText("Interest saved.");
    await page.getByRole("button", { name: "Close / بستن" }).click();
    const tabletCard = page
      .locator(".live-catalog-card")
      .filter({ has: page.getByRole("heading", { name: "تبلت سامسونگ" }) });
    await expect(tabletCard).toBeVisible();
    await tabletCard.locator("details.live-interest-options summary").click();
    await tabletCard
      .getByLabel("Max price in Toman", { exact: true })
      .fill("50000000");
    await tabletCard
      .getByLabel("Min quantity in unit", { exact: true })
      .fill("2");
    await tabletCard
      .getByLabel("Preferred city", { exact: true })
      .fill("تهران");
    await expect(tabletCard).toContainText("Unsaved changes");
    const interestsBefore = await buyerRequest(page, "/interests");
    const tabletInterest = (interestsBefore.body.data || []).find(
      (item: any) => item.product_id === PRODUCT_TABLET,
    );
    expect(tabletInterest).toBeTruthy();
    const saveResponse = page.waitForResponse((response) =>
      isMutation(
        response,
        new RegExp(`/api/v1/interests/${tabletInterest.id}$`),
        "PATCH",
      ),
    );
    await tabletCard
      .getByRole("button", { name: "Save filters", exact: true })
      .click();
    expect((await saveResponse).status()).toBe(200);
    await expect(page.locator(".live-notice")).toContainText(
      "Interest filters saved.",
    );
    await expect(tabletCard).toContainText("Active");
    await page.reload();
    await expect(page.locator(".live-header")).toBeVisible();
    await page.getByTestId("workspace-tab-interests").click();
    const reloadedCard = page
      .locator(".live-catalog-card")
      .filter({ has: page.getByRole("heading", { name: "تبلت سامسونگ" }) });
    await reloadedCard.locator("details.live-interest-options summary").click();
    await expect(
      reloadedCard.getByLabel("Max price in Toman", { exact: true }),
    ).toHaveValue("50000000");
    await expect(
      reloadedCard.getByLabel("Min quantity in unit", { exact: true }),
    ).toHaveValue("2");
    await expect(
      reloadedCard.getByLabel("Preferred city", { exact: true }),
    ).toHaveValue("تهران");
    const persisted = await buyerRequest(page, "/interests");
    expect(
      (persisted.body.data || []).find(
        (item: any) => item.product_id === PRODUCT_TABLET,
      ),
    ).toMatchObject({
      max_price_amount: 50000000,
      min_quantity: 2,
      preferred_city: "تهران",
    });

    // Mobile conditional navigation and overflow on the offers surface.
    await page.setViewportSize({ width: 390, height: 844 });
    await page
      .locator(".live-bottom-nav")
      .getByRole("button", { name: "Offers", exact: true })
      .click();
    await expect(page.locator(".live-offer").first()).toBeVisible();
    const metrics = await page.evaluate(() => ({
      scrollWidth: document.documentElement.scrollWidth,
      innerWidth: window.innerWidth,
    }));
    expect(metrics.scrollWidth).toBeLessThanOrEqual(metrics.innerWidth + 1);
    await expect(page.locator(".live-bottom-nav")).toBeVisible();
    await expect(page.locator(".live-bottom-nav button")).toHaveCount(6);
    await page.setViewportSize({ width: 1280, height: 800 });
  });

  test("3. account fetch retry, required login validation, password change/reset session consequences, and crawl dialog validation", async ({
    page,
    browser,
  }) => {
    const { context: loginContext, page: loginPage } = await secondPage(browser);
    await loginPage.addInitScript(() =>
      localStorage.setItem("perso.language", "en"),
    );
    let sessionFail = true;
    await loginPage.route("**/api/v1/session", async (route) => {
      if (route.request().method() === "GET" && sessionFail) {
        await route.fulfill({
          status: 500,
          contentType: "application/json",
          body: JSON.stringify({
            success: false,
            error: "Synthetic session unavailable",
          }),
        });
      } else {
        await route.continue();
      }
    });
    await loginPage.goto("/");
    const sessionAlert = loginPage
      .getByRole("alert")
      .filter({ hasText: "Synthetic session unavailable" });
    await expect(sessionAlert).toBeVisible();
    sessionFail = false;
    await sessionAlert
      .getByRole("button", { name: "Retry", exact: true })
      .click();
    await expect(
      loginPage.getByRole("heading", { name: "Log in", exact: true }),
    ).toBeVisible();
    await expect(loginPage.getByLabel("Username", { exact: true })).toBeVisible();

    let loginPosts = 0;
    loginPage.on("request", (request) => {
      if (
        new URL(request.url()).pathname === "/api/v1/auth/login" &&
        request.method() === "POST"
      ) {
        loginPosts++;
      }
    });
    await loginPage
      .getByRole("button", { name: "Log in", exact: true })
      .click();
    expect(loginPosts).toBe(0);
    expect(
      await loginPage
        .locator("#username")
        .evaluate((element) => !(element as HTMLInputElement).checkValidity()),
    ).toBe(true);

    await signIn(page, ownerUsername, ownerPassword);
    await page.route("**/api/v1/users", async (route) => {
      if (route.request().method() === "GET" && sessionFail === false) {
        await route.fulfill({
          status: 500,
          contentType: "application/json",
          body: JSON.stringify({
            success: false,
            error: "Synthetic accounts unavailable",
          }),
        });
      } else {
        await route.continue();
      }
    });
    await page.getByTestId("workspace-tab-settings").click();
    await expect(
      page.getByRole("heading", { name: "User management", exact: true }),
    ).toBeVisible();
    const usersAlert = page
      .getByRole("alert")
      .filter({ hasText: "Synthetic accounts unavailable" });
    await expect(usersAlert).toBeVisible();
    await page.unroute("**/api/v1/users");
    await usersAlert
      .getByRole("button", { name: "Retry", exact: true })
      .click();
    await expect(
      page.locator(".live-user-row").filter({ hasText: "p1d_buyer_a" }),
    ).toBeVisible();

    const createForm = page
      .locator("form.live-account-form")
      .filter({
        has: page.getByRole("heading", { name: "Create account", exact: true }),
      });
    await createForm.getByLabel("New username", { exact: true }).fill("p1h_pw_buyer");
    await createForm
      .getByLabel("New display name", { exact: true })
      .fill("P1-H Password Buyer");
    await createForm
      .getByLabel("New email", { exact: true })
      .fill("p1h_pw_buyer@example.invalid");
    await createForm
      .locator("label")
      .filter({ hasText: "New role" })
      .locator("select")
      .selectOption("buyer");
    const initialPassword = "p1h-initial-pass-123";
    await createForm
      .getByLabel("Initial password", { exact: true })
      .fill(initialPassword);
    const createResponse = page.waitForResponse((response) =>
      isMutation(response, /\/api\/v1\/users$/, "POST"),
    );
    await createForm
      .getByRole("button", { name: "Create user", exact: true })
      .click();
    expect([200, 201]).toContain((await createResponse).status());
    await expect(
      page.locator(".live-panel").filter({ hasText: "User management" }),
    ).toContainText("p1h_pw_buyer");
    const users = await adminRequest("GET", "/api/v1/users");
    const createdUser = (users.body.data || []).find(
      (item: any) => item.username === "p1h_pw_buyer",
    );
    expect(createdUser).toBeTruthy();
    expect(createdUser.role).toBe("buyer");

    await loginPage
      .getByLabel("Username", { exact: true })
      .fill("p1h_pw_buyer");
    await loginPage
      .getByLabel("Password", { exact: true })
      .fill(initialPassword);
    await loginPage
      .getByRole("button", { name: "Log in", exact: true })
      .click();
    await expect(loginPage.locator(".live-header")).toBeVisible();

    // New accounts default to Persian preferences; switch language through the
    // existing Preferences form so the rest of this English-labelled scenario
    // also verifies preference persistence for the synthetic user.
    await loginPage.getByTestId("workspace-tab-settings").click();
    const prefsForm = loginPage
      .locator("form.live-account-form")
      .filter({ has: loginPage.locator('option[value="en"]') });
    await prefsForm
      .locator("select")
      .filter({ has: loginPage.locator('option[value="en"]') })
      .selectOption("en");
    await prefsForm.getByRole("button").click();
    await expect(
      loginPage.getByRole("heading", { name: "Change password", exact: true }),
    ).toBeVisible();

    const initialCookie = await sessionCookie(loginContext);
    const changePanel = loginPage.locator("section.live-panel").filter({
      has: loginPage.getByRole("heading", {
        name: "Change password",
        exact: true,
      }),
    });
    await expect(changePanel).toBeVisible();
    let passwordPosts = 0;
    loginPage.on("request", (request) => {
      if (
        new URL(request.url()).pathname === "/api/v1/me/password" &&
        request.method() === "POST"
      ) {
        passwordPosts++;
      }
    });
    await changePanel
      .getByLabel("Current password", { exact: true })
      .fill(initialPassword);
    const newPasswordInput = changePanel.getByLabel("New password", {
      exact: true,
    });
    await newPasswordInput.fill("short");
    await changePanel
      .getByRole("button", { name: "Change password", exact: true })
      .click();
    expect(passwordPosts).toBe(0);
    expect(
      await newPasswordInput.evaluate((element) =>
        (element as HTMLInputElement).validationMessage.includes("8–64"),
      ),
    ).toBe(true);
    const changedPassword = "p1h-changed-pass-456";
    await newPasswordInput.fill(changedPassword);
    const changeResponse = loginPage.waitForResponse((response) =>
      isMutation(response, /\/api\/v1\/me\/password$/, "POST"),
    );
    await changePanel
      .getByRole("button", { name: "Change password", exact: true })
      .click();
    expect((await changeResponse).status()).toBe(200);
    await expect(
      loginPage.getByRole("heading", { name: "Log in", exact: true }),
    ).toBeVisible();
    expect(
      await probeSessionCookie(initialCookie.name, initialCookie.value),
    ).toBe(401);

    await loginPage
      .getByLabel("Username", { exact: true })
      .fill("p1h_pw_buyer");
    await loginPage
      .getByLabel("Password", { exact: true })
      .fill(initialPassword);
    await loginPage
      .getByRole("button", { name: "Log in", exact: true })
      .click();
    await expect(
      loginPage.locator(".live-error-text").filter({
        hasText: "invalid username or password",
      }),
    ).toBeVisible();
    await loginPage
      .getByLabel("Password", { exact: true })
      .fill(changedPassword);
    await loginPage
      .getByRole("button", { name: "Log in", exact: true })
      .click();
    await expect(loginPage.locator(".live-header")).toBeVisible();
    const changedCookie = await sessionCookie(loginContext);

    const userRow = page
      .locator(".live-user-row")
      .filter({ hasText: "p1h_pw_buyer" });
    await userRow.getByRole("button").click();
    const editForm = page
      .locator("form.live-account-form")
      .filter({
        has: page.getByRole("heading", {
          name: /Edit account: p1h_pw_buyer/,
        }),
      });
    await expect(editForm).toBeVisible();
    await editForm
      .getByLabel("Account display name", { exact: true })
      .fill("Temporary changed name");
    await editForm
      .getByRole("button", { name: "Cancel", exact: true })
      .click();
    await expect(editForm).toHaveCount(0);
    await expect(userRow).toContainText("P1-H Password Buyer");
    await expect(userRow).not.toContainText("Temporary changed name");

    await userRow.getByRole("button").click();
    const editAgain = page
      .locator("form.live-account-form")
      .filter({
        has: page.getByRole("heading", {
          name: /Edit account: p1h_pw_buyer/,
        }),
      });
    const resetInput = editAgain.getByLabel("Reset password", { exact: true });
    const resetButton = editAgain.getByRole("button", {
      name: "Reset password and revoke sessions",
      exact: true,
    });
    await resetInput.fill("short");
    await expect(resetButton).toBeDisabled();
    const resetPassword = "p1h-reset-pass-789";
    await resetInput.fill(resetPassword);
    await expect(resetButton).toBeEnabled();
    const resetResponse = page.waitForResponse((response) =>
      isMutation(
        response,
        new RegExp(`/api/v1/users/${createdUser.id}/reset-password$`),
        "POST",
      ),
    );
    await resetButton.click();
    expect((await resetResponse).status()).toBe(200);
    await expect(
      page.locator(".live-panel").filter({ hasText: "User management" }),
    ).toContainText("Changes saved.");
    expect(
      await probeSessionCookie(changedCookie.name, changedCookie.value),
    ).toBe(401);
    await loginPage.reload();
    await expect(
      loginPage.getByRole("heading", { name: "Log in", exact: true }),
    ).toBeVisible();
    await loginPage
      .getByLabel("Username", { exact: true })
      .fill("p1h_pw_buyer");
    await loginPage
      .getByLabel("Password", { exact: true })
      .fill(changedPassword);
    await loginPage
      .getByRole("button", { name: "Log in", exact: true })
      .click();
    await expect(
      loginPage.locator(".live-error-text").filter({
        hasText: "invalid username or password",
      }),
    ).toBeVisible();
    await loginPage
      .getByLabel("Password", { exact: true })
      .fill(resetPassword);
    await loginPage
      .getByRole("button", { name: "Log in", exact: true })
      .click();
    await expect(loginPage.locator(".live-header")).toBeVisible();
    await expect(loginPage.getByTestId("workspace-tab-buying")).toBeVisible();
    await loginContext.close();

    await page.getByTestId("workspace-tab-sources").click();
    const sourceCard = page
      .locator(".live-source-card")
      .filter({
        has: page.getByRole("heading", {
          name: "P1-D Authorized Source",
          exact: true,
        }),
      });
    await expect(sourceCard).toBeVisible();
    const crawlButton = sourceCard.getByRole("button", {
      name: "Crawl history",
      exact: true,
    });
    await expect(crawlButton).toBeEnabled({ timeout: 15000 });
    await crawlButton.click();
    const dialog = page.getByRole("dialog");
    await expect(
      dialog.getByRole("heading", { name: "Crawl history", exact: true }),
    ).toBeVisible();
    const dateInput = dialog.getByLabel("Gregorian start date (YYYY-MM-DD)", {
      exact: true,
    });
    const startButton = dialog.getByRole("button", {
      name: "Start crawl",
      exact: true,
    });
    await expect(startButton).toBeEnabled();
    await dateInput.fill("");
    await expect(startButton).toBeDisabled();
    await dateInput.fill("2999-01-01");
    await expect(startButton).toBeDisabled();
    await dateInput.fill("2025-05-01");
    await expect(startButton).toBeEnabled();
    await page.keyboard.press("Escape");
    await expect(dialog).toHaveCount(0);
    await expect(crawlButton).toBeFocused();
  });

  test("4. sent/failed/exhausted/uncertain delivery presentation and invalidated listing history", async ({
    page,
    browser,
  }) => {
    await signIn(page, "p1d_buyer_a", buyerPassword);

    await openConversation(page, CONV_SENT);
    const sent = page.locator('.live-message[data-delivery-status="sent"]');
    await expect(sent).toHaveCount(1);
    await expect(sent).toContainText("P1-H confirmed sent fixture message");
    await expect(sent.locator(".live-delivery-state")).toHaveText("Sent");
    await expect(sent.locator(".live-delivery-confirmed")).toHaveText(
      "Confirmed sent",
    );
    await expect(page.locator(".live-delivery-failure-alert")).toHaveCount(0);

    await openConversation(page, CONV_FAILED);
    const failed = page.locator('.live-message[data-delivery-status="failed"]');
    await expect(failed).toHaveCount(1);
    await expect(failed.locator(".live-delivery-state")).toHaveText(
      "Failed — retry pending",
    );
    await expect(failed).toContainText("telegram gateway unreachable");
    await expect(failed.locator(".live-delivery-confirmed")).toHaveCount(0);
    const failureAlert = page.locator(".live-delivery-failure-alert");
    await expect(failureAlert).toContainText("Telegram delivery failure");
    await expect(failureAlert).toContainText("telegram gateway unreachable");
    const recheckResponse = page.waitForResponse((response) =>
      isMutation(
        response,
        new RegExp(`/api/v1/conversations/${CONV_FAILED}$`),
        "GET",
      ),
    );
    await failureAlert
      .getByRole("button", { name: "Recheck", exact: true })
      .click();
    expect((await recheckResponse).status()).toBe(200);
    await expect(failureAlert).toBeVisible();
    await expect(
      page.getByRole("button", { name: "Resume", exact: true }),
    ).toHaveCount(0);

    await openConversation(page, CONV_EXHAUSTED);
    const exhausted = page.locator(
      '.live-message[data-delivery-status="exhausted"]',
    );
    await expect(exhausted).toHaveCount(1);
    await expect(exhausted.locator(".live-delivery-state")).toHaveText(
      "Exhausted — retries ended",
    );
    await expect(exhausted).toContainText(
      "Retries are exhausted; no automatic resend will occur.",
    );
    await expect(exhausted).toContainText("telegram gateway unavailable");
    await expect(exhausted.locator(".live-delivery-confirmed")).toHaveCount(0);
    await expect(page.locator(".live-delivery-failure-alert")).toBeVisible();
    await expect(
      page.getByRole("button", { name: "Resume", exact: true }),
    ).toHaveCount(0);

    await openConversation(page, CONV_UNCERTAIN);
    const uncertain = page.locator(
      '.live-message[data-delivery-status="uncertain"]',
    );
    await expect(uncertain).toHaveCount(1);
    await expect(uncertain.locator(".live-delivery-state")).toHaveText(
      "Uncertain — needs review",
    );
    await expect(uncertain.locator(".live-delivery-uncertain")).toHaveText(
      "Not shown as sent",
    );
    await expect(uncertain).toContainText(
      "Uncertainty reason: Parked for supervised review",
    );
    await expect(uncertain).toContainText(
      "Delivery is uncertain and requires operator review.",
    );
    await expect(uncertain.locator(".live-delivery-confirmed")).toHaveCount(0);
    await expect(page.locator(".live-delivery-failure-alert")).toContainText(
      "Delivery outcome requires review",
    );
    await expect(
      page.locator('[data-testid^="delivery-disposition-"]'),
    ).toHaveCount(0);

    await openConversation(page, CONV_INVALID_EXPIRED);
    const invalidExpired = page.getByTestId("conversation-invalidated");
    await expect(invalidExpired).toBeVisible();
    await expect(invalidExpired).toContainText(
      "This conversation is invalidated and shown for history only.",
    );
    await expect(invalidExpired).toContainText("Listing expired");
    await expect(invalidExpired).not.toContainText("listing_expired");
    await expect(invalidExpired).toContainText(
      "No new action is permitted from this page.",
    );
    await expect(page.getByTestId("conversation-state")).toHaveText("Closed");
    await expect(page.getByTestId("cancel-conversation")).toHaveCount(0);

    await openConversation(page, CONV_INVALID_DELETED);
    await expect(page.getByTestId("conversation-invalidated")).toContainText(
      "Listing deleted",
    );
    await expect(page.getByTestId("conversation-invalidated")).not.toContainText(
      "listing_deleted",
    );

    await openConversation(page, CONV_INVALID_MISSING);
    await expect(page.getByTestId("conversation-invalidated")).toContainText(
      "Source message missing after reconciliation",
    );
    await expect(page.getByTestId("conversation-invalidated")).not.toContainText(
      "source_message_missing_after_reconciliation",
    );

    const offerList = await buyerRequest(page, "/offers?limit=100");
    expect(offerList.status).toBe(200);
    const offerIDs = new Set(
      (offerList.body.data || []).map((row: any) => row.offer.id),
    );
    expect(offerIDs.has(OFFER_EXPIRED)).toBe(false);
    expect(offerIDs.has(OFFER_DELETED)).toBe(false);
    expect(offerIDs.has(OFFER_MISSING)).toBe(false);

    await page
      .locator(".live-thread")
      .getByRole("button", { name: "All conversations", exact: true })
      .click();
    for (const [id, expected] of [
      [CONV_INVALID_EXPIRED, "Invalidated"],
      [CONV_INVALID_DELETED, "Invalidated"],
      [CONV_INVALID_MISSING, "Invalidated"],
    ] as const) {
      await expect(page.getByTestId(`conversation-row-state-${id}`)).toHaveText(
        expected,
      );
    }

    // Admin sees uncertain disposition controls, enabled only with evidence,
    // and the buyer page remains usable on a mobile viewport.
    const { context: adminContext, page: adminPage } = await secondPage(browser);
    await signIn(adminPage, ownerUsername, ownerPassword);
    await openConversation(adminPage, CONV_UNCERTAIN);
    const disposition = adminPage.locator(
      '[data-testid^="delivery-disposition-"]',
    );
    await expect(disposition).toHaveCount(1);
    await expect(
      disposition.getByLabel("Operator evidence", { exact: true }),
    ).toBeVisible();
    const confirmSent = disposition.getByRole("button", {
      name: "Confirm sent",
      exact: true,
    });
    const confirmNotSent = disposition.getByRole("button", {
      name: "Confirm not sent",
      exact: true,
    });
    await expect(confirmSent).toBeDisabled();
    await expect(confirmNotSent).toBeDisabled();
    await disposition
      .getByLabel("Operator evidence", { exact: true })
      .fill("Synthetic evidence reviewed without mutating fixture state");
    await expect(confirmSent).toBeEnabled();
    await expect(confirmNotSent).toBeEnabled();
    await adminContext.close();

    await page.setViewportSize({ width: 390, height: 844 });
    await openConversation(page, CONV_UNCERTAIN);
    const metrics = await page.evaluate(() => ({
      scrollWidth: document.documentElement.scrollWidth,
      innerWidth: window.innerWidth,
    }));
    expect(metrics.scrollWidth).toBeLessThanOrEqual(metrics.innerWidth + 1);
    await expect(page.locator(".live-bottom-nav")).toBeVisible();
    await page.setViewportSize({ width: 1280, height: 800 });
  });

  test("5. reject evidence, repeated contact/counter submission, and declined/abandoned/conflicting outcomes", async ({
    page,
  }) => {
    await signIn(page, "p1d_buyer_a", buyerPassword);
    const requirement = await createConfirmedRequirement(
      page,
      COMPLETE_PHONE,
    );
    await buildShortlist(page);
    const c1 = await openAvailability(page, OFFER_LOW);
    await approveGreeting(page, "P1-H rejected evidence greeting");
    const claim = await createClaim(page, c1.conversationId, {
      offerId: OFFER_LOW,
      sellerId: SELLER.low,
      sourceMessageId: MSG.low,
      field: "availability",
      valueText: "available",
    });
    await reloadConversation(page);
    const claimRow = page.getByTestId(`claim-row-${claim.id}`);
    await expect(claimRow).toBeVisible();
    const rejectResponse = page.waitForResponse((response) =>
      isMutation(
        response,
        new RegExp(`/api/v1/claims/${claim.id}/review$`),
      ),
    );
    await claimRow.getByRole("button", { name: "Reject", exact: true }).click();
    expect((await rejectResponse).status()).toBe(200);
    await expect(page.locator(".live-notice")).toContainText(
      "Evidence rejected.",
    );
    await expect(page.getByTestId(`claim-row-${claim.id}`)).toContainText(
      "Rejected",
    );
    await expect(page.getByTestId(`claim-row-${claim.id}`)).toContainText(
      "Review note: owner rejected conversation evidence",
    );
    await reloadConversation(page);
    await expect(page.getByTestId(`claim-row-${claim.id}`)).toContainText(
      "Rejected",
    );
    const claims = await buyerRequest(
      page,
      `/conversations/${c1.conversationId}/claims`,
    );
    expect(
      (claims.body.data || []).find((item: any) => item.id === claim.id),
    ).toMatchObject({
      status: "rejected",
      review_note: "owner rejected conversation evidence",
    });
    const repeatReview = await buyerRequest(
      page,
      `/claims/${claim.id}/review`,
      "POST",
      { approve: false, note: "repeat reject", version: claim.version },
    );
    expect(repeatReview.status).toBeGreaterThanOrEqual(400);

    let outcomePosts = 0;
    const onOutcomeRequest = (request: { url(): string; method(): string }) => {
      if (
        new URL(request.url()).pathname ===
          `/api/v1/conversations/${c1.conversationId}/outcome` &&
        request.method() === "POST"
      ) {
        outcomePosts++;
      }
    };
    page.on("request", onOutcomeRequest);
    await page
      .locator("#outcome-note")
      .fill("Owner declined after inspection");
    const declineResponse = page.waitForResponse((response) =>
      isMutation(
        response,
        new RegExp(`/api/v1/conversations/${c1.conversationId}/outcome$`),
      ),
    );
    await page.getByTestId("report-outcome-declined").dblclick();
    expect((await declineResponse).status()).toBe(200);
    await expect(page.locator(".live-notice")).toContainText(
      "Outcome recorded.",
    );
    await expect(page.getByTestId("conversation-state")).toHaveText("Declined");
    await expect(page.getByTestId("recorded-outcome")).toContainText(
      "Owner reported declined · Owner declined after inspection",
    );
    await expect(page.getByTestId("report-outcome-declined")).toHaveCount(0);
    await expect(page.getByTestId("report-outcome-abandoned")).toHaveCount(0);
    expect(outcomePosts).toBe(1);
    page.off("request", onOutcomeRequest);
    await reloadConversation(page);
    await expect(page.getByTestId("recorded-outcome")).toContainText(
      "Owner reported declined",
    );
    const declinedOutcome = await buyerRequest(
      page,
      `/conversations/${c1.conversationId}/outcome`,
    );
    expect(declinedOutcome.body.data).toMatchObject({
      outcome: "declined",
      notes: "Owner declined after inspection",
    });
    expect(
      psql(
        `SELECT count(*) FROM conversation_outcomes WHERE conversation_id='${c1.conversationId}'`,
      ),
    ).toBe("1");
    expect(
      psql(
        `SELECT state FROM conversations WHERE id='${c1.conversationId}'`,
      ),
    ).toBe("DECLINED");

    // A conflicting outcome cannot reuse or obtain a fresh authorization on a
    // terminal conversation, and an approval-less direct write is rejected.
    const conflictingApproval = await buyerRequest(
      page,
      "/action-approvals",
      "POST",
      {
        action_type: "outcome",
        conversation_id: c1.conversationId,
        outcome: "bought",
        notes: "conflicting outcome",
        expires_at: new Date(Date.now() + 600_000).toISOString(),
      },
    );
    if (
      conflictingApproval.status >= 200 &&
      conflictingApproval.status < 300
    ) {
      const approval = conflictingApproval.body.data;
      const approved = await buyerRequest(
        page,
        `/action-approvals/${approval.id}/approve`,
        "POST",
        { digest: approval.action_digest },
      );
      if (approved.status >= 200 && approved.status < 300) {
        const conflict = await buyerRequest(
          page,
          `/conversations/${c1.conversationId}/outcome`,
          "POST",
          {
            approval_id: approval.id,
            outcome: "bought",
            notes: "conflicting outcome",
          },
        );
        expect(conflict.status).toBeGreaterThanOrEqual(400);
      }
    }
    const noApproval = await buyerRequest(
      page,
      `/conversations/${c1.conversationId}/outcome`,
      "POST",
      {
        approval_id: "00000000-0000-4000-8000-000000000000",
        outcome: "bought",
        notes: "conflicting outcome",
      },
    );
    expect(noApproval.status).toBeGreaterThanOrEqual(400);
    await reloadConversation(page);
    await expect(page.getByTestId("recorded-outcome")).toContainText(
      "Owner reported declined",
    );
    await expect(page.getByTestId("report-outcome-bought")).toHaveCount(0);
    expect(
      psql(
        `SELECT count(*) FROM conversation_outcomes WHERE conversation_id='${c1.conversationId}'`,
      ),
    ).toBe("1");

    const c2 = await startAvailabilityFromRequirement(
      page,
      requirement.id,
      OFFER_HIGH,
    );
    const card = page.getByTestId("contact-approval");
    await expect(card).toBeVisible();
    const textarea = card.locator("textarea");
    await textarea.fill("P1-H repeated contact ask");
    let approvePosts = 0;
    const onApproveRequest = (request: { url(): string; method(): string }) => {
      if (
        new URL(request.url()).pathname ===
          `/api/v1/conversations/${c2.conversationId}/approve` &&
        request.method() === "POST"
      ) {
        approvePosts++;
      }
    };
    page.on("request", onApproveRequest);
    const approveResponse = page.waitForResponse((response) =>
      isMutation(
        response,
        new RegExp(`/api/v1/conversations/${c2.conversationId}/approve$`),
      ),
    );
    await card.getByTestId("approve-contact-message").dblclick();
    expect((await approveResponse).status()).toBe(200);
    await expect(page.locator(".live-notice")).toContainText(
      "Outreach queued.",
    );
    await expect(page.getByTestId("conversation-state")).toHaveText(
      "Awaiting consent",
    );
    await page.waitForTimeout(250);
    expect(approvePosts).toBe(1);
    page.off("request", onApproveRequest);
    expect(nonterminalOutboundCount(c2.conversationId)).toBe(1);
    const repeatApprove = await buyerRequest(
      page,
      `/conversations/${c2.conversationId}/approve`,
      "POST",
      { message: "P1-H repeated contact ask" },
    );
    expect(repeatApprove.status).toBeGreaterThanOrEqual(400);
    expect(nonterminalOutboundCount(c2.conversationId)).toBe(1);

    const quote = await recordSellerQuote(
      c2.conversationId,
      BUYER_A,
      SELLER.high,
      93_000_000,
    );
    await reloadConversation(page);
    const counterApproval = await prepareCounterApproval(page, 90_000_000);
    let counterPosts = 0;
    const onCounterRequest = (request: { url(): string; method(): string }) => {
      if (
        new URL(request.url()).pathname ===
          `/api/v1/conversations/${c2.conversationId}/counter` &&
        request.method() === "POST"
      ) {
        counterPosts++;
      }
    };
    page.on("request", onCounterRequest);
    const counterResponse = page.waitForResponse((response) =>
      isMutation(
        response,
        new RegExp(`/api/v1/conversations/${c2.conversationId}/counter$`),
      ),
    );
    await page.getByTestId("save-counter-draft").dblclick();
    const counterResult = await counterResponse;
    expect(counterResult.status()).toBe(201);
    const proposed = (await counterResult.json()).data;
    expect(proposed).toMatchObject({
      direction: "buyer",
      price_amount: 90_000_000,
      status: "pending",
    });
    await expect(page.locator(".live-notice")).toContainText(
      "Nonbinding counter draft recorded.",
    );
    await expect(page.getByTestId(`quote-row-${quote.id}`)).toHaveAttribute(
      "data-quote-status",
      "countered",
    );
    await page.waitForTimeout(250);
    expect(counterPosts).toBe(1);
    page.off("request", onCounterRequest);
    expect(
      (await buyerRequest(page, `/conversations/${c2.conversationId}/quotes`))
        .body.data,
    ).toHaveLength(2);
    // The queued initial contact prompt is cancelled with quote_changed when
    // the seller quote arrives; the single counter prompt remains queued.
    expect(
      Number(
        psql(
          `SELECT count(*) FROM outbound_messages WHERE conversation_id='${c2.conversationId}'`,
        ),
      ),
    ).toBe(2);
    expect(nonterminalOutboundCount(c2.conversationId)).toBe(1);
    const repeatCounter = await buyerRequest(
      page,
      `/conversations/${c2.conversationId}/counter`,
      "POST",
      {
        approval_id: counterApproval.id,
        quote_id: quote.id,
        price_amount: 90_000_000,
        price_currency: "IRR_TOMAN",
        price_basis: "unit",
        quantity: 2,
      },
    );
    expect(repeatCounter.status).toBeGreaterThanOrEqual(400);
    expect(
      (await buyerRequest(page, `/conversations/${c2.conversationId}/quotes`))
        .body.data,
    ).toHaveLength(2);
    expect(nonterminalOutboundCount(c2.conversationId)).toBe(1);

    let abandonOutcomePosts = 0;
    const onAbandonOutcome = (request: { url(): string; method(): string }) => {
      if (
        new URL(request.url()).pathname ===
          `/api/v1/conversations/${c2.conversationId}/outcome` &&
        request.method() === "POST"
      ) {
        abandonOutcomePosts++;
      }
    };
    page.on("request", onAbandonOutcome);
    await reloadConversation(page);
    await page
      .locator("#outcome-note")
      .fill("Owner abandoned this negotiation");
    const abandonResponse = page.waitForResponse((response) =>
      isMutation(
        response,
        new RegExp(`/api/v1/conversations/${c2.conversationId}/outcome$`),
      ),
    );
    await page.getByTestId("report-outcome-abandoned").dblclick();
    expect((await abandonResponse).status()).toBe(200);
    await expect(page.locator(".live-notice")).toContainText(
      "Outcome recorded.",
    );
    await expect(page.getByTestId("conversation-state")).toHaveText(
      "Owner reported abandoned",
    );
    await expect(page.getByTestId("recorded-outcome")).toContainText(
      "Owner reported abandoned · Owner abandoned this negotiation",
    );
    await expect(page.getByTestId("report-outcome-abandoned")).toHaveCount(0);
    await expect(page.getByTestId("report-outcome-bought")).toHaveCount(0);
    await expect(page.getByTestId("report-outcome-declined")).toHaveCount(0);
    await page.waitForTimeout(250);
    expect(abandonOutcomePosts).toBe(1);
    page.off("request", onAbandonOutcome);
    expect(nonterminalOutboundCount(c2.conversationId)).toBe(0);
    const abandonedOutcome = await buyerRequest(
      page,
      `/conversations/${c2.conversationId}/outcome`,
    );
    expect(abandonedOutcome.body.data).toMatchObject({
      outcome: "abandoned",
      notes: "Owner abandoned this negotiation",
    });
    expect(
      psql(
        `SELECT count(*) FROM conversation_outcomes WHERE conversation_id='${c2.conversationId}'`,
      ),
    ).toBe("1");
    await reloadConversation(page);
    await expect(page.getByTestId("conversation-state")).toHaveText(
      "Owner reported abandoned",
    );
    await expect(page.getByTestId("recorded-outcome")).toContainText(
      "Owner reported abandoned",
    );
    await expect(page.getByTestId("report-outcome-abandoned")).toHaveCount(0);
    await page.goto("/#tab=conversations");
    const abandonedRow = page.getByTestId(
      `conversation-row-state-${c2.conversationId}`,
    );
    await expect(abandonedRow).toHaveText("Owner reported abandoned");
    await expect(abandonedRow).not.toContainText("Cancelled by operator");
  });

  test("6. denied source resolve, linked-peer assignment boundary, confirmed source deletion, catalog/product dialogs, and focus behavior", async ({
    page,
    browser,
  }) => {
    await signIn(page, ownerUsername, ownerPassword);
    await page.getByTestId("workspace-tab-sources").click();
    await expect(
      page.getByRole("heading", { name: "Sources", exact: true }),
    ).toBeVisible();

    let resolvePosts = 0;
    await page.route("**/api/v1/sources/resolve", async (route) => {
      if (route.request().method() === "POST") {
        resolvePosts++;
        await route.fulfill({
          status: 200,
          contentType: "application/json",
          body: JSON.stringify({
            success: true,
            data: {
              address: "https://t.me/p1h_denied_source",
              title: "P1-H Denied Source",
              username: "p1h_denied_source",
              detected_type: "supergroup",
              access_type: "public",
              account_has_access: false,
              can_ingest: true,
            },
          }),
        });
      } else {
        await route.continue();
      }
    });
    let sourceAddPosts = 0;
    const onSourceAdd = (request: { url(): string; method(): string }) => {
      if (
        new URL(request.url()).pathname === "/api/v1/sources" &&
        request.method() === "POST"
      ) {
        sourceAddPosts++;
      }
    };
    page.on("request", onSourceAdd);
    await page
      .locator("#source-address")
      .fill("https://t.me/p1h_denied_source");
    await page
      .getByRole("button", { name: "Resolve source", exact: true })
      .click();
    const resolution = page.locator(".live-resolution");
    await expect(resolution).toContainText("P1-H Denied Source");
    await expect(resolution).toContainText(
      "The connected account cannot read this source.",
    );
    await expect(
      resolution.getByRole("button", { name: "Add source", exact: true }),
    ).toBeDisabled();
    expect(resolvePosts).toBe(1);
    expect(sourceAddPosts).toBe(0);
    page.off("request", onSourceAdd);
    await page.unroute("**/api/v1/sources/resolve");
    await page.locator("#source-address").fill("");

    const linkedCard = page
      .locator(".live-source-card")
      .filter({
        has: page.getByRole("heading", {
          name: "P1-H Linked Discussion Source",
          exact: true,
        }),
      });
    await expect(linkedCard).toBeVisible();
    await expect(linkedCard).toContainText("Linked discussion");
    await linkedCard
      .getByRole("button", { name: "Assign buyers", exact: true })
      .click();
    await expect(linkedCard.locator(".live-assignment-panel")).toBeVisible();
    const assignmentSave = page.waitForResponse((response) =>
      isMutation(
        response,
        new RegExp(`/api/v1/sources/${SOURCE_LINKED}/assignments$`),
        "PUT",
      ),
    );
    await linkedCard
      .getByRole("button", { name: "Save access", exact: true })
      .click();
    const savedAssignments = (await (await assignmentSave).json()).data;
    expect(savedAssignments).toMatchObject({
      linked_peer_policy: "explicit",
      linked_discussion_peer_id: -1000000007099,
      buyer_ids: [BUYER_A],
    });
    const assignments = await adminRequest(
      "GET",
      `/api/v1/sources/${SOURCE_LINKED}/assignments`,
    );
    expect(assignments.status).toBe(200);
    expect(assignments.body.data).toMatchObject({
      linked_peer_policy: "explicit",
      linked_discussion_peer_id: -1000000007099,
      buyer_ids: [BUYER_A],
    });
    await expect(page.locator(".live-notice")).toContainText(
      "Buyer assignments saved.",
    );

    const deleteCard = page
      .locator(".live-source-card")
      .filter({
        has: page.getByRole("heading", {
          name: "P1-H Delete Source",
          exact: true,
        }),
      });
    await expect(deleteCard).toBeVisible();
    const deleteButton = deleteCard.getByRole("button", {
      name: "Delete source",
      exact: true,
    });
    await deleteButton.click();
    const modal = page.locator(".live-modal");
    await expect(modal).toBeVisible();
    await expect(
      modal.getByRole("heading", { name: "Remove this source?", exact: true }),
    ).toBeVisible();
    const cancelButton = modal.getByRole("button", {
      name: "Cancel",
      exact: true,
    });
    await expect(cancelButton).toBeFocused();
    await page.keyboard.press("Tab");
    await expect(
      modal.getByRole("button", { name: "Remove source", exact: true }),
    ).toBeFocused();
    await page.keyboard.press("Tab");
    await expect(cancelButton).toBeFocused();
    await page.keyboard.press("Escape");
    await expect(modal).toHaveCount(0);
    await expect(deleteButton).toBeFocused();

    let deleteRequests = 0;
    const onDeleteRequest = (request: { url(): string; method(): string }) => {
      if (
        new URL(request.url()).pathname ===
          `/api/v1/sources/${SOURCE_DELETE}` &&
        request.method() === "DELETE"
      ) {
        deleteRequests++;
      }
    };
    page.on("request", onDeleteRequest);
    await deleteButton.click();
    await modal.getByRole("button", { name: "Cancel", exact: true }).click();
    await expect(modal).toHaveCount(0);
    expect(deleteRequests).toBe(0);
    page.off("request", onDeleteRequest);

    await deleteButton.click();
    const deleteResponse = page.waitForResponse((response) =>
      isMutation(
        response,
        new RegExp(`/api/v1/sources/${SOURCE_DELETE}$`),
        "DELETE",
      ),
    );
    await modal
      .getByRole("button", { name: "Remove source", exact: true })
      .click();
    expect((await deleteResponse).status()).toBe(200);
    await expect(page.locator(".live-notice")).toContainText(
      "Source removed.",
    );
    await expect(deleteCard).toHaveCount(0);
    await page.reload();
    await expect(page.locator(".live-header")).toBeVisible();
    await page.getByTestId("workspace-tab-sources").click();
    await expect(
      page.locator(".live-source-card").filter({
        has: page.getByRole("heading", {
          name: "P1-H Delete Source",
          exact: true,
        }),
      }),
    ).toHaveCount(0);
    expect(
      psql(
        `SELECT count(*) FROM telegram_sources WHERE id='${SOURCE_DELETE}' AND deleted_at IS NOT NULL AND is_active=false`,
      ),
    ).toBe("1");
    expect(
      psql(
        `SELECT count(*) FROM source_assignments WHERE source_id='${SOURCE_DELETE}'`,
      ),
    ).toBe("0");
    expect(
      psql(
        `SELECT count(*) FROM conversations WHERE id='${CONV_SOURCE_DELETE}' AND invalidated_at IS NOT NULL AND invalidated_reason='source_removed'`,
      ),
    ).toBe("1");
    expect(
      psql(
        `SELECT status || '|' || COALESCE(cancel_reason,'') FROM outbound_messages WHERE id='${OUTBOUND_SOURCE_DELETE}'`,
      ),
    ).toBe("cancelled|source_removed");

    const { context: buyerContext, page: buyerPage } = await secondPage(browser);
    await signIn(buyerPage, "p1d_buyer_a", buyerPassword);
    const buyerOffers = await buyerRequest(buyerPage, "/offers?limit=100");
    const remainingOffers = Number(buyerOffers.body.meta.total);
    expect(remainingOffers).toBeGreaterThanOrEqual(30);
    await expect(buyerPage.locator(".live-result-count")).toContainText(
      String(remainingOffers),
    );
    expect(
      (buyerOffers.body.data || []).some(
        (row: any) => row.offer.id === OFFER_SOURCE2,
      ),
    ).toBe(false);
    const removedConversation = await buyerRequest(
      buyerPage,
      `/conversations/${CONV_SOURCE_DELETE}`,
    );
    expect(removedConversation.status).toBe(404);
    await buyerPage.goto(
      `/#tab=conversations&conversation=${CONV_SOURCE_DELETE}`,
    );
    await expect(buyerPage.locator(".live-thread").getByRole("alert")).toContainText(
      "Conversation not found",
    );
    await expect(buyerPage.getByTestId("contact-approval")).toHaveCount(0);
    await buyerContext.close();

    // Catalog search/category, product optional flags, and delete Cancel.
    await page.getByTestId("workspace-tab-interests").click();
    await expect(
      page.getByRole("heading", { name: "Bookmarks", exact: true }),
    ).toBeVisible();
    const addProduct = page.getByRole("button", {
      name: "Add product",
      exact: true,
    });
    await addProduct.click();
    const pickerDialog = page
      .getByRole("dialog")
      .filter({
        has: page.getByRole("heading", { name: "Add product", exact: true }),
      });
    await expect(pickerDialog).toBeVisible();
    const catalogSearch = page.waitForResponse(
      (response) =>
        response.request().method() === "GET" &&
        /\/api\/v1\/products\?/.test(response.url()) &&
        new URL(response.url()).searchParams.get("search") === "تبلت",
    );
    await pickerDialog
      .getByLabel("Search catalog", { exact: true })
      .fill("تبلت");
    await catalogSearch;
    await expect(pickerDialog.locator(".live-product-option")).toHaveCount(1);
    await expect(pickerDialog.locator(".live-product-option")).toContainText(
      "تبلت سامسونگ",
    );
    await pickerDialog
      .getByLabel("Catalog category", { exact: true })
      .selectOption("medical_devices");
    await expect(pickerDialog.locator(".live-product-option")).toHaveCount(1);
    await pickerDialog
      .getByRole("button", {
        name: "Delete product تبلت سامسونگ",
        exact: true,
      })
      .click();
    const deleteProductDialog = page
      .getByRole("dialog")
      .filter({
        has: page.getByRole("heading", {
          name: "Delete product?",
          exact: true,
        }),
      });
    await expect(deleteProductDialog).toBeVisible();
    await deleteProductDialog
      .getByRole("button", { name: "Cancel", exact: true })
      .click();
    await expect(deleteProductDialog).toHaveCount(0);
    await expect(pickerDialog.locator(".live-product-option")).toContainText(
      "تبلت سامسونگ",
    );
    const productStillExists = await adminRequest(
      "GET",
      `/api/v1/products/${PRODUCT_TABLET}`,
    );
    expect(productStillExists.status).toBe(200);
    await pickerDialog
      .getByRole("button", { name: "Close / بستن", exact: true })
      .click();
    await expect(pickerDialog).toHaveCount(0);
    await expect(addProduct).toBeFocused();

    await addProduct.click();
    const pickerAgain = page
      .getByRole("dialog")
      .filter({
        has: page.getByRole("heading", { name: "Add product", exact: true }),
      });
    await pickerAgain
      .getByRole("button", { name: "New product", exact: true })
      .click();
    const createProductDialog = page
      .getByRole("dialog")
      .filter({
        has: page.getByRole("heading", { name: "New product", exact: true }),
      });
    await expect(createProductDialog).toBeVisible();
    for (const label of [
      "Product name",
      "Category",
      "Packaging unit",
      "Pack size (units)",
    ]) {
      await expect(
        createProductDialog.getByLabel(label, { exact: true }),
      ).toBeVisible();
    }
    const prescription = createProductDialog.getByLabel(
      "Prescription required",
      { exact: true },
    );
    const expiry = createProductDialog.getByLabel("Expiry required", {
      exact: true,
    });
    await expect(prescription).not.toBeChecked();
    await expect(expiry).not.toBeChecked();
    await prescription.check();
    await expiry.check();
    await expect(prescription).toBeChecked();
    await expect(expiry).toBeChecked();
    await createProductDialog
      .getByRole("button", { name: "Close / بستن", exact: true })
      .click();
    await expect(createProductDialog).toHaveCount(0);
  });

  test("7. stop-boundary copy is explicit before and after halt in EN and FA", async ({
    page,
  }) => {
    let halted = false;
    try {
      await signIn(page, ownerUsername, ownerPassword);
      await page.getByTestId("workspace-tab-buying").click();
      const note = page.getByTestId("halt-boundary-note");
      await expect(note).toContainText("Stopping blocks new sends.");
      await expect(note).toContainText("may still reach the seller");
      await expect(note).toContainText("never resent automatically");
      await expect(note).not.toContainText("send_started_at");
      await expect(page.getByTestId("halt-status")).toContainText(
        "Outreach is not halted",
      );
      const haltResponse = page.waitForResponse((response) =>
        isMutation(response, /\/api\/v1\/controls\/halt$/),
      );
      await page.getByTestId("halt-toggle").click();
      expect((await haltResponse).status()).toBe(200);
      halted = true;
      await expect(page.locator(".live-notice")).toContainText(
        "Outreach halted.",
      );
      await expect(page.locator(".live-notice")).toContainText(
        "may still reach the seller",
      );
      await expect(page.locator("body")).not.toContainText(
        "Halt state updated.",
      );
      await expect(page.getByTestId("outreach-halt-banner")).toContainText(
        "Emergency outreach halt is active",
      );
      await expect(page.getByTestId("outreach-halt-boundary")).toContainText(
        "Messages already being sent may still reach the seller and are not resent automatically.",
      );

      await page
        .getByRole("button", { name: "Change language", exact: true })
        .click();
      await expect(
        page.getByRole("button", { name: "تغییر زبان", exact: true }),
      ).toBeVisible();
      await expect(note).toContainText(
        "توقف، ارسال‌های جدید را متوقف می‌کند.",
      );
      await expect(note).toContainText(
        "هرگز به‌صورت خودکار دوباره ارسال نمی‌شود",
      );
      await expect(page.getByTestId("outreach-halt-boundary")).toContainText(
        "پیام‌هایی که ارسال آن‌ها آغاز شده ممکن است همچنان به فروشنده برسند",
      );

      const resumeResponse = page.waitForResponse((response) =>
        isMutation(response, /\/api\/v1\/controls\/halt$/),
      );
      await page.getByTestId("halt-toggle").click();
      expect((await resumeResponse).status()).toBe(200);
      halted = false;
      await expect(page.locator(".live-notice")).toContainText(
        "توقف سراسری برداشته شد",
      );
      await expect(page.getByTestId("outreach-halt-banner")).toHaveCount(0);
      await page
        .getByRole("button", { name: "تغییر زبان", exact: true })
        .click();
      await expect(
        page.getByRole("button", { name: "Change language", exact: true }),
      ).toBeVisible();
    } finally {
      if (halted) {
        await adminRequest("POST", "/api/v1/controls/halt", {
          enabled: false,
          reason: "",
        }).catch(() => undefined);
      }
    }
  });
}
