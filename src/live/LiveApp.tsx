import { OfferDetails } from "./OfferDetails";
import { Dialog } from "./Dialog";
import { SourceCrawlPanel } from "./SourceCrawlPanel";
import React, { useEffect, useMemo, useState } from "react";
import {
  Activity,
  ArrowLeft,
  Bookmark,
  Check,
  ChevronLeft,
  ChevronRight,
  CircleHelp,
  ExternalLink,
  Globe2,
  Laptop,
  Layers,
  LoaderCircle,
  LogOut,
  MessageCircle,
  Moon,
  Pause,
  Play,
  Plus,
  Radio,
  RefreshCw,
  Search,
  Settings,
  ShieldCheck,
  SlidersHorizontal,
  Sparkles,
  Sun,
  Trash2,
  TriangleAlert,
  X,
} from "lucide-react";
import {
  ApiClient,
  ApiError,
  type Offer,
  type ScoredOffer,
  type Source,
  type SourceAssignments,
} from "../api/client";
import { useResource } from "./useResource";
import { useTheme } from "../theme/ThemeContext";
import "./live.css";
import { AccountPanel } from "./AccountPanel";
import { ComparisonModal } from "./ComparisonModal";
import { PersopLogo } from "../components/PersopLogo";
import {
  categories,
  sourceTypes,
  ingestionStatuses,
  accessTypes,
  conversationStates,
  messageStatuses,
  missingFields,
  priceBases,
  conditions,
  translateError,
  inboxSections,
  type InboxSection,
  normalizePersian,
} from "./translations";

type Tab = "offers" | "interests" | "sources" | "conversations" | "settings";
const tabs: { id: Tab; fa: string; en: string; icon: typeof Activity }[] = [
  { id: "offers", fa: "پیشنهادها", en: "Offers", icon: Activity },
  { id: "interests", fa: "نشان‌ها", en: "Bookmarks", icon: Bookmark },
  { id: "sources", fa: "منابع", en: "Sources", icon: Radio },
  {
    id: "conversations",
    fa: "گفت‌وگوها",
    en: "Conversations",
    icon: MessageCircle,
  },
  { id: "settings", fa: "تنظیمات", en: "Settings", icon: Settings },
];
function route() {
  const params = new URLSearchParams(location.hash.slice(1));
  return {
    tab: (tabs.find((t) => t.id === params.get("tab"))?.id || "offers") as Tab,
    product: params.get("product") || "",
    conversation: params.get("conversation") || "",
    q: params.get("q") || "",
    category: params.get("category") || "",
    sort: params.get("sort") || "",
    savedOnly: params.get("saved_only") === "1",
    inbox: (params.get("inbox") || "all") as InboxSection,
  };
}
function useRoute() {
  const [current, setCurrent] = useState(route);
  useEffect(() => {
    const update = () => setCurrent(route());
    window.addEventListener("hashchange", update);
    return () => window.removeEventListener("hashchange", update);
  }, []);
  return [
    current,
    (tab: Tab, extra: Record<string, string> = {}) => {
      const p = new URLSearchParams({ tab });
      for (const [k, v] of Object.entries(extra)) {
        if (v) p.set(k, v);
      }
      location.hash = p.toString();
    },
  ] as const;
}

