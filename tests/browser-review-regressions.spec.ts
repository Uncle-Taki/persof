import { test, expect, type Page } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";

const SOURCE_ID = "d0000000-0000-4000-8000-000000000011";
const CONVERSATION_ID = "c0000000-0000-4000-8000-000000000001";

type MockRole = "buyer" | "admin" | "super_admin";

async function fixture(
  page: Page,
  options: {
    role: MockRole;
    requirements?: unknown[];
    offers?: unknown[];
    onRequest?: (path: string, request: import("@playwright/test").Request) => void;
  },
) {
  const preferences = {
    language: "en",
    number_format: "latin",
    default_sort: "best_offer",
    preferred_city: "",
    preferred_area: "",
  };
  const user = {
    id: "a0000000-0000-4000-8000-000000000001",
    username: options.role === "buyer" ? "buyer" : "admin",
    full_name: "Synthetic User",
    role: options.role,
    active: true,
    preferences,
  };
  const accounts = [
    user,
    {
      id: "a1111111-1111-4111-8111-111111111111",
      username: "active_buyer",
      full_name: "Active Buyer",
      role: "buyer",
      active: true,
      preferences,
    },
    {
      id: "b2222222-2222-4222-8222-222222222222",
      username: "inactive_buyer",
      full_name: "Inactive Buyer",
      role: "buyer",
      active: false,
      preferences,
    },
  ];
  const requirements = options.requirements || [];
  const source = {
    id: SOURCE_ID,
    title: "Synthetic source",
    username: "synthetic_source",
    telegram_peer_id: -1000000007011,
    source_type: "supergroup",
    access_type: "public",
    is_active: true,
    ingestion_status: "active",
    capabilities: { can_read_history: true, has_discussion: false },
    created_at: "2026-12-24T00:00:00Z",
  };
  await page.route("**/api/v1/**", async (route) => {
    const request = route.request();
    const path = new URL(request.url()).pathname.replace("/api/v1", "");
    options.onRequest?.(path, request);
    let data: unknown = [];
    if (path === "/session") {
      data = {
        user,
        marketplace_access: true,
        demo: false,
        csrf_token: "test-csrf",
        permissions: [],
        outreach_enabled: false,
      };
    } else if (path === "/telegram/status") {
      data = { connected: true, mock: true, authorization_required: false };
    } else if (path === "/controls/halt") {
      data = { enabled: false };
    } else if (path === "/sources") {
      data = [source];
    } else if (path === `/sources/${SOURCE_ID}/assignments`) {
      expect(request.headers()["x-csrf-token"]).toBe("test-csrf");
      data = {
        source_id: SOURCE_ID,
        workspace_id: "00000000-0000-4000-8000-000000000001",
        buyer_ids: [],
        version: 1,
        linked_peer_policy: "explicit",
      };
    } else if (path === "/users") {
      data = accounts;
    } else if (path === "/requirements") {
      data = requirements;
    } else if (path === "/requirements/preview" && request.method() === "POST") {
      data = {
        requirement: {
          id: "00000000-0000-4000-8000-000000000010",
          status: "draft",
          current_version: 1,
          confirmed_version: null,
          created_at: "2026-12-24T00:00:00Z",
          updated_at: "2026-12-24T00:00:00Z",
        },
        preview: {
          version: 1,
          raw_text: "20 packs of medium gloves in Tehran by next week",
          product_id: null,
          quantity: 20,
          unit: "pack",
          max_price_amount: null,
          max_price_currency: null,
          price_basis: null,
          location: "Tehran",
          deadline: "next week",
          required_attributes: { size: "medium" },
          clarifications: [],
          product_candidates: [],
          digest: "synthetic-digest",
        },
      };
    } else if (path === `/conversations/${CONVERSATION_ID}`) {
      data = {
        conversation: {
          id: CONVERSATION_ID,
          owner_id: user.id,
          product_id: null,
          seller_id: 7201,
          state: "CLOSED",
          purpose: "availability_check",
          invalidated_at: "2026-12-24T08:40:24Z",
          invalidated_reason: "owner_requirement_product_changed",
          approval_legacy: false,
          missing_fields: [],
        },
        messages: [
          {
            id: "m-cancelled",
            sender: "assistant",
            text: "Synthetic question",
            status: "cancelled",
            cancel_reason: "owner_requirement_product_changed",
            last_error: "Buyer requirement changed",
            approval_status: "revoked",
            approval_expires_at: "2026-12-25T08:40:24Z",
            approval_revoked_at: "2026-12-24T08:40:24Z",
            sent_at: null,
            delivered: false,
          },
        ],
      };
    } else if (path === `/conversations/${CONVERSATION_ID}/outcome`) {
      data = null;
    } else if (path === "/action-approvals") {
      data = [
        {
          id: "ap-revoked",
          action_type: "contact",
          conversation_id: CONVERSATION_ID,
          status: "revoked",
          expires_at: "2026-12-25T08:40:24Z",
          revoked_at: "2026-12-24T08:40:24Z",
          used_at: "2026-12-24T08:40:24Z",
        },
      ];
    } else if (path === "/offers") {
      data = options.offers || [];
    } else if (path === "/inbox" || path === "/products" || path === "/interests") {
      data = [];
    }
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({
        success: true,
        data,
        ...(Array.isArray(data)
          ? { meta: { total: data.length, limit: 20, offset: 0 } }
          : {}),
      }),
    });
  });
  await page.addInitScript(() => localStorage.setItem("perso.language", "en"));
  await page.goto("/");
  await expect(page.locator(".live-header")).toBeVisible();
}

