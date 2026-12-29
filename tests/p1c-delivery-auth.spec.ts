import { test, expect, type Browser, type BrowserContext, type Page } from "@playwright/test";

// These scenarios run against the disposable P1-C production-page fixture
// described in scripts/p1c_browser_fixture.sql. External integrations are
// synthetic; identity, authorization and persistence are the real API/database.
const p1c = process.env.PERSO_P1C_E2E === "1";
const ownerUsername =
  process.env.PERSO_P1C_OWNER_USERNAME || "p1c_owner";
const ownerPassword =
  process.env.PERSO_P1C_OWNER_PASSWORD || "p1c-owner-password-123";
const buyerPassword =
  process.env.PERSO_P1C_BUYER_PASSWORD ||
  "e137a566dc8d42414e50b3b5e023cb71f74266429473cc4c";

const CONV_APPROVE = "20000000-0000-4000-8000-000000000001";
const CONV_UNCERTAIN = "20000000-0000-4000-8000-000000000002";
const CONV_EXPIRED = "20000000-0000-4000-8000-000000000003";
const CONV_CANCEL = "20000000-0000-4000-8000-000000000004";
const CONV_CANCELLED = "20000000-0000-4000-8000-000000000005";
const CONV_HALT = "20000000-0000-4000-8000-000000000006";
const OUTBOUND_UNCERTAIN = "40000000-0000-4000-8000-000000000002";
const APPROVAL_EXPIRED = "30000000-0000-4000-8000-000000000003";
const APPROVAL_HALT = "30000000-0000-4000-8000-000000000006";

async function signIn(page: Page, username: string, password: string) {
  await page.addInitScript(() => localStorage.setItem("perso.language", "en"));
  await page.goto("/");
  await page.getByLabel("Username", { exact: true }).fill(username);
  await page.getByLabel("Password", { exact: true }).fill(password);
  await page.getByRole("button", { name: "Log in", exact: true }).click();
  await expect(page.locator(".live-header")).toBeVisible();
  await expect(
    page.getByRole("heading", { name: "Offers", exact: true }),
  ).toBeVisible();
}

async function openConversation(page: Page, conversationID: string) {
  await page.goto(`/#tab=conversations&conversation=${conversationID}`);
  await expect(page.locator(".live-thread")).toBeVisible({ timeout: 15000 });
}

async function secondPage(browser: Browser, origin: string) {
  const context: BrowserContext = await browser.newContext({ baseURL: origin });
  const page = await context.newPage();
  return { context, page };
}