export function LiveApp() {
  const { theme, resolvedTheme, cycleTheme } = useTheme();
  const [lang, setLang] = useState<"fa" | "en">(() =>
    localStorage.getItem("perso.language") === "en" ? "en" : "fa",
  );
  const fa = lang === "fa",
    t = (a: string, b: string) => (fa ? a : b);
  const [authVersion, setAuthVersion] = useState(0);
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [connecting, setConnecting] = useState(false);
  const [authError, setAuthError] = useState("");
  const [current, navigate] = useRoute();
  const [version, setVersion] = useState(0);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");
  const [noticeFailed, setNoticeFailed] = useState(false);
  const [search, setSearch] = useState(() => current.q);
  const [debouncedSearch, setDebouncedSearch] = useState(() => current.q);
  const [categoryFilter, setCategoryFilter] = useState(() => current.category);
  const [catalogCategory, setCatalogCategory] = useState("");
  const [savedOnly, setSavedOnly] = useState(() => current.savedOnly);
  const [inboxTab, setInboxTab] = useState<InboxSection>(() => current.inbox);
  const [comparingOffers, setComparingOffers] = useState<ScoredOffer[] | null>(
    null,
  );
  const [adminCreateOpen, setAdminCreateOpen] = useState(false);
  const [productPickerOpen, setProductPickerOpen] = useState(false);
  const [deleteProductID, setDeleteProductID] = useState<string | null>(null);
  const [interestSaving, setInterestSaving] = useState<string | null>(null);
  const [sort, setSort] = useState(() => current.sort || "best_offer");
  const [offset, setOffset] = useState(0);
  const [address, setAddress] = useState("");
  const [confirmDelete, setConfirmDelete] = useState<Source | null>(null);
  const [resolution, setResolution] = useState<
    Awaited<ReturnType<ApiClient["resolve"]>>["data"] | null
  >(null);
  const [assignmentSource, setAssignmentSource] = useState<string | null>(null);
  const [assignmentData, setAssignmentData] = useState<
    Record<string, SourceAssignments>
  >({});
  const [assignmentDrafts, setAssignmentDrafts] = useState<
    Record<string, string[]>
  >({});
  const [assignmentLoading, setAssignmentLoading] = useState<string | null>(
    null,
  );
  const [catalogDraft, setCatalogDraft] = useState({
    name: "",
    category: "",
    unit: "",
    pack_size: "",
    prescription_required: false,
    expiry_required: false,
  });
  const [interestDrafts, setInterestDrafts] = useState<
    Record<
      string,
      { max_price_amount: string; min_quantity: string; preferred_city: string }
    >
  >({});
  const [catalogOffset, setCatalogOffset] = useState(0);
  const [catalogSearch, setCatalogSearch] = useState("");
  const [debouncedCatalogSearch, setDebouncedCatalogSearch] = useState("");
  const [convOffset, setConvOffset] = useState(0);
  const [knownProducts, setKnownProducts] = useState<Record<string, string>>(
    {},
  );
  useEffect(() => {
    if (!confirmDelete) return;
    const previous = document.activeElement as HTMLElement | null;
    function handle(event: KeyboardEvent) {
      if (event.key === "Escape") setConfirmDelete(null);
      if (event.key !== "Tab") return;
      const controls = Array.from(
        document.querySelectorAll<HTMLButtonElement>(
          ".live-modal button:not(:disabled)",
        ),
      );
      if (!controls.length) return;
      if (event.shiftKey && document.activeElement === controls[0]) {
        event.preventDefault();
        controls.at(-1)?.focus();
      } else if (
        !event.shiftKey &&
        document.activeElement === controls.at(-1)
      ) {
        event.preventDefault();
        controls[0].focus();
      }
    }
    document.addEventListener("keydown", handle);
    return () => {
      document.removeEventListener("keydown", handle);
      previous?.focus();
    };
  }, [confirmDelete]);
  const api = useMemo(() => new ApiClient(), []);
  const session = useResource(() => api.session(), [api, authVersion]);
  const ready = !!session.value && !session.error;
  const marketplace = ready && !!session.value?.data.marketplace_access;
  const canAssignSources = ["admin", "super_admin"].includes(
    session.value?.data.user?.role || "",
  );
  useEffect(() => {
    sessionStorage.removeItem("perso.apiToken");
  }, []);
  useEffect(() => {
    const prefs = session.value?.data.user?.preferences;
    if (prefs) {
      setLang(prefs.language);
      setSort(prefs.default_sort);
    }
  }, [
    session.value?.data.user?.preferences.language,
    session.value?.data.user?.preferences.default_sort,
  ]);
  useEffect(() => {
    const timer = setTimeout(() => {
      setDebouncedSearch(search);
      setOffset(0);
    }, 280);
    return () => clearTimeout(timer);
  }, [search]);

  useEffect(() => {
    const timer = setTimeout(() => {
      setDebouncedCatalogSearch(catalogSearch);
      setCatalogOffset(0);
    }, 280);
    return () => clearTimeout(timer);
  }, [catalogSearch]);

  useEffect(() => {
    const extra: Record<string, string> = {};
    if (debouncedSearch.trim()) extra.q = debouncedSearch.trim();
    if (categoryFilter) extra.category = categoryFilter;
    if (sort && sort !== "best_offer") extra.sort = sort;
    if (current.product) extra.product = current.product;
    if (current.conversation) extra.conversation = current.conversation;
    if (savedOnly) extra.saved_only = "1";
    if (inboxTab && inboxTab !== "all") extra.inbox = inboxTab;
    navigate(current.tab, extra);
  }, [
    debouncedSearch,
    categoryFilter,
    sort,
    current.product,
    current.conversation,
    savedOnly,
    inboxTab,
    current.tab,
  ]);

  const products = useResource(
    () =>
      api.products(
        new URLSearchParams({
          limit: "20",
          offset: String(catalogOffset),
          ...(debouncedCatalogSearch.trim()
            ? { search: debouncedCatalogSearch.trim() }
            : {}),
          ...(catalogCategory ? { category: catalogCategory } : {}),
        }),
      ),
    [api, version, catalogOffset, debouncedCatalogSearch, catalogCategory],
    ready,
  );
  useEffect(() => {
    if (products.value?.data) {
      setKnownProducts((prev) => {
        const next = { ...prev };
        for (const p of products.value!.data) {
          next[p.id] = p.name;
        }
        return next;
      });
    }
  }, [products.value?.data]);
  const interests = useResource(() => api.interests(), [api, version], ready);
  const sources = useResource(() => api.sources(), [api, version], marketplace);
  const gateway = useResource(
    () => api.gateway(),
    [api, version],
    marketplace && canAssignSources,
  );
  const accounts = useResource(
    () => api.users(),
    [api, version],
    ready && canAssignSources && current.tab === "sources",
  );
  const conversations = useResource(
    () =>
      api.conversations(
        new URLSearchParams({
          limit: "20",
          offset: String(convOffset),
        }),
      ),
    [api, version, convOffset],
    marketplace && current.tab === "conversations",
  );
  const offers = useResource(
    () => {
      const q =
        normalizePersian(debouncedSearch.trim()) || debouncedSearch.trim();
      return api.offers(
        new URLSearchParams({
          sort_by: sort,
          with_scores: "true",
          limit: "20",
          offset: String(offset),
          ...(current.product ? { product_id: current.product } : {}),
          ...(q ? { search: q } : {}),
          ...(categoryFilter ? { category: categoryFilter } : {}),
        }),
      );
    },
    [
      api,
      sort,
      offset,
      current.product,
      version,
      debouncedSearch,
      categoryFilter,
    ],
    marketplace && current.tab === "offers",
  );
  const details = useResource(
    () => api.conversation(current.conversation),
    [api, current.conversation, version],
    marketplace && !!current.conversation,
  );
  const stats = useResource(
    () => api.statistics(current.product),
    [api, current.product, version],
    marketplace && !!current.product,
  );
  useEffect(() => {
    document.documentElement.lang = lang;
    document.documentElement.dir = fa ? "rtl" : "ltr";
    localStorage.setItem("perso.language", lang);
  }, [lang]);
  useEffect(() => {
    setOffset(0);
  }, [sort, current.product]);
  useEffect(() => {
    const timer = setInterval(() => {
      if (document.visibilityState === "visible" && !busy) {
        setVersion((v) => v + 1);
        void session.refresh();
      }
    }, 30000);
    return () => clearInterval(timer);
  }, [busy]);
  const number = (n: number) =>
    new Intl.NumberFormat(
      session.value?.data.user?.preferences.number_format === "latin"
        ? "en-US"
        : fa
          ? "fa-IR"
          : "en-US",
    ).format(n);
  const money = (offer: Offer) =>
    offer.price_amount == null
      ? t("قیمت اعلام نشده", "Price not provided")
      : `${number(offer.price_currency === "IRR_RIAL" ? Math.trunc(offer.price_amount / 10) : offer.price_amount)} ${t("تومان", "Toman")}`;
  const date = (v?: string | null) =>
    v
      ? new Intl.DateTimeFormat(fa ? "fa-IR" : "en-GB", {
          dateStyle: "medium",
          ...(session.value?.data.user?.preferences.number_format === "latin"
            ? { numberingSystem: "latn" }
            : {}),
          timeStyle: "short",
        }).format(new Date(v))
      : t("هنوز همگام نشده", "Not synced yet");
  async function connect(e: React.FormEvent) {
    e.preventDefault();
    setConnecting(true);
    setAuthError("");
    try {
      await api.login(username.trim(), password);
      setPassword("");
      setAuthVersion((v) => v + 1);
    } catch (e) {
      setAuthError(translateError(e, fa));
    } finally {
      setConnecting(false);
    }
  }
  async function mutate(action: () => Promise<unknown>, success: string) {
    setBusy(true);
    setNotice("");
    setNoticeFailed(false);
    try {
      await action();
      setNotice(success);
      setVersion((v) => v + 1);
    } catch (e) {
      setNoticeFailed(true);
      setNotice(translateError(e, fa));
    } finally {
      setBusy(false);
    }
  }
  function signedOut() {
    setPassword("");
    setNotice("");
    setAuthVersion((v) => v + 1);
    navigate("settings");
  }
  async function logout() {
    try {
      await api.logout();
      signedOut();
    } catch (e) {
      setNoticeFailed(true);
      setNotice(translateError(e, fa));
    }
  }
  async function toggleLanguage() {
    const language = fa ? "en" : "fa";
    if (!ready || !session.value?.data.user) {
      setLang(language);
      return;
    }
    try {
      await api.preferences({
        ...session.value.data.user.preferences,
        language,
      });
      setLang(language);
      await session.refresh();
    } catch (e) {
      setNoticeFailed(true);
      setNotice(translateError(e, fa));
    }
  }
  const errorBox = (error: Error | null, retry?: () => void) =>
    error ? (
      <div className="live-alert" role="alert">
        <CircleHelp size={19} />
        <span>{translateError(error, fa)}</span>
        {retry && <button onClick={retry}>{t("تلاش مجدد", "Retry")}</button>}
      </div>
    ) : null;
  const empty = (
    title: string,
    description: string,
    action?: React.ReactNode,
  ) => (
    <div className="live-empty">
      <Sparkles size={30} />
      <h3>{title}</h3>
      <p>{description}</p>
      {action}
    </div>
  );
  const interestList = interests.value?.data || [];
  const isInterested = (id: string) =>
    interestList.some((i) => i.product_id === id);
  const hasOfferFilters = !!(
    search.trim() ||
    categoryFilter ||
    current.product
  );
  function clearOfferFilters() {
    setSearch("");
    setCategoryFilter("");
    setOffset(0);
    navigate("offers");
  }
  const interestFor = (id: string) =>
    interestList.find((i) => i.product_id === id);
  const pickerCatalog = products.value?.data || [];
  const catalog = interestList.flatMap((interest) => {
    const product =
      pickerCatalog.find((p) => p.id === interest.product_id) ||
      interest.product;
    return product ? [product] : [];
  });
  const productName = (id?: string | null) =>
    (id && (catalog.find((p) => p.id === id)?.name || knownProducts[id])) ||
    t("محصول", "Product");
  function toggleInterest(id: string) {
    const existing = interestList.find((i) => i.product_id === id);
    void mutate(
      () => (existing ? api.removeInterest(existing.id) : api.addInterest(id)),
      existing
        ? t("نشان حذف شد.", "Interest removed.")
        : t("نشان ذخیره شد.", "Interest saved."),
    );
  }
  function removeInterest(productID: string) {
    const interest = interestFor(productID);
    if (!interest) return;
    void mutate(
      () => api.removeInterest(interest.id),
      t("نشان حذف شد.", "Product removed from watch list."),
    );
  }
  function saveInterestFilters(productID: string) {
    const interest = interestFor(productID);
    const draft = interestDrafts[productID];
    if (!interest || !draft) return;
    setInterestSaving(productID);
    void mutate(
      async () => {
        try {
          await api.updateInterest(interest.id, {
            max_price_amount: draft.max_price_amount
              ? Number(draft.max_price_amount)
              : null,
            min_quantity: draft.min_quantity
              ? Number(draft.min_quantity)
              : null,
            preferred_city: draft.preferred_city,
          });
        } finally {
          setInterestSaving(null);
        }
      },
      t("فیلترهای نشان ذخیره شد.", "Interest filters saved."),
    );
  }
  function openComparison(row: ScoredOffer) {
    const pId = row.offer.product_id;
    const allLoaded = offers.value?.data || [];
    let matches = pId
      ? allLoaded.filter((r) => r.offer.product_id === pId)
      : [];
    if (matches.length < 2) {
      matches = allLoaded.filter(
        (r) =>
          r.offer.id === row.offer.id ||
          (row.offer.product?.category &&
            r.offer.product?.category === row.offer.product.category) ||
          (row.offer.brand && r.offer.brand === row.offer.brand),
      );
    }
    if (!matches.some((m) => m.offer.id === row.offer.id)) {
      matches.unshift(row);
    }
    setComparingOffers(matches.slice(0, 4));
  }
  function createCatalogProduct(event: React.FormEvent) {
    event.preventDefault();
    void mutate(
      async () => {
        await api.createProduct({
          name: catalogDraft.name.trim(),
          category: catalogDraft.category.trim(),
          unit: catalogDraft.unit.trim(),
          ...(catalogDraft.pack_size
            ? { pack_size: Number(catalogDraft.pack_size) }
            : {}),
          prescription_required: catalogDraft.prescription_required,
          expiry_required: catalogDraft.expiry_required,
        });
        setAdminCreateOpen(false);
        setProductPickerOpen(true);
        setCatalogSearch("");
        setCatalogCategory("");
        setCatalogOffset(0);
        setCatalogDraft({
          name: "",
          category: "",
          unit: "",
          pack_size: "",
          prescription_required: false,
          expiry_required: false,
        });
      },
      t("محصول اضافه شد.", "Product added."),
    );
  }
  async function toggleAssignments(sourceID: string) {
    if (assignmentSource === sourceID) {
      setAssignmentSource(null);
      return;
    }
    setAssignmentSource(sourceID);
    if (assignmentData[sourceID]) return;
    setAssignmentLoading(sourceID);
    try {
      const result = await api.assignments(sourceID);
      setAssignmentData((current) => ({
        ...current,
        [sourceID]: result.data,
      }));
      setAssignmentDrafts((current) => ({
        ...current,
        [sourceID]: result.data.buyer_ids,
      }));
    } catch (e) {
      setNoticeFailed(true);
      setNotice(translateError(e, fa));
    } finally {
      setAssignmentLoading(null);
    }
  }
  function toggleBuyerAssignment(sourceID: string, buyerID: string) {
    setAssignmentDrafts((current) => {
      const selected = current[sourceID] || [];
      return {
        ...current,
        [sourceID]: selected.includes(buyerID)
          ? selected.filter((id) => id !== buyerID)
          : [...selected, buyerID],
      };
    });
  }
  function saveAssignments(sourceID: string) {
    const current = assignmentData[sourceID];
    if (!current) return;
    void mutate(
      async () => {
        const result = await api.replaceAssignments(
          sourceID,
          assignmentDrafts[sourceID] || [],
          current.version,
        );
        setAssignmentData((data) => ({ ...data, [sourceID]: result.data }));
        setAssignmentDrafts((drafts) => ({
          ...drafts,
          [sourceID]: result.data.buyer_ids,
        }));
      },
      t("دسترسی خریداران ذخیره شد.", "Buyer assignments saved."),
    );
  }
  const title = tabs.find((tab) => tab.id === current.tab)!;
  if (session.loading && !session.value && !authError)
    return (
      <div className="live-app live-loading" role="status">
        {t("در حال بررسی نشست…", "Checking session…")}
      </div>
    );
  if (!ready)
    return (
      <div className="live-app live-login" dir={fa ? "rtl" : "ltr"}>
        <nav
          className="live-login-tools"
          aria-label={t("گزینه‌های نمایش", "Display options")}
        >
          <button
            type="button"
            data-testid="login-theme-toggle"
            onClick={cycleTheme}
            aria-label={
              fa
                ? `تغییر حالت نمایش؛ فعلی: ${theme === "system" ? "خودکار" : theme === "dark" ? "تیره" : "روشن"}`
                : `Change theme; current: ${theme}`
            }
            title={
              fa
                ? `حالت نمایش: ${theme === "system" ? "سیستم" : theme === "dark" ? "تیره" : "روشن"}`
                : `Theme: ${theme === "system" ? "System" : theme === "dark" ? "Dark" : "Light"}`
            }
          >
            {theme === "system" ? (
              <Laptop size={17} />
            ) : resolvedTheme === "dark" ? (
              <Moon size={17} />
            ) : (
              <Sun size={17} />
            )}
          </button>
          <button type="button" onClick={() => void toggleLanguage()}>
            <Globe2 size={17} /> {fa ? "English" : "فارسی"}
          </button>
          <a href="?mode=demo">{t("پیش‌نمایش", "Preview")}</a>
        </nav>
        <div className="live-login-art">
          <div className="live-brand">
            <PersopLogo showWordmark={false} />
          </div>
          <h1>{t("تلگرام تو، به سبک تو", "Your Telegram, Your Way")}</h1>
        </div>
        <form className="live-login-form" onSubmit={connect}>
          <h2>{t("ورود به فضای کاربری", "Log in")}</h2>
          <label htmlFor="username">{t("نام کاربری", "Username")}</label>
          <input
            id="username"
            dir="ltr"
            autoComplete="username"
            required
            value={username}
            onChange={(e) => setUsername(e.target.value)}
          />
          <label htmlFor="password">{t("رمز عبور", "Password")}</label>
          <input
            id="password"
            type="password"
            dir="ltr"
            autoComplete="current-password"
            required
            value={password}
            onChange={(e) => setPassword(e.target.value)}
          />
          {session.error &&
            !(
              session.error instanceof ApiError && session.error.status === 401
            ) && (
              <p role="alert">
                {translateError(session.error, fa)}{" "}
                <button type="button" onClick={() => void session.refresh()}>
                  {t("تلاش مجدد", "Retry")}
                </button>
              </p>
            )}
          {authError && (
            <p role="alert" className="live-error-text">
              {authError}
            </p>
          )}
          <button className="live-primary" disabled={connecting} type="submit">
            {connecting && (
              <LoaderCircle className="live-spin" aria-hidden="true" />
            )}
            {connecting
              ? t("در حال ورود…", "Logging in…")
              : t("ورود", "Log in")}
          </button>
        </form>
      </div>
    );
  return (
    <div className="live-app" dir={fa ? "rtl" : "ltr"}>
      <header className="live-header">
        <a href="#tab=offers" className="live-brand">
          <PersopLogo />
        </a>
        <div className="live-header-actions">
          {(offers.isRefreshing ||
            products.isRefreshing ||
            conversations.isRefreshing) && (
            <span className="live-updating-indicator">
              <LoaderCircle size={13} className="live-spin" />
              {t("در حال به‌روزرسانی…", "Updating…")}
            </span>
          )}
          <span
            role="status"
            aria-label={
              !canAssignSources || gateway.value?.data.connected
                ? undefined
                : t(
                    "اتصال تلگرام؛ نیاز به بررسی",
                    "Telegram connection; needs attention",
                  )
            }
            title={
              !canAssignSources || gateway.value?.data.connected
                ? undefined
                : t("نیاز به بررسی", "Needs attention")
            }
            className={`live-status ${!canAssignSources ? "is-buyer" : gateway.value?.data.connected ? "is-connected" : "is-warning"}`}
          >
            {!canAssignSources || gateway.value?.data.connected ? (
              <span className="live-status-dot" aria-hidden="true" />
            ) : (
              <TriangleAlert size={13} aria-hidden="true" />
            )}
            <span className="live-status-label">
              {!canAssignSources
                ? t("حساب خریدار", "Buyer account")
                : gateway.value?.data.mock
                  ? t("اتصال آزمایشی", "Mock connection")
                  : gateway.value?.data.connected
                    ? t("تلگرام متصل", "Telegram connected")
                    : t("اتصال تلگرام", "Telegram connection")}
            </span>
          </span>
          <button
            className="live-icon"
            data-testid="live-header-theme-toggle"
            aria-label={
              fa
                ? `تغییر حالت نمایش (حالت فعلی: ${theme === "system" ? "هماهنگ با سیستم" : theme === "dark" ? "تیره" : "روشن"})`
                : `Toggle theme (current: ${theme})`
            }
            title={
              fa
                ? `حالت نمایش: ${theme === "system" ? "سیستم" : theme === "dark" ? "تیره" : "روشن"}`
                : `Theme: ${theme === "system" ? "System" : theme === "dark" ? "Dark" : "Light"}`
            }
            onClick={cycleTheme}
          >
            {theme === "system" ? (
              <Laptop size={20} />
            ) : resolvedTheme === "dark" ? (
              <Moon size={20} />
            ) : (
              <Sun size={20} />
            )}
          </button>
          <button
            className="live-icon"
            aria-label={t("تغییر زبان", "Change language")}
            onClick={() => void toggleLanguage()}
          >
            <Globe2 size={20} />
          </button>
          <button
            className="live-icon"
            aria-label={t("خروج از حساب", "Sign out")}
            onClick={logout}
          >
            <LogOut size={20} />
          </button>
        </div>
      </header>
      <aside className="live-sidebar">
        {tabs.map((tab) => (
          <button
            key={tab.id}
            data-testid={`workspace-tab-${tab.id}`}
            aria-label={fa ? tab.fa : tab.en}
            className={tab.id === current.tab ? "active" : ""}
            onClick={() => navigate(tab.id)}
          >
            <tab.icon size={20} />
            <span>{fa ? tab.fa : tab.en}</span>
            {tab.id === "interests" && (
              <small>{number(interestList.length)}</small>
            )}
          </button>
        ))}
      </aside>
      <main
        className={`live-main ${current.tab === "settings" ? "live-main-settings" : ""}`}
      >
        <div className="live-page-heading">
          <div>
            <h1>{fa ? title.fa : title.en}</h1>
          </div>
          <button
            className="live-secondary"
            disabled={busy}
            onClick={() => setVersion((v) => v + 1)}
          >
            <RefreshCw size={17} />
            {t("به‌روزرسانی", "Refresh")}
          </button>
        </div>
        {errorBox(session.error, () => void session.refresh())}
        {session.loading && !ready && (
          <div className="live-loading">
            <LoaderCircle className="live-spin" />{" "}
            {t("در حال اتصال…", "Connecting…")}
          </div>
        )}
        {notice && (
          <div
            className={noticeFailed ? "live-alert" : "live-notice"}
            role={noticeFailed ? "alert" : "status"}
          >
            <span>{notice}</span>
            <button
              className="live-icon"
              aria-label={t("بستن پیام", "Dismiss message")}
              onClick={() => setNotice("")}
            >
              <X size={18} />
            </button>
          </div>
        )}
        {ready && (
          <>
            {session.value?.data.demo && (
              <div className="live-banner">
                {t(
                  "احراز هویت آزمایشی سرور فعال است.",
                  "Server demo authentication is enabled.",
                )}
              </div>
            )}
            {current.tab === "offers" && marketplace && (
              <>
                <p className="live-result-count">
                  {number(offers.value?.meta?.total || 0)}{" "}
                  {t("پیشنهاد", "offers")}
                </p>
                <div className="live-filters">
                  <label className="live-search">
                    <Search size={18} />
                    <input
                      id="offers-search"
                      value={search}
                      onChange={(e) => setSearch(e.target.value)}
                      placeholder={t(
                        "جست‌وجوی پیشنهادها…",
                        "Search offers (product, brand, city)…",
                      )}
                      aria-label={t("جست‌وجوی پیشنهادها", "Search offers")}
                    />
                  </label>
                  <label className="live-select">
                    <SlidersHorizontal size={17} />
                    <select
                      aria-label={t("محصول", "Product")}
                      value={current.product}
                      onChange={(e) =>
                        navigate(
                          "offers",
                          e.target.value ? { product: e.target.value } : {},
                        )
                      }
                    >
                      <option value="">
                        {t("همه محصولات", "All products")}
                      </option>
                      {catalog.map((p) => (
                        <option value={p.id} key={p.id}>
                          {p.name}
                        </option>
                      ))}
                    </select>
                  </label>
                  <select
                    className="live-category-select"
                    aria-label={t("دسته‌بندی", "Category")}
                    value={categoryFilter}
                    onChange={(e) => {
                      setCategoryFilter(e.target.value);
                      setOffset(0);
                    }}
                  >
                    <option value="">
                      {t("همه دسته‌ها", "All categories")}
                    </option>
                    {Object.entries(categories).map(([k, [faName, enName]]) => (
                      <option key={k} value={k}>
                        {fa ? faName : enName}
                      </option>
                    ))}
                  </select>
                  <select
                    className="live-sort"
                    aria-label={t("مرتب‌سازی", "Sort")}
                    value={sort}
                    onChange={(e) => setSort(e.target.value)}
                  >
                    <option value="best_offer">
                      {t("بهترین پیشنهاد", "Best offer")}
                    </option>
                    <option value="lowest_price">
                      {t("کمترین قیمت", "Lowest price")}
                    </option>
                    <option value="highest_price">
                      {t("بیشترین قیمت", "Highest price")}
                    </option>
                    <option value="newest">{t("جدیدترین", "Newest")}</option>
                  </select>
                </div>
                {current.product && (
                  <div className="live-stat-row">
                    {stats.value?.data.sample_count ? (
                      <>
                        <div>
                          <small>{t("کمترین قیمت", "Lowest price")}</small>
                          <strong>
                            {number(stats.value.data.min_price)}{" "}
                            {t("تومان", "Toman")}
                          </strong>
                        </div>
                        <div>
                          <small>{t("میانه قیمت", "Median price")}</small>
                          <strong>
                            {number(stats.value.data.median_price)}{" "}
                            {t("تومان", "Toman")}
                          </strong>
                        </div>
                        <div>
                          <small>
                            {t("تعداد نمونه معتبر", "Eligible samples")}
                          </small>
                          <strong>
                            {number(stats.value.data.sample_count)}
                          </strong>
                        </div>
                      </>
                    ) : (
                      <p>
                        {t(
                          "هنوز داده کافی برای مقایسه وجود ندارد.",
                          "Not enough eligible data to compare yet.",
                        )}
                      </p>
                    )}
                  </div>
                )}
                {errorBox(offers.error, () => void offers.refresh())}
                {errorBox(stats.error)}
                {offers.loading && !offers.value && (
                  <div className="live-loading">
                    <LoaderCircle className="live-spin" />
                    {t("در حال دریافت پیشنهادها…", "Loading offers…")}
                  </div>
                )}
                {debouncedSearch.trim() && (
                  <div className="live-search-feedback">
                    <span>
                      {t(
                        `${number(offers.value?.meta?.total ?? offers.value?.data.length ?? 0)} پیشنهاد برای «${debouncedSearch}»`,
                        `${number(offers.value?.meta?.total ?? offers.value?.data.length ?? 0)} offers for “${debouncedSearch}”`,
                      )}
                    </span>
                    <button
                      className="live-secondary"
                      type="button"
                      onClick={() => {
                        setSearch("");
                        setDebouncedSearch("");
                      }}
                    >
                      {t("پاک کردن جست‌وجو", "Clear search")}
                    </button>
                  </div>
                )}
                <div className="live-offer-grid">
                  {(offers.value?.data || []).map((row) => (
                    <article className="live-offer" key={row.offer.id}>
                      <div className="live-offer-top">
                        <span className="live-offer-icon">
                          <Activity size={21} />
                        </span>
                        <div>
                          <h3>
                            {row.offer.product?.name ||
                              `${row.offer.brand || ""} ${row.offer.model || t("کالای شناسایی‌نشده", "Unmatched listing")}`}
                          </h3>
                          <p>
                            {row.offer.brand} ·{" "}
                            {t(
                              ...(conditions[row.offer.condition] ||
                                conditions.unknown),
                            )}
                          </p>
                        </div>
                        {row.offer.product_id && (
                          <button
                            data-testid={`interest-toggle-${row.offer.product_id}`}
                            disabled={busy}
                            className={`live-icon ${isInterested(row.offer.product_id) ? "saved" : ""}`}
                            aria-label={t("تغییر نشان", "Toggle bookmark")}
                            onClick={() =>
                              toggleInterest(row.offer.product_id!)
                            }
                          >
                            <Bookmark
                              size={19}
                              fill={
                                isInterested(row.offer.product_id)
                                  ? "currentColor"
                                  : "none"
                              }
                            />
                          </button>
                        )}
                      </div>
                      <div className="live-offer-price">
                        <div>
                          <strong>{money(row.offer)}</strong>
                          <span className="live-price-basis">
                            (
                            {t(
                              ...(priceBases[
                                row.offer.price_basis || "unknown"
                              ] || priceBases.unknown),
                            )}
                            )
                          </span>
                        </div>
                        <span className="live-score">
                          {number(Math.round(row.score_breakdown.final_score))}
                          <small>/{number(100)}</small>
                        </span>
                      </div>
                      <div className="live-offer-meta">
                        <span>
                          {row.offer.seller_city ||
                            t("شهر نامشخص", "City unknown")}
                          {row.offer.seller_area
                            ? ` · ${row.offer.seller_area}`
                            : ""}
                        </span>
                        <span>
                          {t("تعداد", "Qty")} {number(row.offer.quantity)}
                        </span>
                      </div>
                      <div className="live-offer-footer">
                        <time>
                          {date(
                            row.offer.source_published_at ||
                              row.offer.created_at,
                          )}
                        </time>
                        <div style={{ display: "flex", gap: 6 }}>
                          <button
                            type="button"
                            className="live-secondary"
                            onClick={() => openComparison(row)}
                          >
                            <Layers size={14} />
                            {t("مقایسه", "Compare")}
                          </button>
                          {row.offer.product_id && (
                            <button
                              type="button"
                              onClick={() =>
                                navigate("offers", {
                                  product: row.offer.product_id!,
                                })
                              }
                            >
                              {t("فیلتر این کالا", "Filter")}
                              <ChevronLeft size={14} />
                            </button>
                          )}
                        </div>
                      </div>
                      <OfferDetails api={api} id={row.offer.id} fa={fa}>
                        <p>{row.score_breakdown.explanation}</p>
                        <div className="live-provenance">
                          <div className="live-provenance-header">
                            <strong>
                              {row.offer.source?.title ||
                                t(
                                  "منبع تلگرام ثبت‌شده",
                                  "Registered Telegram source",
                                )}
                            </strong>
                            <span className="live-pill">
                              {row.offer.source?.source_type
                                ? t(
                                    ...(sourceTypes[
                                      row.offer.source.source_type
                                    ] || [
                                      row.offer.source.source_type,
                                      row.offer.source.source_type,
                                    ]),
                                  )
                                : t("کانال", "Channel")}
                            </span>
                          </div>
                          <small dir="ltr">
                            {row.offer.source?.username
                              ? `@${row.offer.source.username}`
                              : row.offer.source?.telegram_peer_id
                                ? String(row.offer.source.telegram_peer_id)
                                : row.offer.source_message_id}
                          </small>
                          <small>
                            {t("زمان انتشار پیام", "Published at")}:{" "}
                            {date(
                              row.offer.source_published_at ||
                                row.offer.created_at,
                            )}
                          </small>
                          {(() => {
                            const msgIdParts =
                              row.offer.source_message_id.split("_");
                            const msgNum =
                              msgIdParts.length > 1 ? msgIdParts[1] : "";
                            if (
                              row.offer.source?.username &&
                              row.offer.source?.access_type === "public" &&
                              msgNum
                            ) {
                              return (
                                <a
                                  className="live-provenance-link"
                                  href={`https://t.me/${row.offer.source.username}/${msgNum}`}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                >
                                  <ExternalLink size={14} />
                                  {t(
                                    "مشاهده در تلگرام",
                                    "View original message in Telegram",
                                  )}
                                </a>
                              );
                            }
                            return (
                              <small className="live-muted">
                                {t(
                                  "این آگهی از یک منبع خصوصی یا گروهی بدون پیوند عمومی دریافت شده است.",
                                  "This listing is from a private source or group; public direct link is unavailable.",
                                )}
                              </small>
                            );
                          })()}
                        </div>
                        <p>
                          {t(
                            "این امتیاز، تأیید فروشنده نیست.",
                            "The score evaluates price and fit; it does not verify the seller.",
                          )}
                        </p>
                      </OfferDetails>
                    </article>
                  ))}
                </div>
                {!offers.loading &&
                  !offers.error &&
                  hasOfferFilters &&
                  (offers.value?.data || []).length === 0 &&
                  empty(
                    t("پیشنهادی پیدا نشد", "No matching offers found"),
                    t(
                      "عبارت جست‌وجو را تغییر دهید یا فیلتر را پاک کنید.",
                      "Try different search keywords or clear the filter.",
                    ),
                    <button
                      className="live-secondary"
                      type="button"
                      onClick={clearOfferFilters}
                    >
                      {t("پاک کردن فیلترها", "Clear filters")}
                    </button>,
                  )}
                {!offers.loading &&
                  !offers.error &&
                  !hasOfferFilters &&
                  offers.value?.data.length === 0 &&
                  empty(
                    t("هنوز پیشنهادی نیست", "No offers yet"),
                    t(
                      "منابع و فیلترها را بررسی کنید.",
                      "Check sources and filters.",
                    ),
                    <button
                      className="live-primary"
                      onClick={() => navigate("sources")}
                    >
                      <Plus size={18} />
                      {t("بررسی منابع", "View sources")}
                    </button>,
                  )}
                {(offers.value?.meta?.total || 0) > 20 && (
                  <div className="live-pagination">
                    <button
                      disabled={offset === 0 || offers.loading}
                      onClick={() => setOffset((v) => Math.max(0, v - 20))}
                    >
                      <ChevronRight />
                      {t("قبلی", "Previous")}
                    </button>
                    <span>
                      {number(offset + 1)}–
                      {number(Math.min(offset + 20, offers.value!.meta!.total))}{" "}
                      / {number(offers.value!.meta!.total)}
                    </span>
                    <button
                      disabled={
                        offset + 20 >= offers.value!.meta!.total ||
                        offers.loading
                      }
                      onClick={() => setOffset((v) => v + 20)}
                    >
                      {t("بعدی", "Next")}
                      <ChevronLeft />
                    </button>
                  </div>
                )}
              </>
            )}
            {current.tab === "interests" && (
              <>
                {errorBox(products.error, () => void products.refresh())}
                {errorBox(interests.error, () => void interests.refresh())}
                <div className="live-bookmark-toolbar">
                  <button
                    className="live-primary"
                    onClick={() => {
                      setCatalogSearch("");
                      setCatalogCategory("");
                      setCatalogOffset(0);
                      setProductPickerOpen(true);
                    }}
                  >
                    <Plus size={18} />
                    {t("افزودن محصول", "Add product")}
                  </button>
                  <span className="live-muted">
                    {number(interestList.length)} {t("نشان", "bookmarks")}
                  </span>
                </div>
                {canAssignSources && adminCreateOpen && (
                  <Dialog
                    error={noticeFailed ? notice : undefined}
                    title={t("محصول جدید", "New product")}
                    onClose={() => setAdminCreateOpen(false)}
                  >
                    <form
                      className="live-panel live-catalog-form"
                      onSubmit={createCatalogProduct}
                      style={{ marginBottom: 20 }}
                    >
                      <div className="live-input-action">
                        <label>
                          {t("نام محصول", "Product name")}
                          <input
                            required
                            aria-label={t("نام محصول", "Product name")}
                            placeholder={t(
                              "مثلاً: سرنگ ۵ میلی‌لیتری",
                              "e.g. 5 ml syringe",
                            )}
                            value={catalogDraft.name}
                            onChange={(e) =>
                              setCatalogDraft({
                                ...catalogDraft,
                                name: e.target.value,
                              })
                            }
                          />
                        </label>
                        <label>
                          {t("دسته‌بندی", "Category")}
                          <input
                            required
                            dir="ltr"
                            aria-label={t("دسته‌بندی", "Category")}
                            placeholder={t(
                              "medical_consumables",
                              "Category (e.g. medical_consumables)",
                            )}
                            value={catalogDraft.category}
                            onChange={(e) =>
                              setCatalogDraft({
                                ...catalogDraft,
                                category: e.target.value,
                              })
                            }
                          />
                        </label>
                        <label>
                          {t("واحد بسته‌بندی", "Packaging unit")}
                          <input
                            aria-label={t("واحد بسته‌بندی", "Packaging unit")}
                            placeholder={t(
                              "مثلاً: جعبه",
                              "Packaging unit (e.g. box)",
                            )}
                            value={catalogDraft.unit}
                            onChange={(e) =>
                              setCatalogDraft({
                                ...catalogDraft,
                                unit: e.target.value,
                              })
                            }
                          />
                        </label>
                        <label>
                          {t("تعداد در هر بسته", "Pack size")}
                          <input
                            type="number"
                            min="1"
                            aria-label={t(
                              "تعداد در هر بسته (عدد)",
                              "Pack size (units)",
                            )}
                            placeholder={t(
                              "تعداد در هر بسته (عدد)",
                              "Pack size (units)",
                            )}
                            value={catalogDraft.pack_size}
                            onChange={(e) =>
                              setCatalogDraft({
                                ...catalogDraft,
                                pack_size: e.target.value,
                              })
                            }
                          />
                        </label>
                        <button
                          className="live-primary"
                          disabled={busy}
                          type="submit"
                        >
                          <Plus size={17} />
                          {t("افزودن محصول", "Add")}
                        </button>
                      </div>
                      <div className="live-assignment-list">
                        <label>
                          <input
                            type="checkbox"
                            checked={catalogDraft.prescription_required}
                            onChange={(e) =>
                              setCatalogDraft({
                                ...catalogDraft,
                                prescription_required: e.target.checked,
                              })
                            }
                          />
                          {t("نیازمند نسخه", "Prescription required")}
                        </label>
                        <label>
                          <input
                            type="checkbox"
                            checked={catalogDraft.expiry_required}
                            onChange={(e) =>
                              setCatalogDraft({
                                ...catalogDraft,
                                expiry_required: e.target.checked,
                              })
                            }
                          />
                          {t("تاریخ انقضا لازم است", "Expiry required")}
                        </label>
                      </div>
                    </form>
                  </Dialog>
                )}

                {productPickerOpen && (
                  <Dialog
                    error={noticeFailed ? notice : undefined}
                    title={t("افزودن محصول", "Add product")}
                    onClose={() => setProductPickerOpen(false)}
                  >
                    {errorBox(products.error, () => void products.refresh())}
                    <div className="live-catalog-filters-bar">
                      <div className="live-search">
                        <Search size={18} />
                        <input
                          id="catalog-search"
                          aria-label={t("جست‌وجو در کاتالوگ", "Search catalog")}
                          placeholder={t(
                            "جست‌وجوی محصول…",
                            "Search product catalog…",
                          )}
                          value={catalogSearch}
                          onChange={(e) => setCatalogSearch(e.target.value)}
                        />
                      </div>
                      <select
                        aria-label={t("دسته‌بندی کاتالوگ", "Catalog category")}
                        value={catalogCategory}
                        onChange={(e) => {
                          setCatalogCategory(e.target.value);
                          setCatalogOffset(0);
                        }}
                      >
                        <option value="">
                          {t("همه دسته‌ها", "All categories")}
                        </option>
                        {Object.entries(categories).map(
                          ([k, [faName, enName]]) => (
                            <option key={k} value={k}>
                              {fa ? faName : enName}
                            </option>
                          ),
                        )}
                      </select>
                    </div>
                    <div className="live-product-picker">
                      {pickerCatalog.map((product) => (
                        <div className="live-product-option" key={product.id}>
                          <div>
                            <strong>{product.name}</strong>
                            <small>
                              {t(
                                ...(categories[product.category] || [
                                  product.category,
                                  product.category,
                                ]),
                              )}
                            </small>
                          </div>
                          <button
                            className={
                              isInterested(product.id)
                                ? "live-secondary"
                                : "live-primary"
                            }
                            disabled={busy || isInterested(product.id)}
                            onClick={() => toggleInterest(product.id)}
                          >
                            {isInterested(product.id) ? (
                              <Check size={16} />
                            ) : (
                              <Plus size={16} />
                            )}
                            {isInterested(product.id)
                              ? t("نشان‌شده", "Bookmarked")
                              : t("افزودن", "Add")}
                          </button>
                          {canAssignSources && (
                            <button
                              className="live-icon live-danger"
                              aria-label={t(
                                `حذف محصول ${product.name}`,
                                `Delete product ${product.name}`,
                              )}
                              onClick={() => setDeleteProductID(product.id)}
                            >
                              <Trash2 size={18} />
                            </button>
                          )}
                        </div>
                      ))}
                      {!pickerCatalog.length && !products.loading && (
                        <p className="live-muted">
                          {t("محصولی پیدا نشد", "No products found")}
                        </p>
                      )}
                      {products.loading && (
                        <p>{t("در حال دریافت…", "Loading…")}</p>
                      )}
                    </div>
                    {(products.value?.meta?.total || 0) > 20 && (
                      <div className="live-pagination">
                        <button
                          disabled={
                            catalogOffset === 0 || products.isRefreshing
                          }
                          onClick={() =>
                            setCatalogOffset((v) => Math.max(0, v - 20))
                          }
                        >
                          {t("قبلی", "Previous")}
                        </button>
                        <span>
                          {number(catalogOffset + 1)}–
                          {number(
                            Math.min(
                              catalogOffset + 20,
                              products.value!.meta!.total,
                            ),
                          )}{" "}
                          / {number(products.value!.meta!.total)}
                        </span>
                        <button
                          disabled={
                            catalogOffset + 20 >= products.value!.meta!.total ||
                            products.isRefreshing
                          }
                          onClick={() => setCatalogOffset((v) => v + 20)}
                        >
                          {t("بعدی", "Next")}
                        </button>
                      </div>
                    )}
                    {canAssignSources && (
                      <button
                        className="live-secondary live-create-product"
                        onClick={() => {
                          setProductPickerOpen(false);
                          setAdminCreateOpen(true);
                        }}
                      >
                        <Plus size={16} />
                        {t("محصول جدید", "New product")}
                      </button>
                    )}
                  </Dialog>
                )}
                {deleteProductID && (
                  <Dialog
                    error={noticeFailed ? notice : undefined}
                    title={t("حذف محصول؟", "Delete product?")}
                    onClose={() => !busy && setDeleteProductID(null)}
                  >
                    <p>
                      {t(
                        "محصول، نشان‌های همهٔ کاربران و آمار مرتبط حذف می‌شوند. پیشنهادها باقی می‌مانند.",
                        "This deletes the product, everyone’s bookmarks and related price statistics. Offers are kept.",
                      )}
                    </p>
                    <div className="live-dialog-actions">
                      <button
                        className="live-secondary"
                        disabled={busy}
                        onClick={() => setDeleteProductID(null)}
                      >
                        {t("انصراف", "Cancel")}
                      </button>
                      <button
                        className="live-primary live-delete-confirm"
                        disabled={busy}
                        onClick={() =>
                          void mutate(
                            async () => {
                              await api.deleteProduct(deleteProductID);
                              setDeleteProductID(null);
                              setCatalogOffset(0);
                            },
                            t("محصول حذف شد.", "Product deleted."),
                          )
                        }
                      >
                        {t("حذف محصول", "Delete product")}
                      </button>
                    </div>
                  </Dialog>
                )}
                <div className="live-catalog-grid">
                  {catalog.map((product) => (
                    <article className="live-catalog-card" key={product.id}>
                      <div className="live-catalog-card-header">
                        <span className="live-offer-icon">
                          <Activity />
                        </span>
                        <div>
                          <h3>{product.name}</h3>
                          <p>
                            {product.brand} · {product.model}
                          </p>
                          <small>
                            {t(
                              ...(categories[product.category] || [
                                product.category,
                                product.category,
                              ]),
                            )}
                          </small>
                          {(product.unit || product.pack_size) && (
                            <small>
                              {" "}
                              ·{" "}
                              {product.pack_size ? `${product.pack_size} ` : ""}
                              {product.unit}
                            </small>
                          )}
                        </div>
                        {isInterested(product.id) ? (
                          (() => {
                            const interest = interestFor(product.id)!;
                            const draft = interestDrafts[product.id];
                            const isDirty =
                              draft &&
                              ((draft.max_price_amount || "") !==
                                (interest.max_price_amount == null
                                  ? ""
                                  : String(interest.max_price_amount)) ||
                                (draft.min_quantity || "") !==
                                  (interest.min_quantity == null
                                    ? ""
                                    : String(interest.min_quantity)) ||
                                (draft.preferred_city || "") !==
                                  (interest.preferred_city || ""));
                            if (interestSaving === product.id) {
                              return (
                                <span className="live-pill is-saving">
                                  {t("در حال ذخیره…", "Saving…")}
                                </span>
                              );
                            }
                            if (isDirty) {
                              return (
                                <span className="live-pill is-dirty">
                                  {t("تغییرات ذخیره‌نشده", "Unsaved changes")}
                                </span>
                              );
                            }
                            return (
                              <span className="live-pill is-saved">
                                <Check
                                  size={13}
                                  style={{
                                    display: "inline",
                                    verticalAlign: "middle",
                                  }}
                                />{" "}
                                {t("فعال", "Active")}
                              </span>
                            );
                          })()
                        ) : (
                          <button
                            data-testid={`interest-toggle-${product.id}`}
                            className="live-primary"
                            disabled={busy}
                            onClick={() => toggleInterest(product.id)}
                          >
                            <Plus size={16} />
                            {t("نشان‌کردن", "Bookmark")}
                          </button>
                        )}
                      </div>
                      {isInterested(product.id) &&
                        (() => {
                          const interest = interestFor(product.id)!;
                          const draft = interestDrafts[product.id] || {
                            max_price_amount:
                              interest.max_price_amount == null
                                ? ""
                                : String(interest.max_price_amount),
                            min_quantity:
                              interest.min_quantity == null
                                ? ""
                                : String(interest.min_quantity),
                            preferred_city: interest.preferred_city || "",
                          };
                          const isDirty =
                            (draft.max_price_amount || "") !==
                              (interest.max_price_amount == null
                                ? ""
                                : String(interest.max_price_amount)) ||
                            (draft.min_quantity || "") !==
                              (interest.min_quantity == null
                                ? ""
                                : String(interest.min_quantity)) ||
                            (draft.preferred_city || "") !==
                              (interest.preferred_city || "");
                          const isSaving = interestSaving === product.id;

                          return (
                            <details className="live-interest-options">
                              <summary>{t("فیلترها", "Filters")}</summary>
                              <div className="live-interest-filters">
                                <div className="live-interest-field">
                                  <label htmlFor={`max-price-${product.id}`}>
                                    {t("سقف قیمت (تومان)", "Max price (Toman)")}
                                  </label>
                                  <input
                                    id={`max-price-${product.id}`}
                                    type="number"
                                    min="0"
                                    aria-label={t(
                                      "سقف قیمت به تومان",
                                      "Max price in Toman",
                                    )}
                                    placeholder={t(
                                      "مثال: ۲۵,۰۰۰",
                                      "e.g. 25,000",
                                    )}
                                    value={draft.max_price_amount}
                                    onChange={(e) =>
                                      setInterestDrafts({
                                        ...interestDrafts,
                                        [product.id]: {
                                          ...draft,
                                          max_price_amount: e.target.value,
                                        },
                                      })
                                    }
                                  />
                                </div>
                                <div className="live-interest-field">
                                  <label htmlFor={`min-qty-${product.id}`}>
                                    {product.unit
                                      ? t(
                                          `حداقل تعداد (${product.unit})`,
                                          `Min quantity (${product.unit})`,
                                        )
                                      : t(
                                          "حداقل تعداد (واحد)",
                                          "Min quantity (units)",
                                        )}
                                  </label>
                                  <input
                                    id={`min-qty-${product.id}`}
                                    type="number"
                                    min="1"
                                    aria-label={
                                      product.unit
                                        ? t(
                                            `حداقل تعداد بر حسب ${product.unit}`,
                                            `Min quantity in ${product.unit}`,
                                          )
                                        : t("حداقل تعداد", "Min quantity")
                                    }
                                    placeholder={t("مثال: ۱۰", "e.g. 10")}
                                    value={draft.min_quantity}
                                    onChange={(e) =>
                                      setInterestDrafts({
                                        ...interestDrafts,
                                        [product.id]: {
                                          ...draft,
                                          min_quantity: e.target.value,
                                        },
                                      })
                                    }
                                  />
                                </div>
                                <div className="live-interest-field">
                                  <label htmlFor={`city-${product.id}`}>
                                    {t("شهر", "Preferred city")}
                                  </label>
                                  <input
                                    id={`city-${product.id}`}
                                    aria-label={t("شهر", "Preferred city")}
                                    placeholder={t(
                                      "مثال: تهران",
                                      "e.g. Tehran",
                                    )}
                                    value={draft.preferred_city}
                                    onChange={(e) =>
                                      setInterestDrafts({
                                        ...interestDrafts,
                                        [product.id]: {
                                          ...draft,
                                          preferred_city: e.target.value,
                                        },
                                      })
                                    }
                                  />
                                </div>
                                <p
                                  className="live-interest-hint"
                                  style={{ gridColumn: "1 / -1" }}
                                >
                                  {t(
                                    "فیلد خالی، محدودیتی ایجاد نمی‌کند.",
                                    "Note: Leaving fields blank accepts any price, quantity, or seller location.",
                                  )}
                                </p>
                                <div className="live-interest-actions">
                                  <button
                                    type="button"
                                    className="live-primary"
                                    disabled={!isDirty || busy || isSaving}
                                    onClick={() =>
                                      saveInterestFilters(product.id)
                                    }
                                  >
                                    <Check size={16} />
                                    {isSaving
                                      ? t("در حال ذخیره…", "Saving…")
                                      : t("ذخیره", "Save filters")}
                                  </button>
                                  <button
                                    type="button"
                                    className="live-secondary live-danger"
                                    disabled={busy || isSaving}
                                    onClick={() => removeInterest(product.id)}
                                  >
                                    <Trash2 size={16} />
                                    {t("حذف نشان", "Remove interest")}
                                  </button>
                                </div>
                              </div>
                            </details>
                          );
                        })()}
                      {canAssignSources && (
                        <button
                          className="live-secondary live-danger live-product-delete"
                          onClick={() => setDeleteProductID(product.id)}
                        >
                          <Trash2 size={16} />
                          {t("حذف محصول", "Delete product")}
                        </button>
                      )}
                    </article>
                  ))}
                </div>
                {!interests.loading &&
                  !interests.error &&
                  !products.error &&
                  !catalog.length &&
                  empty(
                    t("هنوز نشانی ندارید", "No bookmarks yet"),
                    t(
                      "محصولات دلخواهتان را اضافه کنید.",
                      "Add products to follow.",
                    ),
                  )}
              </>
            )}
            {current.tab === "sources" && marketplace && (
              <>
                {canAssignSources &&
                  errorBox(gateway.error, () => void gateway.refresh())}
                {canAssignSources &&
                  gateway.value &&
                  !gateway.value.data.connected && (
                    <div className="live-banner">
                      {t(
                        "اتصال تلگرام برقرار نیست. وضعیت سرویس و ورود حساب تلگرام را روی سرور بررسی کنید.",
                        "Telegram is disconnected. Check the service and account authorization on the server.",
                      )}
                    </div>
                  )}
                {canAssignSources && (
                  <form
                    className="live-source-form live-panel"
                    onSubmit={(e) => {
                      e.preventDefault();
                      void mutate(
                        async () => {
                          const result = await api.resolve(address.trim());
                          setResolution(result.data);
                        },
                        t("مشخصات منبع دریافت شد.", "Source details received."),
                      );
                    }}
                  >
                    <label htmlFor="source-address">
                      {t("پیوند یا نام کاربری", "Telegram link or username")}
                    </label>
                    <div className="live-input-action">
                      <input
                        id="source-address"
                        required
                        dir="ltr"
                        placeholder="https://t.me/your_channel"
                        value={address}
                        onChange={(e) => {
                          setAddress(e.target.value);
                          setResolution(null);
                        }}
                      />
                      <button
                        className="live-primary"
                        type="submit"
                        disabled={busy || !gateway.value?.data.connected}
                      >
                        <Search size={18} />
                        {t("بررسی", "Resolve source")}
                      </button>
                    </div>
                    {resolution && (
                      <div className="live-resolution">
                        <strong>{resolution.title}</strong>
                        <span>
                          {sourceTypes[resolution.detected_type]?.[
                            fa ? 0 : 1
                          ] || resolution.detected_type}{" "}
                          ·{" "}
                          {accessTypes[resolution.access_type]?.[fa ? 0 : 1] ||
                            resolution.access_type}
                        </span>
                        <p>
                          {resolution.account_has_access &&
                          resolution.can_ingest
                            ? t(
                                "حساب متصل به پیام‌های این منبع دسترسی دارد.",
                                "The connected account can read this source.",
                              )
                            : t(
                                "حساب متصل به این منبع دسترسی ندارد.",
                                "The connected account cannot read this source.",
                              )}
                        </p>
                        <button
                          className="live-primary"
                          type="button"
                          disabled={
                            busy ||
                            !resolution.can_ingest ||
                            !resolution.account_has_access
                          }
                          onClick={() =>
                            void mutate(
                              async () => {
                                await api.addSource(address.trim());
                                setResolution(null);
                                setAddress("");
                              },
                              t(
                                "منبع اضافه شد. همگام‌سازی آغاز می‌شود.",
                                "Source saved. Synchronization will begin.",
                              ),
                            )
                          }
                        >
                          <Plus size={18} />
                          {t("افزودن منبع", "Add source")}
                        </button>
                      </div>
                    )}
                  </form>
                )}
                {errorBox(sources.error, () => void sources.refresh())}
                <div className="live-source-list">
                  {(sources.value?.data || []).map((source) => (
                    <article className="live-source-card" key={source.id}>
                      <span className="live-source-icon">
                        <Radio />
                      </span>
                      <div className="live-source-content">
                        <h3>{source.title}</h3>
                        <p dir="ltr">
                          {source.username
                            ? `@${source.username}`
                            : source.telegram_peer_id}
                        </p>
                        <div className="live-tags">
                          {source.ingestion_status === "active" ? (
                            <span className="live-source-health-tag health-active">
                              ● {t("فعال", "Active monitoring")}
                            </span>
                          ) : (
                            <span className="live-source-health-tag health-paused">
                              ⏸ {t("متوقف‌شده", "Paused")}
                            </span>
                          )}
                          <span>
                            {sourceTypes[source.source_type]?.[fa ? 0 : 1] ||
                              source.source_type}
                          </span>
                          {canAssignSources &&
                            assignmentData[source.id] &&
                            assignmentData[source.id].buyer_ids.length ===
                              0 && (
                              <span className="live-source-health-tag health-unassigned">
                                ⚠️{" "}
                                {t("بدون دسترسی خریدار", "No buyers assigned")}
                              </span>
                            )}
                          {source.capabilities?.has_discussion && (
                            <span>
                              {t("گروه گفت‌وگوی متصل", "Linked discussion")}
                            </span>
                          )}
                        </div>
                        <small>
                          {t("آخرین دریافت", "Last synchronized")}:{" "}
                          {date(source.last_synced_at)}
                        </small>
                        {canAssignSources && (
                          <SourceCrawlPanel
                            api={api}
                            source={source}
                            fa={fa}
                            numberFormat={session.value?.data.user?.preferences.number_format}
                          />
                        )}
                      </div>
                      {canAssignSources && (
                        <div className="live-source-assignment">
                          <button
                            className="live-secondary"
                            type="button"
                            disabled={assignmentLoading === source.id}
                            onClick={() => void toggleAssignments(source.id)}
                          >
                            {assignmentLoading === source.id ? (
                              <LoaderCircle className="live-spin" size={16} />
                            ) : (
                              <ShieldCheck size={16} />
                            )}
                            {t("مدیریت دسترسی", "Assign buyers")}
                          </button>
                          {assignmentSource === source.id &&
                            assignmentData[source.id] && (
                              <div className="live-assignment-panel">
                                <small>
                                  {t(
                                    "دسترسی این منبع را برای خریداران فعال انتخاب کنید.",
                                    "Choose active buyers who can access this source.",
                                  )}
                                </small>
                                <div className="live-assignment-list">
                                  {(accounts.value?.data || [])
                                    .filter(
                                      (account) => account.role === "buyer",
                                    )
                                    .map((account) => (
                                      <label key={account.id}>
                                        <input
                                          type="checkbox"
                                          checked={(
                                            assignmentDrafts[source.id] || []
                                          ).includes(account.id)}
                                          onChange={() =>
                                            toggleBuyerAssignment(
                                              source.id,
                                              account.id,
                                            )
                                          }
                                        />
                                        <span>
                                          {account.full_name ||
                                            account.username}
                                        </span>
                                      </label>
                                    ))}
                                </div>
                                <button
                                  className="live-primary"
                                  type="button"
                                  disabled={busy}
                                  onClick={() => saveAssignments(source.id)}
                                >
                                  <Check size={16} />
                                  {t("ذخیره دسترسی", "Save access")}
                                </button>
                              </div>
                            )}
                        </div>
                      )}
                      {canAssignSources && (
                        <div className="live-source-actions">
                          <button
                            disabled={busy}
                            className="live-secondary"
                            onClick={() =>
                              void mutate(
                                () =>
                                  api.sourceStatus(
                                    source.id,
                                    source.ingestion_status !== "active",
                                  ),
                                t(
                                  "وضعیت منبع ذخیره شد.",
                                  "Source status saved.",
                                ),
                              )
                            }
                          >
                            {source.ingestion_status === "active" ? (
                              <Pause size={17} />
                            ) : (
                              <RefreshCw size={17} />
                            )}{" "}
                            {source.ingestion_status === "active"
                              ? t("توقف", "Pause")
                              : t("فعال‌سازی", "Resume")}
                          </button>
                          <button
                            className="live-icon live-danger"
                            aria-label={t("حذف منبع", "Delete source")}
                            onClick={() => setConfirmDelete(source)}
                          >
                            <Trash2 size={18} />
                          </button>
                        </div>
                      )}
                    </article>
                  ))}
                </div>
                {!sources.loading &&
                  !sources.error &&
                  sources.value?.data.length === 0 &&
                  empty(
                    canAssignSources
                      ? t("اولین منبع را اضافه کنید", "Add your first source")
                      : t(
                          "هنوز منبعی به حساب شما اختصاص داده نشده است",
                          "No sources assigned yet",
                        ),
                    canAssignSources
                      ? t(
                          "گروه یا کانالی را ثبت کنید که حساب تلگرام متصل به پیام‌های آن دسترسی دارد.",
                          "Add a group or channel the connected Telegram account can read.",
                        )
                      : t(
                          "برای دسترسی به آگهی‌ها، از مدیر سامانه بخواهید منبعی به حساب شما اختصاص دهد.",
                          "Ask an administrator to assign a source so you can access its offers.",
                        ),
                  )}
              </>
            )}
            {current.tab === "conversations" && marketplace && (
              <>
                {session.value?.data.outreach_enabled && (
                  <p className="live-page-hint">
                    {t(
                      "ارسال پیام با تأیید شماست.",
                      "Messages require your approval.",
                    )}
                  </p>
                )}
                {!session.value?.data.outreach_enabled && (
                  <div className="live-banner">
                    {t("ارسال پیام غیرفعال است.", "Messaging is disabled.")}
                  </div>
                )}
                {errorBox(
                  conversations.error,
                  () => void conversations.refresh(),
                )}
                {current.conversation ? (
                  <section className="live-panel live-thread">
                    <button
                      className="live-secondary"
                      onClick={() => navigate("conversations")}
                    >
                      <ArrowLeft size={17} />
                      {t("همه گفت‌وگوها", "All conversations")}
                    </button>
                    {errorBox(details.error, () => void details.refresh())}
                    {details.value && (
                      <>
                        <h2>
                          {productName(
                            details.value.data.conversation.product_id,
                          )}
                        </h2>
                        <span className="live-pill">
                          {conversationStates[
                            details.value.data.conversation.state
                          ]?.[fa ? 0 : 1] ||
                            details.value.data.conversation.state}
                        </span>
                        {(() => {
                          const failed = (
                            details.value.data.messages || []
                          ).find((m) => m.last_error);
                          if (!failed) return null;
                          return (
                            <div className="live-delivery-failure-alert">
                              <div>
                                <strong>
                                  {t(
                                    "خطا در ارسال پیام به تلگرام",
                                    "Telegram delivery failure",
                                  )}
                                </strong>
                                <p style={{ margin: "4px 0 0" }}>
                                  {translateError(failed.last_error, fa)}
                                </p>
                              </div>
                              <div
                                style={{
                                  display: "flex",
                                  gap: "8px",
                                  flexShrink: 0,
                                }}
                              >
                                <button
                                  type="button"
                                  onClick={() => void details.refresh()}
                                >
                                  <RefreshCw
                                    size={13}
                                    style={{
                                      verticalAlign: "middle",
                                      marginInlineEnd: 4,
                                    }}
                                  />
                                  {t("بررسی مجدد", "Recheck")}
                                </button>
                                {canAssignSources &&
                                  details.value.data.conversation.state ===
                                    "PAUSED" && (
                                    <button
                                      type="button"
                                      onClick={() =>
                                        void mutate(
                                          () =>
                                            api.action(
                                              current.conversation,
                                              "resume",
                                            ),
                                          t(
                                            "گفت‌وگو از سر گرفته شد.",
                                            "Conversation resumed.",
                                          ),
                                        )
                                      }
                                    >
                                      <Play
                                        size={13}
                                        style={{
                                          verticalAlign: "middle",
                                          marginInlineEnd: 4,
                                        }}
                                      />
                                      {t("ادامه", "Resume")}
                                    </button>
                                  )}
                              </div>
                            </div>
                          );
                        })()}
                        <div className="live-messages">
                          {(details.value.data.messages || []).map(
                            (message) => (
                              <div
                                className={`live-message ${message.sender === "seller" ? "seller" : ""}`}
                                key={message.id}
                              >
                                <p>{message.text}</p>
                                <small>
                                  {date(message.sent_at)} ·{" "}
                                  {message.status
                                    ? messageStatuses[message.status]?.[
                                        fa ? 0 : 1
                                      ] || message.status
                                    : message.sender === "seller"
                                      ? t("فروشنده", "Seller")
                                      : t("خریدار", "Buyer")}
                                </small>
                                {message.last_error && (
                                  <p className="live-error-text">
                                    {translateError(message.last_error, fa)}
                                  </p>
                                )}
                              </div>
                            ),
                          )}
                        </div>
                        <div className="live-thread-actions">
                          {canAssignSources &&
                            details.value.data.conversation.state ===
                              "AWAITING_APPROVAL" && (
                              <button
                                className="live-primary"
                                disabled={
                                  busy || !session.value?.data.outreach_enabled
                                }
                                onClick={() =>
                                  void mutate(
                                    () =>
                                      api.action(
                                        current.conversation,
                                        "approve",
                                      ),
                                    t(
                                      "درخواست ارسال در صف قرار گرفت.",
                                      "Outreach queued.",
                                    ),
                                  )
                                }
                              >
                                <Check size={18} />
                                {t(
                                  "ارسال درخواست رضایت",
                                  "Approve consent request",
                                )}
                              </button>
                            )}
                          {canAssignSources &&
                            details.value.data.conversation.state ===
                              "PAUSED" && (
                              <button
                                className="live-primary"
                                disabled={busy}
                                onClick={() =>
                                  void mutate(
                                    () =>
                                      api.action(
                                        current.conversation,
                                        "resume",
                                      ),
                                    t(
                                      "گفت‌وگو از سر گرفته شد.",
                                      "Conversation resumed.",
                                    ),
                                  )
                                }
                              >
                                <Play size={17} />
                                {t("ادامه", "Resume conversation")}
                              </button>
                            )}
                          {canAssignSources &&
                            ![
                              "COMPLETED",
                              "DECLINED",
                              "OPTED_OUT",
                              "PAUSED",
                            ].includes(
                              details.value.data.conversation.state,
                            ) && (
                              <button
                                className="live-secondary"
                                disabled={busy}
                                onClick={() =>
                                  void mutate(
                                    () =>
                                      api.action(current.conversation, "pause"),
                                    t(
                                      "گفت‌وگو متوقف شد.",
                                      "Conversation paused.",
                                    ),
                                  )
                                }
                              >
                                <Pause size={17} />
                                {t("توقف", "Pause")}
                              </button>
                            )}
                          {canAssignSources &&
                            !["COMPLETED", "DECLINED", "OPTED_OUT"].includes(
                              details.value.data.conversation.state,
                            ) &&
                            details.value.data.conversation.state !==
                              "AWAITING_APPROVAL" && (
                              <button
                                className="live-secondary"
                                disabled={busy}
                                onClick={() =>
                                  void mutate(
                                    () =>
                                      api.action(current.conversation, "close"),
                                    t(
                                      "گفت‌وگو بسته شد.",
                                      "Conversation closed.",
                                    ),
                                  )
                                }
                              >
                                {t("بستن گفت‌وگو", "Close conversation")}
                              </button>
                            )}
                        </div>
                        <p className="live-muted">
                          {t("اطلاعات تکمیل‌نشده", "Unresolved fields")}:{" "}
                          {(
                            details.value.data.conversation.missing_fields || []
                          )
                            .map((f) => missingFields[f]?.[fa ? 0 : 1] || f)
                            .join("، ") || t("ندارد", "None")}
                        </p>
                      </>
                    )}
                  </section>
                ) : (
                  <>
                    {(() => {
                      const allConvs = conversations.value?.data || [];
                      const inboxCounts: Record<InboxSection, number> = {
                        all: allConvs.length,
                        needs_approval: allConvs.filter(
                          (c) => c.state === "AWAITING_APPROVAL",
                        ).length,
                        waiting: allConvs.filter((c) =>
                          [
                            "WAITING_FOR_REPLY",
                            "AWAITING_CONSENT",
                            "CONSENT_REQUESTED",
                            "QUESTION_DELIVERED",
                            "QUESTIONS_PENDING",
                          ].includes(c.state),
                        ).length,
                        attention: allConvs.filter((c) => c.state === "PAUSED")
                          .length,
                        completed: allConvs.filter((c) =>
                          [
                            "COMPLETED",
                            "DECLINED",
                            "OPTED_OUT",
                            "CLOSED",
                          ].includes(c.state),
                        ).length,
                      };

                      const visibleConversations = allConvs.filter((c) => {
                        if (inboxTab === "needs_approval")
                          return c.state === "AWAITING_APPROVAL";
                        if (inboxTab === "waiting")
                          return [
                            "WAITING_FOR_REPLY",
                            "AWAITING_CONSENT",
                            "CONSENT_REQUESTED",
                            "QUESTION_DELIVERED",
                            "QUESTIONS_PENDING",
                          ].includes(c.state);
                        if (inboxTab === "attention")
                          return c.state === "PAUSED";
                        if (inboxTab === "completed")
                          return [
                            "COMPLETED",
                            "DECLINED",
                            "OPTED_OUT",
                            "CLOSED",
                          ].includes(c.state);
                        return true;
                      });

                      return (
                        <>
                          <div className="live-inbox-tabs">
                            {(
                              [
                                "all",
                                "needs_approval",
                                "waiting",
                                "attention",
                                "completed",
                              ] as InboxSection[]
                            ).map((tabKey) => (
                              <button
                                key={tabKey}
                                type="button"
                                className={`live-inbox-tab ${inboxTab === tabKey ? "is-active" : ""}`}
                                onClick={() => setInboxTab(tabKey)}
                              >
                                <span>
                                  {fa
                                    ? inboxSections[tabKey][0]
                                    : inboxSections[tabKey][1]}
                                </span>
                                <span className="live-inbox-badge">
                                  {number(inboxCounts[tabKey])}
                                </span>
                              </button>
                            ))}
                          </div>
                          <div className="live-conversation-list">
                            {visibleConversations.map((conversation) => (
                              <button
                                className="live-conversation-row"
                                key={conversation.id}
                                onClick={() =>
                                  navigate("conversations", {
                                    conversation: conversation.id,
                                  })
                                }
                              >
                                <span className="live-offer-icon">
                                  <MessageCircle />
                                </span>
                                <div>
                                  <strong>
                                    {productName(conversation.product_id)}
                                  </strong>
                                  <small>{date(conversation.updated_at)}</small>
                                </div>
                                <span className="live-pill">
                                  {conversationStates[conversation.state]?.[
                                    fa ? 0 : 1
                                  ] || conversation.state}
                                </span>
                                <ChevronLeft size={18} />
                              </button>
                            ))}
                          </div>
                          {!conversations.loading &&
                            !conversations.error &&
                            visibleConversations.length === 0 &&
                            empty(
                              inboxTab === "needs_approval"
                                ? t(
                                    "درخواستی برای تأیید نیست",
                                    "No conversations need approval",
                                  )
                                : inboxTab === "waiting"
                                  ? t(
                                      "پیامی در انتظار پاسخ نیست",
                                      "No messages waiting for response",
                                    )
                                  : inboxTab === "attention"
                                    ? t(
                                        "موردی برای بررسی نیست",
                                        "No conversations needing attention",
                                      )
                                    : inboxTab === "completed"
                                      ? t(
                                          "گفت‌وگوی پایان‌یافته‌ای نیست",
                                          "No completed conversations yet",
                                        )
                                      : t(
                                          "هنوز گفت‌وگویی نیست",
                                          "No conversations yet",
                                        ),
                              inboxTab === "needs_approval"
                                ? t(
                                    "پیش‌نویسی در انتظار تأیید نیست.",
                                    "All outreach drafts have been reviewed.",
                                  )
                                : inboxTab === "waiting"
                                  ? t(
                                      "درخواست‌های منتظر پاسخ اینجا نمایش داده می‌شوند.",
                                      "No messages are currently waiting for seller response.",
                                    )
                                  : inboxTab === "attention"
                                    ? t(
                                        "گفت‌وگوی متوقف‌شده‌ای در این صفحه نیست.",
                                        "No paused conversations or delivery errors found.",
                                      )
                                    : inboxTab === "completed"
                                      ? t(
                                          "گفت‌وگوهای پایان‌یافته اینجا نمایش داده می‌شوند.",
                                          "Finished conversations are recorded here.",
                                        )
                                      : t(
                                          "درخواست تکمیل اطلاعات آگهی‌ها اینجا نمایش داده می‌شود.",
                                          "Drafts appear when matching listings need more information.",
                                        ),
                            )}
                        </>
                      );
                    })()}
                  </>
                )}
                {(conversations.value?.meta?.total || 0) > 20 &&
                  !current.conversation && (
                    <div className="live-pagination">
                      <button
                        disabled={convOffset === 0 || conversations.loading}
                        onClick={() =>
                          setConvOffset((v) => Math.max(0, v - 20))
                        }
                      >
                        <ChevronRight />
                        {t("قبلی", "Previous")}
                      </button>
                      <span>
                        {number(convOffset + 1)}–
                        {number(
                          Math.min(
                            convOffset + 20,
                            conversations.value!.meta!.total,
                          ),
                        )}{" "}
                        / {number(conversations.value!.meta!.total)}
                      </span>
                      <button
                        disabled={
                          convOffset + 20 >= conversations.value!.meta!.total ||
                          conversations.loading
                        }
                        onClick={() => setConvOffset((v) => v + 20)}
                      >
                        {t("بعدی", "Next")}
                        <ChevronLeft />
                      </button>
                    </div>
                  )}
              </>
            )}
            {!marketplace &&
              ["offers", "sources", "conversations"].includes(current.tab) && (
                <div className="live-panel">
                  <h2>{t("فضای خریدار", "Buyer workspace")}</h2>
                  <p>
                    {t(
                      "حساب و نشان‌های شما در دسترس است. برای بررسی دسترسی به منابع و پیشنهادها با مدیر سامانه هماهنگ کنید.",
                      "Your account, preferences and interests are available. Offers and conversations follow your administrator-managed source assignments.",
                    )}
                  </p>
                  <button
                    className="live-primary"
                    onClick={() => navigate("interests")}
                  >
                    {t("نشان‌ها", "My interests")}
                  </button>
                </div>
              )}
            {current.tab === "settings" && session.value?.data.user && (
              <AccountPanel
                key={session.value.data.user.id}
                api={api}
                user={session.value.data.user}
                fa={fa}
                saved={(preferences) => {
                  if (preferences) {
                    setLang(preferences.language);
                    setSort(preferences.default_sort);
                  }
                  void session.refresh();
                }}
                signedOut={signedOut}
              />
            )}
          </>
        )}
      </main>
      <nav
        className="live-bottom-nav"
        aria-label={t("ناوبری اصلی", "Main navigation")}
      >
        {tabs.map((tab) => (
          <button
            aria-current={current.tab === tab.id ? "page" : undefined}
            className={current.tab === tab.id ? "active" : ""}
            key={tab.id}
            onClick={() => navigate(tab.id)}
          >
            <tab.icon size={21} />
            <span>{fa ? tab.fa : tab.en}</span>
          </button>
        ))}
      </nav>
      {confirmDelete && (
        <div className="live-modal-backdrop">
          <section
            className="live-modal"
            role="dialog"
            aria-modal="true"
            aria-labelledby="delete-title"
          >
            <h2 id="delete-title">
              {t("این منبع حذف شود؟", "Remove this source?")}
            </h2>
            <p>{confirmDelete.title}</p>
            <p>
              {t(
                "پایش این منبع متوقف می‌شود. پیام‌های ذخیره‌شده طبق سیاست نگهداری باقی می‌مانند.",
                "Monitoring stops. Previously stored messages follow the retention policy.",
              )}
            </p>
            <div>
              <button
                autoFocus
                className="live-secondary"
                onClick={() => setConfirmDelete(null)}
              >
                {t("انصراف", "Cancel")}
              </button>
              <button
                className="live-primary"
                disabled={busy}
                onClick={() =>
                  void mutate(
                    async () => {
                      await api.removeSource(confirmDelete.id);
                      setConfirmDelete(null);
                    },
                    t("منبع حذف شد.", "Source removed."),
                  )
                }
              >
                {t("حذف منبع", "Remove source")}
              </button>
            </div>
          </section>
        </div>
      )}
      {comparingOffers && (
        <ComparisonModal
          offers={comparingOffers}
          fa={fa}
          numberFormat={session.value?.data.user?.preferences.number_format}
          onClose={() => setComparingOffers(null)}
        />
      )}
    </div>
  );
}