test.describe("browser review regressions", () => {
  test("administrators see outreach halt without the buyer-only purchase request form", async ({
    page,
  }) => {
    await fixture(page, { role: "super_admin" });
    await page.getByTestId("workspace-tab-buying").click();
    await expect(
      page.getByRole("heading", { name: "Central outreach halt", exact: true }),
    ).toBeVisible();
    await expect(
      page.getByText(
        "Purchase requests are available only to active buyer accounts.",
        { exact: true },
      ),
    ).toBeVisible();
    await expect(
      page.getByRole("heading", { name: "Purchase request", exact: true }),
    ).toHaveCount(0);
    await expect(page.getByLabel("Describe what you need")).toHaveCount(0);
    await expect(
      page.getByRole("heading", { name: "My requests", exact: true }),
    ).toHaveCount(0);
    await expect(
      page.getByRole("heading", { name: "Owner inbox", exact: true }),
    ).toHaveCount(0);
  });

  test("navigation accessible names stay on the visible tab label with a decorative count badge", async ({
    page,
  }) => {
    await fixture(page, { role: "buyer" });
    const tab = page.getByTestId("workspace-tab-interests");
    await expect(tab).toHaveAccessibleName("Bookmarks");
    await expect(tab.locator("small")).toHaveText("0");
    await expect(tab.locator("small")).toHaveAttribute("aria-hidden", "true");
    const results = await new AxeBuilder({ page })
      .withRules(["label-content-name-mismatch"])
      .analyze();
    expect(results.violations).toEqual([]);
  });

  test("source assignment lists active buyers only", async ({ page }) => {
    await fixture(page, { role: "admin" });
    await page.getByTestId("workspace-tab-sources").click();
    const card = page.locator(".live-source-card").filter({
      hasText: "Synthetic source",
    });
    await expect(card).toBeVisible();
    await card.getByRole("button", { name: "Assign buyers", exact: true }).click();
    const panel = card.locator(".live-assignment-panel");
    await expect(panel.getByText("Active Buyer", { exact: true })).toBeVisible();
    await expect(panel.getByText("Inactive Buyer", { exact: true })).toHaveCount(0);
  });

  test("abandoned requirements cannot be compared or edited", async ({ page }) => {
    const version = (text: string) => ({
      requirement_id: "00000000-0000-4000-8000-000000000001",
      version: 1,
      raw_text: text,
      product_candidates: [],
      clarifications: [],
      digest: "synthetic-digest",
      status: "confirmed",
    });
    const requirements = [
      {
        id: "00000000-0000-4000-8000-000000000001",
        status: "confirmed",
        current_version: 1,
        confirmed_version: 1,
        current: version("Active request"),
        created_at: "2026-12-24T00:00:00Z",
        updated_at: "2026-12-24T00:00:00Z",
      },
      {
        id: "00000000-0000-4000-8000-000000000002",
        status: "abandoned",
        current_version: 1,
        confirmed_version: 1,
        current: version("Abandoned request"),
        created_at: "2026-12-24T00:00:00Z",
        updated_at: "2026-12-24T00:00:00Z",
      },
    ];
    await fixture(page, { role: "buyer", requirements });
    await page.getByTestId("workspace-tab-buying").click();
    const active = page.getByTestId("requirement-row-00000000-0000-4000-8000-000000000001");
    const abandoned = page.getByTestId("requirement-row-00000000-0000-4000-8000-000000000002");
    await expect(active).toBeVisible();
    await expect(active.getByRole("button", { name: "Compare", exact: true })).toBeEnabled();
    await expect(active.getByRole("button", { name: "Edit version", exact: true })).toBeEnabled();
    await expect(active.getByRole("button", { name: "Abandon", exact: true })).toBeEnabled();
    await expect(abandoned.getByRole("button", { name: "Compare", exact: true })).toBeDisabled();
    await expect(abandoned.getByRole("button", { name: "Edit version", exact: true })).toBeDisabled();
    await expect(abandoned.getByRole("button", { name: "Abandon", exact: true })).toBeDisabled();
  });

  test("purchasing forms, rows, preview cards and mobile rows use readable layout primitives", async ({
    page,
  }) => {
    const requirements = [
      {
        id: "00000000-0000-4000-8000-000000000001",
        status: "confirmed",
        current_version: 1,
        confirmed_version: 1,
        current: {
          requirement_id: "00000000-0000-4000-8000-000000000001",
          version: 1,
          raw_text: "20 packs of medium gloves in Tehran by next week",
          product_candidates: [],
          clarifications: [],
          digest: "synthetic-digest",
          status: "confirmed",
        },
        created_at: "2026-12-24T00:00:00Z",
        updated_at: "2026-12-24T00:00:00Z",
      },
    ];
    await fixture(page, { role: "buyer", requirements });
    await page.getByTestId("workspace-tab-buying").click();
    const textarea = page.locator("#requirement-text");
    await expect(textarea).toBeVisible();
    const desktopStyle = await textarea.evaluate((el) => {
      const style = getComputedStyle(el);
      const rect = el.getBoundingClientRect();
      const field = el.closest(".live-field")!;
      const label = field.querySelector("label")!;
      return {
        width: rect.width,
        height: rect.height,
        border: style.borderTopWidth,
        borderStyle: style.borderTopStyle,
        padding: style.paddingTop,
        labelDisplay: getComputedStyle(label).display,
        fieldDisplay: getComputedStyle(field).display,
      };
    });
    expect(desktopStyle.width).toBeGreaterThan(400);
    expect(desktopStyle.height).toBeGreaterThan(80);
    expect(desktopStyle.border).toBe("1px");
    expect(desktopStyle.borderStyle).toBe("solid");
    expect(desktopStyle.padding).toBe("10px");
    expect(desktopStyle.labelDisplay).toBe("block");
    expect(desktopStyle.fieldDisplay).toBe("grid");

    const row = page.getByTestId("requirement-row-00000000-0000-4000-8000-000000000001");
    const rowStyle = await row.evaluate((el) => {
      const style = getComputedStyle(el);
      const actions = el.querySelector(".live-thread-actions")!;
      const rect = el.getBoundingClientRect();
      const actionsRect = actions.getBoundingClientRect();
      return {
        display: style.display,
        borderBottomWidth: style.borderBottomWidth,
        textDisplay: getComputedStyle(el.querySelector("div")!).display,
        actionsTop: actionsRect.top,
        rowTop: rect.top,
        overflow: el.scrollWidth > el.clientWidth,
      };
    });
    expect(rowStyle.display).toBe("flex");
    expect(rowStyle.borderBottomWidth).toBe("1px");
    expect(rowStyle.textDisplay).toBe("grid");
    expect(rowStyle.actionsTop).toBeLessThan(rowStyle.rowTop + 80);
    expect(rowStyle.overflow).toBe(false);

    await textarea.fill("20 packs of medium gloves in Tehran by next week");
    await page.getByRole("button", { name: "Preview request", exact: true }).click();
    const previewCard = page.getByTestId("requirement-preview-card");
    await expect(previewCard).toBeVisible();
    const previewStyle = await previewCard.evaluate((el) => {
      const style = getComputedStyle(el);
      const structured = el.querySelector(".live-structured-preview")!;
      return {
        padding: style.paddingTop,
        border: style.borderTopWidth,
        background: style.backgroundColor,
        structuredDisplay: getComputedStyle(structured).display,
      };
    });
    expect(previewStyle.padding).toBe("16px");
    expect(previewStyle.border).toBe("1px");
    expect(previewStyle.background).not.toBe("rgba(0, 0, 0, 0)");
    expect(previewStyle.structuredDisplay).toBe("grid");

    await page.setViewportSize({ width: 390, height: 500 });
    await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
    const mobileStyle = await page.evaluate(() => {
      const rowEl = document.querySelector('[data-testid="requirement-row-00000000-0000-4000-8000-000000000001"]')!;
      const textareaEl = document.querySelector("#requirement-text")!;
      const rowRect = rowEl.getBoundingClientRect();
      const actions = rowEl.querySelector(".live-thread-actions")!;
      const nav = document.querySelector(".live-bottom-nav")!;
      const navButtons = [...nav.querySelectorAll("button")];
      const tops = navButtons.map((button) => Math.round(button.getBoundingClientRect().top));
      const panel = document.querySelector(".live-panel")!;
      const navRect = nav.getBoundingClientRect();
      const panelRect = panel.getBoundingClientRect();
      return {
        rowDirection: getComputedStyle(rowEl).flexDirection,
        rowOverflow: rowEl.scrollWidth > rowEl.clientWidth,
        textareaWidth: textareaEl.getBoundingClientRect().width,
        actionsWidth: actions.getBoundingClientRect().width,
        rowWidth: rowRect.width,
        viewportOverflow: document.documentElement.scrollWidth > innerWidth,
        navColumns: getComputedStyle(nav).gridTemplateColumns.split(" ").length,
        navButtonCount: navButtons.length,
        navRows: Math.max(...tops) - Math.min(...tops),
        navHeight: Math.round(navRect.height),
        panelBottomAboveNav: panelRect.bottom <= navRect.top + 1,
      };
    });
    expect(mobileStyle.rowDirection).toBe("column");
    expect(mobileStyle.rowOverflow).toBe(false);
    expect(mobileStyle.viewportOverflow).toBe(false);
    expect(mobileStyle.textareaWidth).toBeGreaterThan(250);
    expect(mobileStyle.actionsWidth).toBeLessThanOrEqual(mobileStyle.rowWidth + 1);
    expect(mobileStyle.navColumns).toBe(6);
    expect(mobileStyle.navButtonCount).toBe(6);
    expect(mobileStyle.navRows).toBeLessThanOrEqual(1);
    expect(mobileStyle.navHeight).toBeLessThan(90);
    expect(mobileStyle.panelBottomAboveNav).toBe(true);
  });

  test("offer search sends the visible Persian query without destructive normalization", async ({
    page,
  }) => {
    const searches: string[] = [];
    const offer = {
      offer: {
        id: "o1",
        product_id: null,
        brand: "FixtureBrand",
        model: "P1D-PHONE",
        condition: "new",
        quantity: 1,
        price_amount: 90_000_000,
        price_currency: "IRR_TOMAN",
        price_basis: "unit",
        seller_city: "تهران",
        source_message_id: "-1000000007011_1",
        created_at: "2026-12-24T00:00:00Z",
        product: { id: "p1", name: "آیفون ۱۵ پرو" },
      },
      score_breakdown: { final_score: 85, explanation: "Synthetic match" },
    };
    await fixture(page, {
      role: "buyer",
      offers: [offer],
      onRequest: (path, request) => {
        if (path === "/offers") {
          searches.push(new URL(request.url()).searchParams.get("search") || "");
        }
      },
    });
    await page.getByTestId("workspace-tab-offers").click();
    await page.getByLabel("Search offers", { exact: true }).fill("آیفون");
    await expect.poll(() => searches).toContain("آیفون");
    expect(searches).not.toContain("ایفون");
    await expect(page.locator(".live-offer")).toContainText("آیفون ۱۵ پرو");
  });

  test("cancelled requirement-change messages are not shown as delivery failures", async ({
    page,
  }) => {
    await fixture(page, { role: "buyer" });
    await page.goto(
      `/#tab=conversations&conversation=${CONVERSATION_ID}`,
    );
    const invalidated = page.getByTestId("conversation-invalidated");
    await expect(invalidated).toContainText(
      "Buyer requirement product changed",
    );
    await expect(invalidated).not.toContainText(
      "owner_requirement_product_changed",
    );
    await expect(page.locator(".live-delivery-failure-alert")).toHaveCount(0);
    const cancelled = page.locator(
      '.live-message[data-delivery-status="cancelled"]',
    );
    await expect(cancelled).toContainText("Cancelled");
    await expect(cancelled).toContainText(
      "Cancel reason: Buyer requirement product changed",
    );
    await expect(
      cancelled.locator(".live-reason").filter({
        hasText: "Buyer requirement changed",
      }),
    ).toHaveCount(1);
    await expect(cancelled.locator(".live-error-text")).toHaveCount(0);
    await expect(page.locator(".live-delivery-failure-alert")).toHaveCount(0);
    await expect(page.getByTestId("conversation-approvals")).toContainText(
      "This approval has been revoked.",
    );
    await page
      .getByRole("button", { name: "Change language", exact: true })
      .click();
    await expect(invalidated).toContainText("تغییر کالای درخواست خرید");
    await expect(invalidated).not.toContainText(
      "owner_requirement_product_changed",
    );
    await expect(cancelled).toContainText("دلیل لغو");
    await expect(cancelled).toContainText("درخواست خرید تغییر کرده است.");
  });
});