test.describe("P1-C production delivery and authorization", () => {
  test.skip(!p1c, "Set PERSO_P1C_E2E=1 with the disposable P1-C fixture.");

  test("owner approves an exact contact message and sees it queued, not sent", async ({
    page,
  }) => {
    await signIn(page, "p1c_buyer_a", buyerPassword);
    await openConversation(page, CONV_APPROVE);
    await expect(page.locator(".live-thread > .live-pill")).toHaveText(
      "Awaiting approval",
    );
    const card = page.getByTestId("contact-approval");
    await expect(card).toBeVisible();
    const textarea = card.locator("textarea");
    await expect(textarea).toBeEnabled();
    await expect(textarea).not.toHaveValue("");
    const exactMessage = "P1-C exact owner contact message";
    await textarea.fill(exactMessage);
    await card.getByTestId("approve-contact-message").click();
    await expect(page.locator(".live-notice")).toContainText("Outreach queued.");
    await expect(page.locator(".live-thread > .live-pill")).toHaveText(
      "Awaiting consent",
    );
    await expect(card).toHaveCount(0);
    const queued = page.locator(
      '.live-message[data-delivery-status="queued"]',
    );
    await expect(queued).toContainText(exactMessage);
    await expect(queued.locator(".live-delivery-state")).toHaveText(
      "Queued — not sent yet",
    );
    await expect(queued.locator(".live-delivery-confirmed")).toHaveCount(0);
    await expect(page.locator(".live-message .live-delivery-confirmed")).toHaveCount(0);
    await expect(
      page
        .getByTestId("conversation-approvals")
        .locator(".live-list-row")
        .filter({ hasText: "contact · Consumed" }),
    ).toBeVisible();

    const response = await page.request.get(
      `/api/v1/conversations/${CONV_APPROVE}`,
    );
    expect(response.ok()).toBeTruthy();
    const detail = await response.json();
    expect(detail.data.conversation.state).toBe("AWAITING_CONSENT");
    expect(detail.data.messages).toHaveLength(1);
    expect(detail.data.messages[0]).toMatchObject({
      status: "queued",
      text: exactMessage,
      approval_status: "used",
      delivered: false,
    });
  });

  test("another authorized buyer cannot see or approve the owner's conversation", async ({
    page,
  }) => {
    await signIn(page, "p1c_buyer_b", buyerPassword);
    await page.getByTestId("workspace-tab-conversations").click();
    await expect(page.locator(".live-empty")).toContainText(
      "No conversations yet",
    );
    await page.goto(`/#tab=conversations&conversation=${CONV_HALT}`);
    await expect(page.getByText("Conversation not found", { exact: false })).toBeVisible();
    await expect(page.locator(".live-thread > .live-pill")).toHaveCount(0);
    await expect(page.locator(".live-thread h2")).toHaveCount(0);
    await expect(page.locator(".live-thread .live-message")).toHaveCount(0);
    await expect(page.getByTestId("contact-approval")).toHaveCount(0);
    await expect(page.getByTestId("approve-contact-message")).toHaveCount(0);

    const status = await page.evaluate(async (conversationID) => {
      const session = await (
        await fetch("/api/v1/session", { credentials: "same-origin" })
      ).json();
      const response = await fetch(
        `/api/v1/conversations/${conversationID}/approve`,
        {
          method: "POST",
          credentials: "same-origin",
          headers: {
            "Content-Type": "application/json",
            "X-CSRF-Token": session.data.csrf_token,
          },
          body: JSON.stringify({ message: "unauthorized buyer attempt" }),
        },
      );
      return response.status;
    }, CONV_HALT);
    expect(status).toBe(404);
    const getStatus = await page.evaluate(async (conversationID) => {
      return (
        await fetch(`/api/v1/conversations/${conversationID}`, {
          credentials: "same-origin",
        })
      ).status;
    }, CONV_HALT);
    expect(getStatus).toBe(404);
  });

  test("owner sees an expired approval and no action that can send it", async ({
    page,
  }) => {
    await signIn(page, "p1c_buyer_a", buyerPassword);
    await openConversation(page, CONV_EXPIRED);
    await expect(page.locator(".live-thread > .live-pill")).toHaveText(
      "Waiting for reply",
    );
    const message = page.locator(
      '.live-message[data-delivery-status="cancelled"]',
    );
    await expect(message).toContainText("Expired approval fixture message");
    await expect(message.locator(".live-delivery-state")).toHaveText(
      "Cancelled",
    );
    await expect(message.locator(".live-approval-state")).toContainText(
      "Expired",
    );
    await expect(message).toContainText("Approval expiry");
    await expect(message).toContainText(
      "This approval expired and is no longer valid; a fresh approval is required.",
    );
    await expect(message.locator(".live-delivery-confirmed")).toHaveCount(0);
    const approval = page.getByTestId(`approval-row-${APPROVAL_EXPIRED}`);
    await expect(approval).toContainText("contact · Expired");
    await expect(approval).toContainText(
      "This approval is expired and cannot authorize an action.",
    );
    await expect(approval.getByRole("button", { name: "Revoke approval" })).toHaveCount(0);
    await expect(page.getByTestId("contact-approval")).toHaveCount(0);
    await expect(page.getByRole("button", { name: "Confirm sent" })).toHaveCount(0);
    await expect(page.getByRole("button", { name: "Confirm not sent" })).toHaveCount(0);
  });

  test("owner sees uncertain delivery as unresolved and only an operator can resolve it", async ({
    page,
    browser,
  }) => {
    await signIn(page, "p1c_buyer_a", buyerPassword);
    await openConversation(page, CONV_UNCERTAIN);
    const uncertainMessage = page.locator(
      '.live-message[data-delivery-status="uncertain"]',
    );
    await expect(uncertainMessage).toContainText("Uncertain fixture message");
    await expect(uncertainMessage.locator(".live-delivery-state")).toHaveText(
      "Uncertain — needs review",
    );
    await expect(uncertainMessage.locator(".live-delivery-uncertain")).toHaveText(
      "Not shown as sent",
    );
    await expect(uncertainMessage.locator(".live-delivery-confirmed")).toHaveCount(0);
    await expect(uncertainMessage).toContainText(
      "Delivery is uncertain and requires operator review.",
    );
    await expect(page.locator(".live-delivery-failure-alert")).toContainText(
      "Delivery outcome requires review",
    );
    await expect(page.getByTestId(/^delivery-disposition-/)).toHaveCount(0);
    await expect(page.getByRole("button", { name: "Confirm sent" })).toHaveCount(0);
    await expect(page.getByRole("button", { name: "Confirm not sent" })).toHaveCount(0);
    const ownerOrigin = new URL(page.url()).origin;
    const { context: adminContext, page: adminPage } = await secondPage(
      browser,
      ownerOrigin,
    );
    try {
      await signIn(adminPage, ownerUsername, ownerPassword);
      await openConversation(adminPage, CONV_UNCERTAIN);
      const adminMessage = adminPage.locator(
        '.live-message[data-delivery-status="uncertain"]',
      );
      await expect(adminMessage.locator(".live-delivery-uncertain")).toHaveText(
        "Not shown as sent",
      );
      const disposition = adminPage.getByTestId(
        `delivery-disposition-${OUTBOUND_UNCERTAIN}`,
      );
      await expect(disposition).toBeVisible();
      const confirmSent = disposition.getByRole("button", {
        name: "Confirm sent",
      });
      const confirmNotSent = disposition.getByRole("button", {
        name: "Confirm not sent",
      });
      await expect(confirmSent).toBeDisabled();
      await expect(confirmNotSent).toBeDisabled();
      await disposition
        .getByLabel("Operator evidence", { exact: true })
        .fill("Operator reviewed synthetic transport audit log; not sent");
      await expect(confirmNotSent).toBeEnabled();
      await confirmNotSent.click();
      await expect(adminPage.locator(".live-notice")).toContainText(
        "Non-delivery confirmed.",
      );
      const resolved = adminPage.locator(
        '.live-message[data-delivery-status="cancelled"]',
      );
      await expect(resolved.locator(".live-delivery-state")).toHaveText(
        "Cancelled",
      );
      await expect(resolved).toContainText("Operator confirmed not sent");
      await expect(resolved).toContainText(
        "Operator confirmed the prompt was not sent",
      );
      await expect(resolved.locator(".live-delivery-confirmed")).toHaveCount(0);
      await expect(
        adminPage.getByText("Not shown as sent", { exact: true }),
      ).toHaveCount(0);
      const detailResponse = await adminPage.request.get(
        `/api/v1/conversations/${CONV_UNCERTAIN}`,
      );
      const detail = await detailResponse.json();
      expect(detail.data.messages[0]).toMatchObject({
        status: "cancelled",
        cancel_reason: "operator_confirmed_unsent",
        delivered: false,
        telegram_message_id: null,
      });

      await page.reload();
      await expect(page.locator(".live-thread")).toBeVisible();
      const ownerResolved = page.locator(
        '.live-message[data-delivery-status="cancelled"]',
      );
      await expect(ownerResolved).toContainText("Operator confirmed not sent");
      await expect(ownerResolved.locator(".live-delivery-confirmed")).toHaveCount(0);
      await expect(page.getByTestId(/^delivery-disposition-/)).toHaveCount(0);
    } finally {
      await adminContext.close();
    }
  });

  test("operator cancellation is terminal, persistent and distinct from seller decline", async ({
    page,
    browser,
  }) => {
    await signIn(page, ownerUsername, ownerPassword);
    await openConversation(page, CONV_CANCEL);
    await expect(page.locator(".live-thread > .live-pill")).toHaveText(
      "Awaiting approval",
    );
    await expect(page.getByTestId("contact-approval")).toBeVisible();
    await page.getByTestId("cancel-conversation").click();
    await expect(page.locator(".live-notice")).toContainText(
      "Conversation cancelled.",
    );
    await expect(page.locator(".live-notice")).toContainText(
      "Messages already being sent may still reach the seller and are not resent automatically.",
    );
    await expect(page.locator(".live-thread > .live-pill")).toHaveText(
      "Cancelled by operator",
    );
    await expect(page.getByTestId("contact-approval")).toHaveCount(0);
    await expect(page.getByTestId("cancel-conversation")).toHaveCount(0);
    await expect(page.getByTestId("pause-conversation")).toHaveCount(0);
    await expect(page.getByTestId("resume-conversation")).toHaveCount(0);
    await page.reload();
    await expect(page.locator(".live-thread > .live-pill")).toHaveText(
      "Cancelled by operator",
    );
    await expect(page.getByTestId("contact-approval")).toHaveCount(0);
    await expect(page.getByTestId("cancel-conversation")).toHaveCount(0);
    const cancelledDetail = await (
      await page.request.get(`/api/v1/conversations/${CONV_CANCEL}`)
    ).json();
    expect(cancelledDetail.data.conversation.state).toBe("CANCELLED");
    expect(cancelledDetail.data.messages).toHaveLength(0);
    await page.goto("/#tab=conversations");
    await expect(
      page.getByTestId(`conversation-row-state-${CONV_CANCEL}`),
    ).toHaveText("Cancelled by operator");

    const origin = new URL(page.url()).origin;
    const { context: ownerContext, page: ownerPage } = await secondPage(
      browser,
      origin,
    );
    try {
      await signIn(ownerPage, "p1c_buyer_a", buyerPassword);
      await openConversation(ownerPage, CONV_CANCELLED);
      await expect(ownerPage.locator(".live-thread > .live-pill")).toHaveText(
        "Cancelled by operator",
      );
      const message = ownerPage.locator(
        '.live-message[data-delivery-status="cancelled"]',
      );
      await expect(message).toContainText("Cancelled fixture message");
      await expect(message.locator(".live-delivery-state")).toHaveText(
        "Cancelled",
      );
      await expect(message).toContainText(
        "Cancel reason: Cancelled by operator",
      );
      await expect(message.locator(".live-approval-state")).toContainText(
        "Consumed",
      );
      await expect(message.locator(".live-delivery-confirmed")).toHaveCount(0);
      await expect(ownerPage.getByTestId("contact-approval")).toHaveCount(0);
      await expect(ownerPage.getByTestId("cancel-conversation")).toHaveCount(0);
    } finally {
      await ownerContext.close();
    }
  });

  test("identity switch discards a stale response fetched for the previous session", async ({
    page,
  }) => {
    await signIn(page, "p1c_buyer_a", buyerPassword);
    let releaseGate!: () => void;
    const gate = new Promise<void>((resolve) => {
      releaseGate = resolve;
    });
    let resolveFetched!: () => void;
    const firstFetched = new Promise<void>((resolve) => {
      resolveFetched = resolve;
    });
    let resolveFulfilled!: () => void;
    const firstFulfilled = new Promise<void>((resolve) => {
      resolveFulfilled = resolve;
    });
    let held = false;
    let firstBody: { data?: { id?: string }[] } = {};
    await page.route(/\/api\/v1\/conversations\?/, async (route) => {
      if (held) {
        await route.continue();
        return;
      }
      held = true;
      const response = await route.fetch();
      const bodyText = await response.text();
      try {
        firstBody = JSON.parse(bodyText);
      } catch {
        firstBody = {};
      }
      resolveFetched();
      await gate;
      await route.fulfill({
        status: response.status(),
        headers: response.headers(),
        body: bodyText,
      });
      resolveFulfilled();
    });
    try {
      await page.getByTestId("workspace-tab-conversations").click();
      await firstFetched;
      expect(firstBody.data?.length).toBeGreaterThan(0);
      await page.getByRole("button", { name: "Sign out", exact: true }).click();
      await expect(
        page.getByRole("button", { name: "Log in", exact: true }),
      ).toBeVisible();
      await page.getByLabel("Username", { exact: true }).fill("p1c_buyer_b");
      await page.getByLabel("Password", { exact: true }).fill(buyerPassword);
      await page.getByRole("button", { name: "Log in", exact: true }).click();
      await expect(page.locator(".live-account")).toContainText("p1c_buyer_b");
      const session = await (
        await page.request.get("/api/v1/session")
      ).json();
      expect(session.data.user.username).toBe("p1c_buyer_b");
      await page.getByTestId("workspace-tab-conversations").click();
      await expect(page.locator(".live-empty")).toContainText(
        "No conversations yet",
      );
    } finally {
      releaseGate();
    }
    await firstFulfilled;
    await page.waitForTimeout(300);
    await expect(page.locator(".live-conversation-row")).toHaveCount(0);
    await expect(page.locator(".live-thread")).toHaveCount(0);
    await expect(page.locator("body")).not.toContainText("P1-C Browser Product");
    await expect(page.locator(".live-alert")).toHaveCount(0);
  });

  test("emergency halt blocks approval, persists, and does not revive stale approvals", async ({
    page,
    browser,
  }) => {
    await signIn(page, ownerUsername, ownerPassword);
    await page.getByTestId("workspace-tab-buying").click();
    await expect(page.getByTestId("halt-status")).toContainText(
      "Outreach is not halted",
    );
    await expect(page.getByTestId("halt-toggle")).toBeEnabled();
    const boundaryNote = page.getByTestId("halt-boundary-note");
    await expect(boundaryNote).toContainText("Stopping blocks new sends.");
    await expect(boundaryNote).toContainText("may still reach the seller");
    await expect(boundaryNote).toContainText("never resent automatically");
    await expect(boundaryNote).not.toContainText("send_started_at");
    await page.getByTestId("halt-toggle").click();
    await expect(page.locator(".live-notice")).toContainText(
      "Outreach halted.",
    );
    await expect(page.locator(".live-notice")).toContainText(
      "may still reach the seller",
    );
    await expect(page.locator("body")).not.toContainText("Halt state updated.");
    await expect(page.getByTestId("halt-status")).toContainText(
      "Outreach is halted",
    );
    await expect(page.getByTestId("halt-toggle")).toHaveText("Resume outreach");
    await expect(page.getByTestId("outreach-halt-banner")).toContainText(
      "Emergency outreach halt is active",
    );
    await expect(page.getByTestId("outreach-halt-boundary")).toContainText(
      "Messages already being sent may still reach the seller and are not resent automatically.",
    );
    await page.reload();
    await expect(page.getByTestId("halt-status")).toContainText(
      "Outreach is halted",
    );
    await expect(page.getByTestId("outreach-halt-banner")).toContainText(
      "Emergency outreach halt is active",
    );
    const origin = new URL(page.url()).origin;
    const { context: buyerContext, page: buyerPage } = await secondPage(
      browser,
      origin,
    );
    try {
      await signIn(buyerPage, "p1c_buyer_a", buyerPassword);
      await expect(buyerPage.getByTestId("outreach-halt-banner")).toContainText(
        "Messaging stays blocked until an administrator lifts the halt.",
      );
      await openConversation(buyerPage, CONV_HALT);
      await expect(buyerPage.locator(".live-thread > .live-pill")).toHaveText(
        "Awaiting approval",
      );
      const blockedCard = buyerPage.getByTestId("contact-approval");
      await expect(blockedCard.locator("textarea")).toBeDisabled();
      await expect(blockedCard.getByTestId("approve-contact-message")).toBeDisabled();
      await expect(blockedCard).toContainText(
        "Emergency halt is active; approval and dispatch are blocked.",
      );
      const revokedRow = buyerPage.getByTestId(`approval-row-${APPROVAL_HALT}`);
      await expect(revokedRow).toContainText("contact · Revoked");
      await expect(revokedRow).toContainText(
        "This approval has been revoked.",
      );
      await expect(revokedRow.getByRole("button", { name: "Revoke approval" })).toHaveCount(0);

      await page.getByTestId("halt-toggle").click();
      await expect(page.locator(".live-notice")).toContainText(
        "Outreach resumed.",
      );
      await expect(page.getByTestId("halt-status")).toContainText(
        "Outreach is not halted",
      );
      await expect(page.getByTestId("outreach-halt-banner")).toHaveCount(0);

      await buyerPage.reload();
      await expect(buyerPage.locator(".live-thread")).toBeVisible();
      await expect(buyerPage.getByTestId("outreach-halt-banner")).toHaveCount(0);
      const activeCard = buyerPage.getByTestId("contact-approval");
      await expect(activeCard.locator("textarea")).toBeEnabled();
      await expect(activeCard.getByTestId("approve-contact-message")).toBeEnabled();
      const stillRevoked = buyerPage.getByTestId(`approval-row-${APPROVAL_HALT}`);
      await expect(stillRevoked).toContainText("contact · Revoked");
      await expect(stillRevoked).toContainText(
        "This approval has been revoked.",
      );
      await expect(stillRevoked.getByRole("button", { name: "Revoke approval" })).toHaveCount(0);
      const approvals = await (
        await buyerPage.request.get("/api/v1/action-approvals")
      ).json();
      const stale = approvals.data.find(
        (approval: { id: string }) => approval.id === APPROVAL_HALT,
      );
      expect(stale?.status).toBe("revoked");
      expect(stale?.revoked_at).toBeTruthy();
      const detail = await (
        await buyerPage.request.get(`/api/v1/conversations/${CONV_HALT}`)
      ).json();
      expect(detail.data.messages).toHaveLength(0);
    } finally {
      await buyerContext.close();
    }
  });
});
