import { OfferDetails } from "./OfferDetails";
import { Dialog } from "./Dialog";
import { SourceCrawlPanel } from "./SourceCrawlPanel";
import React, { useEffect, useMemo, useRef, useState } from "react";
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
  StaleIdentityError,
  type Offer,
  type ScoredOffer,
  type Source,
  type SourceAssignments,
  type OwnerRequirement,
  type OwnerRequirementVersion,
  type OwnerInboxItem,
  type RequirementShortlist,
  type ActionApproval,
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
  approvalStatuses,
  quoteStatuses,
  outcomeLabels,
  deliveryReasons,
  missingFields,
  priceBases,
  conditions,
  translateError,
  stopBoundaryCopy,
  stopBoundarySuffix,
  inboxSections,
  type InboxSection,
} from "./translations";

type Tab = "offers" | "interests" | "buying" | "sources" | "conversations" | "settings";
const tabs: { id: Tab; fa: string; en: string; icon: typeof Activity }[] = [
  { id: "offers", fa: "پیشنهادها", en: "Offers", icon: Activity },
  { id: "interests", fa: "نشان‌ها", en: "Bookmarks", icon: Bookmark },
  { id: "buying", fa: "درخواست خرید", en: "Buying", icon: Layers },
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

function defaultContactGreeting(purpose?: string) {
  if (purpose === "price_clarification") {
    return "سلام! برای بررسی قیمت این آگهی اجازه می‌دهید یک سؤال کوتاه درباره قیمت نهایی بپرسم؟";
  }
  if (purpose === "availability_check") {
    return "سلام! برای بررسی موجود بودن این کالا اجازه می‌دهید یک سؤال کوتاه درباره موجودی و مقدار فعلی بپرسم؟";
  }
  return "سلام! من دستیار خودکار پرسو هستم. برای تکمیل مشخصات آگهی شما مایل هستید چند سؤال کوتاه بپرسم؟";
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
  const [requirementText, setRequirementText] = useState("");
  const [requirementPreview, setRequirementPreview] = useState<{ requirement: OwnerRequirement; preview: OwnerRequirementVersion } | null>(null);
  const [shortlist, setShortlist] = useState<RequirementShortlist | null>(null);
  const [editingRequirementID, setEditingRequirementID] = useState("");
  const [inboxLoadingID, setInboxLoadingID] = useState("");
  const [inboxReadingID, setInboxReadingID] = useState("");
  const [inboxFeedback, setInboxFeedback] = useState<{
    id: string;
    status: "unavailable" | "error";
    error?: Error;
  } | null>(null);
  const focusRequirementPreview = useRef(false);
  const inboxOpenGuard = useRef("");
  const inboxReadGuard = useRef("");
  const confirmDeleteOpener = useRef<HTMLElement | null>(null);
  const [counterAmount, setCounterAmount] = useState("");
  const [counterCurrency, setCounterCurrency] = useState("IRR_TOMAN");
  const [counterBasis, setCounterBasis] = useState("unit");
  const [counterPackSize, setCounterPackSize] = useState("");
  const [counterApproval, setCounterApproval] = useState<ActionApproval | null>(null);
  const [counterNotice, setCounterNotice] = useState("");
  const [outcomeNotes, setOutcomeNotes] = useState("");
  const [approvalMessage, setApprovalMessage] = useState("");
  const [deliveryEvidence, setDeliveryEvidence] = useState<Record<string, string>>({});
  useEffect(() => {
    if (!confirmDelete) return;
    const previous = confirmDeleteOpener.current;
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
      confirmDeleteOpener.current = null;
      previous?.focus();
    };
  }, [confirmDelete]);
  const api = useMemo(() => new ApiClient(), []);
  const session = useResource(() => api.session(), [api, authVersion]);
  const ready = !!session.value && !session.error;
  const marketplace = ready && !!session.value?.data.marketplace_access;
  const isBuyer = ready && session.value?.data.user?.role === "buyer";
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
  const identityKey = session.value?.data.user?.id ?? "";
  const identityRef = useRef("");
  identityRef.current = identityKey;
  // Buyer-local drafts and reviewed terms belong to one authenticated identity.
  // Logging out or switching accounts must never leave them on screen or reuse
  // them as the next owner's confirmation input.
  useEffect(() => {
    setRequirementText("");
    setRequirementPreview(null);
    setShortlist(null);
    setEditingRequirementID("");
    setCounterAmount("");
    setCounterCurrency("IRR_TOMAN");
    setCounterBasis("unit");
    setCounterPackSize("");
    setCounterApproval(null);
    setCounterNotice("");
    setOutcomeNotes("");
    setApprovalMessage("");
    setDeliveryEvidence({});
    setBusy(false);
    setConfirmDelete(null);
    setResolution(null);
    setAssignmentSource(null);
    setAssignmentData({});
    setAssignmentDrafts({});
    setAssignmentLoading(null);
    setInterestDrafts({});
    setCatalogDraft({
      name: "",
      category: "",
      unit: "",
      pack_size: "",
      prescription_required: false,
      expiry_required: false,
    });
    setAddress("");
    setPassword("");
    setAuthError("");
    setNotice("");
    setNoticeFailed(false);
  }, [identityKey]);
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
    [api, version, catalogOffset, debouncedCatalogSearch, catalogCategory, authVersion],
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
  const interests = useResource(() => api.interests(), [api, version, authVersion], ready);
  const sources = useResource(() => api.sources(), [api, version, authVersion], marketplace);
  const gateway = useResource(
    () => api.gateway(),
    [api, version, authVersion],
    marketplace && canAssignSources,
  );
  const accounts = useResource(
    () => api.users(),
    [api, version, authVersion],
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
    [api, version, convOffset, authVersion],
    marketplace && current.tab === "conversations",
  );
  const requirements = useResource(() => api.requirements(), [api, version, authVersion], ready && current.tab === "buying");
  const ownerInbox = useResource(() => api.ownerInbox(), [api, version, authVersion], ready && current.tab === "buying");
  useEffect(() => {
    if (!focusRequirementPreview.current || !requirementPreview) return;
    focusRequirementPreview.current = false;
    requestAnimationFrame(() => {
      const card = document.querySelector<HTMLElement>('[data-testid="requirement-preview-card"]');
      card?.scrollIntoView({ block: "center" });
      card?.focus();
    });
  }, [requirementPreview]);
  const haltStatus = useResource(() => api.haltStatus(), [api, version, authVersion], ready);
  const approvals = useResource(
    () => api.approvals(),
    [api, version, authVersion],
    ready && ["conversations", "buying"].includes(current.tab),
  );
  const offers = useResource(
    () => {
      const q = debouncedSearch.trim();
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
      authVersion,
    ],
    marketplace && current.tab === "offers",
  );
  const details = useResource(
    () => api.conversation(current.conversation),
    [api, current.conversation, version, authVersion],
    marketplace && !!current.conversation,
  );
  const conversationClaims = useResource(() => api.claims(current.conversation), [api, current.conversation, version, authVersion], marketplace && !!current.conversation);
  const conversationQuotes = useResource(() => api.quotes(current.conversation), [api, current.conversation, version, authVersion], marketplace && !!current.conversation);
  const conversationOutcome = useResource(() => api.outcome(current.conversation), [api, current.conversation, version, authVersion], marketplace && !!current.conversation);
  const stats = useResource(
    () => api.statistics(current.product),
    [api, current.product, version, authVersion],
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
    api.resetIdentity();
    try {
      await api.login(username.trim(), password);
      setPassword("");
      setAuthVersion((v) => v + 1);
    } catch (e) {
      if (!(e instanceof StaleIdentityError)) setAuthError(translateError(e, fa));
    } finally {
      setConnecting(false);
    }
  }
  async function mutate(
    action: () => Promise<unknown>,
    success: string | (() => string),
  ) {
    const startIdentity = identityRef.current;
    setBusy(true);
    setNotice("");
    setNoticeFailed(false);
    try {
      await action();
      if (identityRef.current !== startIdentity) return;
      setNotice(typeof success === "function" ? success() : success);
      setVersion((v) => v + 1);
    } catch (e) {
      if (e instanceof StaleIdentityError || identityRef.current !== startIdentity) return;
      setNoticeFailed(true);
      setNotice(translateError(e, fa));
    } finally {
      if (identityRef.current === startIdentity) setBusy(false);
    }
  }
  async function openInboxItem(item: OwnerInboxItem) {
    if (busy || inboxLoadingID || inboxOpenGuard.current) return;
    inboxOpenGuard.current = item.id;
    const startIdentity = identityRef.current;
    setInboxLoadingID(item.id);
    setInboxFeedback(null);
    if (!item.requirement_id) {
      setInboxFeedback({ id: item.id, status: "unavailable" });
      setInboxLoadingID("");
      inboxOpenGuard.current = "";
      return;
    }
    try {
      const result = await api.requirement(item.requirement_id);
      if (identityRef.current !== startIdentity) return;
      if (!result.data.current) {
        setInboxFeedback({ id: item.id, status: "unavailable" });
        return;
      }
      focusRequirementPreview.current = true;
      setEditingRequirementID("");
      setShortlist(null);
      setRequirementPreview({ requirement: result.data, preview: result.data.current });
      navigate("buying");
    } catch (e) {
      if (e instanceof StaleIdentityError || identityRef.current !== startIdentity) return;
      if (e instanceof ApiError && [403, 404].includes(e.status)) {
        setInboxFeedback({ id: item.id, status: "unavailable" });
      } else {
        setInboxFeedback({
          id: item.id,
          status: "error",
          error: e instanceof Error ? e : new Error(String(e)),
        });
      }
    } finally {
      inboxOpenGuard.current = "";
      if (identityRef.current === startIdentity) setInboxLoadingID("");
    }
  }
  async function markInboxRead(item: OwnerInboxItem) {
    if (busy || inboxReadingID || inboxReadGuard.current) return;
    inboxReadGuard.current = item.id;
    setInboxReadingID(item.id);
    try {
      await mutate(
        () => api.markInboxRead(item.id),
        t("اعلان خوانده شد.", "Notification marked read."),
      );
    } finally {
      inboxReadGuard.current = "";
      setInboxReadingID("");
    }
  }
  function signedOut() {
    api.resetIdentity();
    setPassword("");
    setNotice("");
    setNoticeFailed(false);
    setBusy(false);
    setAuthVersion((v) => v + 1);
    navigate("settings");
  }
  async function logout() {
    try {
      await api.logout();
      signedOut();
    } catch (e) {
      if (e instanceof StaleIdentityError) return;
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
  const haltEnabled = !!haltStatus.value?.data?.enabled;
  const haltReason = haltStatus.value?.data?.reason || "";
  const detailConversation = details.value?.data.conversation;
  const conversationInvalidated = !!detailConversation?.invalidated_at;
  const conversationTerminal = !!detailConversation && ["COMPLETED", "DECLINED", "OPTED_OUT", "CLOSED", "CANCELLED"].includes(detailConversation.state);
  const detailMessages = details.value?.data.messages || [];
  const currentUserID = session.value?.data.user?.id || "";
  const canApproveConversation =
    !!detailConversation &&
    (detailConversation.owner_id === currentUserID || canAssignSources);
  const hasUncertainDelivery = detailMessages.some(
    (message) => message.status === "uncertain",
  );
  const relatedApprovals = (approvals.value?.data || []).filter(
    (approval) => approval.conversation_id === current.conversation,
  );
  useEffect(() => {
    if (!detailConversation?.id) return;
    setApprovalMessage(defaultContactGreeting(detailConversation.purpose));
    setDeliveryEvidence({});
  }, [detailConversation?.id, detailConversation?.purpose, identityKey]);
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
            className={tab.id === current.tab ? "active" : ""}
            onClick={() => navigate(tab.id)}
          >
            <tab.icon size={20} />
            <span>{fa ? tab.fa : tab.en}</span>
            {tab.id === "interests" && (
              <small aria-hidden="true">{number(interestList.length)}</small>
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
            {haltEnabled && (
              <div
                className="live-banner live-halt-banner"
                role="status"
                data-testid="outreach-halt-banner"
              >
                <strong>
                  {t(
                    "توقف فوری ارسال فعال است",
                    "Emergency outreach halt is active",
                  )}
                </strong>
                <span>
                  {haltReason ? ` · ${haltReason}` : ""}{" "}
                  {canAssignSources
                    ? t(
                        "هیچ پیام جدیدی ارسال نمی‌شود. توقف را از بخش درخواست خرید مدیریت کنید.",
                        "No new messages can be dispatched. Manage the halt from Buying.",
                      )
                    : t(
                        "ارسال پیام تا رفع توقف توسط مدیر ممکن نیست.",
                        "Messaging stays blocked until an administrator lifts the halt.",
                      )}{" "}
                  <span data-testid="outreach-halt-boundary">
                    {t(stopBoundarySuffix[0], stopBoundarySuffix[1])}
                  </span>
                </span>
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
                                      (account) =>
                                        account.role === "buyer" &&
                                        account.active,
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
                            onClick={() => {
                              const nextActive =
                                source.ingestion_status !== "active";
                              return void mutate(
                                () => api.sourceStatus(source.id, nextActive),
                                nextActive
                                  ? t(
                                      "منبع فعال شد. ارسال‌های جدید از این منبع دوباره مجازند؛ تحویل‌های نامعین قبلی به‌صورت خودکار دوباره ارسال نمی‌شوند.",
                                      "Source resumed. New sends from this source are allowed again; earlier uncertain deliveries are not resent automatically.",
                                    )
                                  : t(
                                      "منبع متوقف شد. ارسال‌های جدید از این منبع متوقف شدند. " +
                                        stopBoundarySuffix[0],
                                      "Source paused. New sends from this source are stopped. " +
                                        stopBoundarySuffix[1],
                                    ),
                              );
                            }}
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
                            onClick={(event) => {
                              confirmDeleteOpener.current = event.currentTarget;
                              setConfirmDelete(source);
                            }}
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
            {current.tab === "buying" && marketplace && (
              <section className="live-panel">
                {isBuyer ? (
                  <>
                <p className="live-page-hint">{t("درخواست فقط پس از تأیید نسخهٔ مشخص‌شده فعال می‌شود. خرید و تعهد مالی از این صفحه انجام نمی‌شود.", "A request activates only after you confirm its exact version. This page does not place orders or make financial commitments.")}</p>
                <h2>{t("درخواست خرید", "Purchase request")}</h2>
                <div className="live-field">
                  <label htmlFor="requirement-text">{t("نیاز خود را به فارسی بنویسید", "Describe what you need")}</label>
                  <textarea id="requirement-text" value={requirementText} rows={3} onChange={(e) => setRequirementText(e.target.value)} placeholder={t("مثلاً ۲۰ بسته دستکش سایز متوسط تا هفتهٔ آینده در تهران", "For example: 20 packs of medium gloves in Tehran by next week")} />
                </div>
                <div className="live-thread-actions">
                  <button className="live-primary" disabled={busy || !requirementText.trim()} onClick={() => void mutate(async () => {
                    const result = await api.previewRequirement(requirementText.trim(), editingRequirementID || undefined);
                    setRequirementPreview(result.data);
                    setShortlist(null);
                  }, t("پیش‌نویس نسخهٔ جدید آماده شد.", "A new request version is ready to review."))}>{t("پیش‌نمایش درخواست", "Preview request")}</button>
                  {editingRequirementID && <button className="live-secondary" onClick={() => { setEditingRequirementID(""); setRequirementPreview(null); setRequirementText(""); }}>{t("درخواست تازه", "New request")}</button>}
                </div>
                {requirementPreview && <article className="live-card" aria-live="polite" tabIndex={-1} data-testid="requirement-preview-card">
                  <h3>{t("پیش‌نمایش نسخه", "Version preview")} {requirementPreview.preview.version}</h3>
                  <p>{requirementPreview.preview.raw_text}</p>
                  {(() => {
                    const preview = requirementPreview.preview;
                    const matched = preview.product_candidates?.find((candidate) => candidate.product_id === preview.product_id)?.name || (preview.product_id ? productName(preview.product_id) : "—");
                    const attributes = preview.required_attributes && Object.keys(preview.required_attributes).length ? Object.entries(preview.required_attributes).map(([key, value]) => `${key}: ${String(value)}`).join("، ") : "—";
                    const basis = preview.price_basis ? priceBases[preview.price_basis]?.[fa ? 0 : 1] || preview.price_basis : t("نامشخص", "Unknown");
                    return <dl className="live-structured-preview" data-testid="requirement-structured">
                      <div><dt>{t("کالا", "Product")}</dt><dd data-testid="parsed-product">{matched}</dd></div>
                      <div><dt>{t("مقدار", "Quantity")}</dt><dd data-testid="parsed-quantity">{preview.quantity != null ? `${number(preview.quantity)} ${preview.unit || ""}`.trim() : t("نامشخص", "Unknown")}</dd></div>
                      <div><dt>{t("حداکثر قیمت", "Maximum price")}</dt><dd data-testid="parsed-price">{preview.max_price_amount != null ? `${number(preview.max_price_amount)} ${preview.max_price_currency === "IRR_RIAL" ? t("ریال", "rial") : t("تومان", "toman")}` : t("نامشخص", "Unknown")}</dd></div>
                      <div><dt>{t("مبنای قیمت", "Price basis")}</dt><dd data-testid="parsed-basis">{basis}</dd></div>
                      <div><dt>{t("شهر", "City")}</dt><dd data-testid="parsed-location">{preview.location || t("نامشخص", "Unknown")}</dd></div>
                      <div><dt>{t("مهلت", "Deadline")}</dt><dd data-testid="parsed-deadline">{preview.deadline || t("نامشخص", "Unknown")}</dd></div>
                      <div><dt>{t("ویژگی‌ها", "Attributes")}</dt><dd data-testid="parsed-attributes">{attributes}</dd></div>
                    </dl>;
                  })()}
                  {requirementPreview.preview.product_candidates?.length > 0 && <div><strong>{t("گزینه‌های کاتالوگ", "Catalog candidates")}</strong>{requirementPreview.preview.product_candidates.map((candidate) => <p key={candidate.product_id}>{candidate.name} · {Math.round(candidate.confidence * 100)}% · {candidate.reason}</p>)}</div>}
                  {requirementPreview.preview.product_id && <button className="live-secondary" onClick={() => navigate("offers", { product: requirementPreview.preview.product_id! })}>{t("دیدن پیشنهادهای همین کالا", "View offers for this catalog item")}</button>}
                  {!!requirementPreview.preview.clarifications?.length && <div className="live-alert" data-testid="requirement-clarifications"><strong>{t("نیاز به روشن‌سازی", "Clarification needed")}</strong>{requirementPreview.preview.clarifications.filter((item) => item.blocking !== false).map((item) => <p key={item.field} data-testid={`blocking-clarification-${item.field}`}>{item.message}</p>)}{requirementPreview.preview.clarifications.filter((item) => item.blocking === false).map((item) => <p key={item.field} data-testid={`optional-clarification-${item.field}`} className="live-muted">{t("اختیاری", "Optional")}: {item.message}</p>)}</div>}
                  <p className="live-muted">{t("تأیید نسخهٔ قدیمی پس از ویرایش پذیرفته نمی‌شود.", "A confirmation for an older version will be rejected after an edit.")}</p>
                  <div className="live-thread-actions">
                    <button className="live-primary" data-testid="confirm-requirement" disabled={busy || !!requirementPreview.preview.clarifications?.some((item) => item.blocking !== false) || !requirementPreview.preview.product_id || !requirementPreview.preview.quantity || requirementPreview.requirement.confirmed_version === requirementPreview.preview.version} onClick={() => void mutate(async () => {
                      const result = await api.confirmRequirement(requirementPreview.requirement.id, requirementPreview.preview.version, requirementPreview.preview.digest);
                      setRequirementPreview({ requirement: result.data, preview: result.data.current || requirementPreview.preview });
                      setEditingRequirementID("");
                    }, t("نسخهٔ درخواست تأیید شد.", "Request version confirmed."))}>{requirementPreview.requirement.confirmed_version === requirementPreview.preview.version ? t("این نسخه تأیید شده است", "This version is confirmed") : t("تأیید همین نسخه", "Confirm this version")}</button>
                    <button className="live-secondary" data-testid="build-shortlist" disabled={busy || !requirementPreview.requirement.confirmed_version} onClick={() => void mutate(async () => { const result = await api.shortlistRequirement(requirementPreview.requirement.id); setShortlist(result.data); }, t("فهرست مقایسه آماده شد.", "Comparison shortlist is ready."))}>{t("مقایسهٔ پیشنهادها", "Build shortlist")}</button>
                  </div>
                </article>}
                {shortlist && <article className="live-card" data-testid="shortlist-result">
                  <h3>{t("نتیجهٔ مقایسه", "Shortlist")}</h3>
                  {shortlist.abstained && <div className="live-alert" data-testid="shortlist-abstention"><strong>{t("پیشنهادی برای رتبه‌بندی تأیید نشد", "No offer was ranked")}</strong><p>{shortlist.reason}</p><p>{shortlist.uncertainty}</p></div>}
                  {shortlist.items?.map((item) => <div className="live-list-row" key={item.offer_id} data-testid={`shortlist-item-${item.offer_id}`}><div><strong>{t("فروشنده", "Seller")} {item.seller_id}{item.rank ? ` · #${item.rank}` : ""}{item.tied ? ` · ${t("هم‌رتبه", "tied")}` : ""}</strong>{item.price_amount != null && <p data-testid="shortlist-price">{number(item.price_amount)} {item.currency === "IRR_RIAL" ? t("ریال", "rial") : t("تومان", "toman")} · {item.price_basis || t("مبنای نامشخص", "unknown basis")}{item.unit_price_toman != null ? ` · ${number(item.unit_price_toman)} ${t("تومان هر واحد", "toman/unit")}` : ""}</p>}<p data-testid="shortlist-rationale">{item.rationale}</p>{item.clarification_required && <p className="live-warning-text" data-testid="shortlist-clarification">{t("برای مقایسه نیاز به روشن‌سازی دارد.", "Requires clarification before comparison.")}</p>}<small data-testid="shortlist-evidence">{t("منبع", "Source")}: {item.evidence.source_message_id} · {date(item.evidence.revision_at)} · {item.evidence.seller_city || t("شهر نامشخص", "City unknown")}</small><span data-testid="shortlist-unknowns">{item.unknowns?.map((unknown) => <small key={unknown}>{t("نامشخص", "Unknown")}: {unknown}</small>)}</span></div>{!item.clarification_required && <button className="live-secondary" data-testid={`request-availability-${item.offer_id}`} disabled={busy || haltEnabled} onClick={() => void mutate(async () => { const result = await api.requestAvailability(shortlist.requirement_id, item.offer_id); navigate("conversations", { conversation: result.data.conversation.id }); }, t("درخواست بررسی موجودی آماده شد.", "Availability request draft created."))}>{t("بررسی موجودی", "Check availability")}</button>}</div>)}
                  <div data-testid="shortlist-alternatives">{shortlist.alternatives?.map((cohort) => <p className="live-muted" key={cohort.key}>{cohort.key}: {cohort.sample_size} {t("نمونه", "samples")} · {cohort.reason}{cohort.median_toman ? ` · ${number(cohort.median_toman)} ${t("تومان میانه", "median toman")}` : ""}</p>)}</div>
                </article>}
                <h2>{t("درخواست‌های من", "My requests")}</h2>
                {errorBox(requirements.error, () => void requirements.refresh())}
                {(requirements.value?.data || []).map((item) => <div className="live-list-row" key={item.id} data-testid={`requirement-row-${item.id}`}><div><strong>{item.current?.raw_text || t("درخواست", "Request")} · v{item.current_version}</strong><small>{item.status}{item.confirmed_version ? ` · ${t("نسخهٔ تأییدشده", "confirmed version")} ${item.confirmed_version}` : ""}</small></div><div className="live-thread-actions"><button className="live-secondary" disabled={busy || !item.confirmed_version || item.status === "abandoned"} onClick={() => void mutate(async () => { const result = await api.shortlistRequirement(item.id); setShortlist(result.data); }, t("فهرست مقایسه آماده شد.", "Comparison shortlist is ready."))}>{t("مقایسه", "Compare")}</button><button className="live-secondary" disabled={busy || item.status === "abandoned"} onClick={() => { setEditingRequirementID(item.id); setRequirementText(item.current?.raw_text || ""); setRequirementPreview(null); setShortlist(null); }}>{t("ویرایش نسخه", "Edit version")}</button><button className="live-secondary" data-testid={`abandon-requirement-${item.id}`} disabled={busy || item.status === "abandoned"} onClick={() => void mutate(() => api.abandonRequirement(item.id), t("درخواست رها شد.", "Request abandoned."))}>{t("رها کردن", "Abandon")}</button></div></div>)}
                <h2>{t("صندوق پیگیری", "Owner inbox")}</h2>
                {errorBox(ownerInbox.error, () => void ownerInbox.refresh())}
                {(ownerInbox.value?.data || []).map((item) => {
                  const feedback = inboxFeedback?.id === item.id ? inboxFeedback : null;
                  const opening = inboxLoadingID === item.id;
                  const marking = inboxReadingID === item.id;
                  return <div className="live-list-row" key={item.id} data-testid={`inbox-item-${item.id}`} data-inbox-kind={item.kind}>
                    <div>
                      <strong>{item.subject || item.kind}</strong>
                      <small data-testid="inbox-body">{item.body}</small>
                      <small data-testid="inbox-state">{item.kind} · {date(item.created_at)}{item.read_at ? ` · ${t("خوانده‌شده", "Read")}` : ` · ${t("خوانده‌نشده", "Unread")}`}</small>
                      {feedback?.status === "unavailable" && <small role="status" className="live-reason" data-testid={`inbox-context-unavailable-${item.id}`}>{t("درخواست مرتبط در دسترس نیست یا دیگر مجاز نیست. فقط جزئیات همین اعلان نمایش داده می‌شود.", "The linked request is missing or no longer accessible. Only this notification's safe details are shown.")}</small>}
                      {feedback?.status === "error" && <div className="live-alert" role="alert" data-testid={`inbox-context-error-${item.id}`}><span>{translateError(feedback.error, fa)}</span><button type="button" onClick={() => void openInboxItem(item)}>{t("تلاش مجدد", "Retry")}</button></div>}
                    </div>
                    <div className="live-thread-actions">
                      <button type="button" className="live-secondary" data-testid={`open-inbox-${item.id}`} disabled={busy || !!inboxLoadingID} onClick={() => void openInboxItem(item)}>{opening ? t("در حال باز کردن…", "Opening…") : t("باز کردن", "Open")}</button>
                      <button type="button" className="live-secondary" data-testid={`mark-inbox-read-${item.id}`} disabled={busy || !!inboxReadingID || !!item.read_at} onClick={() => void markInboxRead(item)}>{marking ? t("در حال ثبت…", "Saving…") : item.read_at ? t("خوانده‌شده", "Read") : t("علامت‌گذاری به‌عنوان خوانده‌شده", "Mark as read")}</button>
                    </div>
                  </div>;
                })}
                  </>
                ) : (
                  <p className="live-page-hint">
                    {t("درخواست خرید فقط برای حساب خریدار فعال است.", "Purchase requests are available only to active buyer accounts.")}
                  </p>
                )}
                {canAssignSources && (
                  <div className="live-card" data-testid="halt-control">
                    <h3>{t("کنترل توقف سراسری", "Central outreach halt")}</h3>
                    {errorBox(haltStatus.error, () => void haltStatus.refresh())}
                    <p data-testid="halt-status">
                      {haltStatus.value?.data.enabled
                        ? t("ارسال متوقف است", "Outreach is halted")
                        : t("ارسال متوقف نیست", "Outreach is not halted")}
                      {haltStatus.value?.data.reason
                        ? ` · ${haltStatus.value.data.reason}`
                        : ""}
                    </p>
                    <p className="live-muted" data-testid="halt-boundary-note">
                      {t(stopBoundaryCopy[0], stopBoundaryCopy[1])}
                    </p>
                    <button
                      data-testid="halt-toggle"
                      className={
                        haltStatus.value?.data.enabled
                          ? "live-secondary"
                          : "live-primary"
                      }
                      disabled={busy || !haltStatus.value}
                      onClick={() => {
                        const nextHalted = !haltStatus.value!.data.enabled;
                        return void mutate(
                          async () => {
                            await api.setHalt(
                              nextHalted,
                              nextHalted ? "operator halt from buying workspace" : "",
                            );
                          },
                          nextHalted
                            ? t(
                                "توقف سراسری فعال شد. ارسال‌های جدید مسدود شدند؛ پیامی که ارسال آن آغاز شده ممکن است همچنان به فروشنده برسد و تحویل نامعین برای بررسی علامت‌گذاری می‌شود و هرگز به‌صورت خودکار دوباره ارسال نمی‌شود.",
                                "Outreach halted. New sends are blocked; a message already being sent may still reach the seller, and uncertain delivery is flagged for review and never resent automatically.",
                              )
                            : t(
                                "توقف سراسری برداشته شد. ارسال‌های جدید دوباره مجازند؛ تحویل‌های نامعین قبلی به‌صورت خودکار دوباره ارسال نمی‌شوند.",
                                "Outreach resumed. New sends are allowed again; earlier uncertain deliveries are not resent automatically.",
                              ),
                        );
                      }}
                    >
                      {haltStatus.value?.data.enabled
                        ? t("ازسرگیری کنترل‌شده", "Resume outreach")
                        : t("توقف فوری ارسال", "Halt outreach")}
                    </button>
                  </div>
                )}
              </section>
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
                        <span className="live-pill" data-testid="conversation-state">
                          {details.value.data.conversation.state === "CANCELLED" &&
                          conversationOutcome.value?.data?.outcome === "abandoned"
                            ? outcomeLabels.abandoned?.[fa ? 0 : 1] ||
                              "Owner reported abandoned"
                            : conversationStates[
                                details.value.data.conversation.state
                              ]?.[fa ? 0 : 1] ||
                              details.value.data.conversation.state}
                        </span>
                        {detailConversation.invalidated_at && (
                          <div className="live-alert" data-testid="conversation-invalidated" role="alert">
                            <strong>{t("این گفت‌وگو غیرفعال شده و فقط برای سابقه نمایش داده می‌شود.", "This conversation is invalidated and shown for history only.")}</strong>
                            <p>{deliveryReasons[detailConversation.invalidated_reason]?.[fa ? 0 : 1] || detailConversation.invalidated_reason || t("شرایط آگهی یا مجوز تغییر کرده است.", "Listing terms or authorization changed.")}</p>
                            <p>{t("هیچ اقدام جدیدی از این صفحه مجاز نیست.", "No new action is permitted from this page.")}</p>
                          </div>
                        )}
                        {(() => {
                          const failed = (
                            details.value.data.messages || []
                          ).find(
                            (m) =>
                              m.last_error &&
                              !["cancelled", "sent"].includes(m.status || ""),
                          );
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
                                  !haltEnabled &&
                                  !hasUncertainDelivery &&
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
                        <section className="live-card" aria-label={t("شواهد فروشنده", "Seller evidence")}>
                          <h3>{t("شواهد همین گفت‌وگو", "Evidence for this conversation")}</h3>
                          {errorBox(conversationClaims.error, () => void conversationClaims.refresh())}
                          {(conversationClaims.value?.data || []).map((claim) => {
                            const expired = claim.expired || !!claim.expires_at && Date.parse(claim.expires_at) <= Date.now();
                            const stale = claim.stale || false;
                            const currentEvidence = claim.status === "approved" && !claim.conflict && !stale && !expired;
                            const stateLabel = currentEvidence ? t("بازبینی‌شده و جاری (نه تأیید مستقل)", "Reviewed and current (not independent verification)") : claim.status === "superseded" ? t("جایگزین‌شده", "Superseded") : claim.status === "rejected" ? t("ردشده", "Rejected") : claim.conflict ? t("تعارض", "Conflicting") : stale ? t("کهنه", "Stale") : expired ? t("منقضی", "Expired") : claim.value_text === "unavailable" ? t("ناموجود", "Unavailable") : claim.status;
                            return <div className="live-list-row" key={claim.id} data-testid={`claim-row-${claim.id}`}><div><strong>{claim.field}: {claim.value_text || claim.value_amount || "—"} · {stateLabel} · v{claim.version}</strong><small>{t("منبع", "Source")}: {claim.source_message_id} · {claim.provenance}{claim.listing_revision ? ` · ${t("نسخهٔ آگهی", "listing revision")} ${date(claim.listing_revision)}` : ""}{claim.expires_at ? ` · ${t("اعتبار تا", "Fresh until")} ${date(claim.expires_at)}` : ` · ${t("بدون تاریخ انقضا", "No expiry supplied")}`}</small>{claim.conflict && !["superseded", "rejected"].includes(claim.status) && <small className="live-error-text">{t("با ادعای دیگری تعارض دارد؛ تأییدشده محسوب نمی‌شود.", "Conflicts with another claim and is not treated as verified.")}</small>}{stale && <small className="live-error-text">{t("آگهی تغییر کرده و این شاهد برای تصمیم جاری کهنه است.", "The listing changed; this evidence is stale for the current decision.")}</small>}{expired && <small className="live-error-text">{t("اعتبار این شاهد پایان یافته است.", "This evidence has expired.")}</small>}{claim.review_note && <small>{t("یادداشت بازبینی", "Review note")}: {claim.review_note}</small>}</div>{claim.status === "pending" && !stale && !expired && !conversationInvalidated && <div className="live-thread-actions"><button className="live-primary" disabled={busy} onClick={() => void mutate(() => api.reviewClaim(claim.id, true, "owner reviewed conversation evidence", claim.version), t("شاهد تأیید شد.", "Evidence accepted."))}>{t("تأیید شاهد", "Accept evidence")}</button><button className="live-secondary" disabled={busy} onClick={() => void mutate(() => api.reviewClaim(claim.id, false, "owner rejected conversation evidence", claim.version), t("شاهد رد شد.", "Evidence rejected."))}>{t("رد", "Reject")}</button></div>}</div>;
                          })}
                          {!conversationClaims.loading && !conversationClaims.error && !(conversationClaims.value?.data.length) && <p className="live-muted">{t("هنوز شاهد فروشنده‌ای برای این گفت‌وگو ثبت نشده است.", "No seller evidence is recorded for this conversation yet.")}</p>}
                          <p className="live-muted">{t("اطلاعات خصوصی فقط در همین گفت‌وگوی مجاز نمایش داده می‌شود.", "Private evidence is shown only within this authorized conversation.")}</p>
                        </section>
                        <section className="live-card" data-testid="quote-versions">
                          <h3>{t("پیش‌نویس‌های قیمت", "Quote versions")}</h3>
                          {errorBox(conversationQuotes.error, () => void conversationQuotes.refresh())}
                          {(conversationQuotes.value?.data || []).map((quote) => {
                            const statusLabel = quoteStatuses[quote.status]?.[fa ? 0 : 1] || quote.status;
                            const exhausted = quote.exhausted || quote.round >= quote.max_rounds;
                            const expired = !!quote.expires_at && Date.parse(quote.expires_at) <= Date.now();
                            return <div className="live-list-row" key={quote.id} data-testid={`quote-row-${quote.id}`} data-quote-status={quote.status} data-quote-direction={quote.direction}><div><strong>v{quote.version} · {quote.direction === "seller" ? t("قیمت فروشنده", "Seller quote") : t("پیش‌نویس خریدار", "Buyer draft")} · {number(quote.price_amount)} {quote.price_currency === "IRR_RIAL" ? t("ریال", "rial") : t("تومان", "toman")} · {statusLabel}</strong><small>{t("دور", "Round")} {quote.round}/{quote.max_rounds} · {priceBases[quote.price_basis]?.[fa ? 0 : 1] || quote.price_basis}{quote.pack_size ? ` · ${quote.pack_size} ${t("عدد در بسته", "per pack")}` : ""} · {t("غیرالزام‌آور", "Nonbinding")}{quote.expires_at ? ` · ${t("اعتبار تا", "Expires")} ${date(quote.expires_at)}` : ""}{quote.listing_revision ? ` · ${t("نسخهٔ آگهی", "Listing revision")} ${date(quote.listing_revision)}` : ""}</small>{exhausted && <small className="live-warning-text" data-testid={`quote-exhausted-${quote.id}`}>{t("سقف دورهای مذاکره تمام شد؛ پیشنهاد متقابل جدید مجاز نیست.", "Negotiation round limit reached; no further counter is allowed.")}</small>}{expired && <small className="live-error-text" data-testid={`quote-expired-${quote.id}`}>{t("این قیمت منقضی شده و مبنای اقدام جدید نیست.", "This quote is expired and cannot ground a new action.")}</small>}</div></div>;
                          })}
                          {(() => {
                            const allQuotes = [...(conversationQuotes.value?.data || [])].sort((a, b) => b.version - a.version);
                            const latestQuote = allQuotes[0];
                            const latestSellerQuote = latestQuote && latestQuote.direction === "seller" && ["pending", "countered"].includes(latestQuote.status) ? latestQuote : undefined;
                            if (!latestSellerQuote) return null;
                            const quoteExhausted = latestSellerQuote.exhausted || latestSellerQuote.round >= latestSellerQuote.max_rounds;
                            const quoteExpired = !!latestSellerQuote.expires_at && Date.parse(latestSellerQuote.expires_at) <= Date.now();
                            if (conversationInvalidated) return <p className="live-muted" data-testid="counter-unavailable-invalidated">{t("پس از غیرفعال‌شدن گفت‌وگو پیشنهاد متقابل مجاز نیست.", "A counter is not permitted after the conversation is invalidated.")}</p>;
                            if (conversationTerminal || conversationOutcome.value?.data) return null;
                            if (quoteExhausted) return <div className="live-alert" data-testid="negotiation-exhausted"><strong>{t("مذاکره به سقف دورها رسید", "Negotiation round limit reached")}</strong><p>{t("پیشنهاد متقابل جدید مجاز نیست؛ می‌توانید نتیجه را ثبت کنید.", "No further counter is allowed; you can record the outcome.")}</p></div>;
                            if (quoteExpired) return <div className="live-alert" data-testid="quote-expired"><strong>{t("مهلت این قیمت تمام شده است", "This quote has expired")}</strong><p>{t("فروشنده باید قیمت تازه‌ای بفرستد؛ اقدام روی نسخهٔ منقضی مجاز نیست.", "The seller must send a fresh quote; acting on the expired version is not permitted.")}</p></div>;
                            const currentCounterApproval = counterApproval
                              ? (approvals.value?.data || []).find((approval) => approval.id === counterApproval.id) || counterApproval
                              : null;
                            return <div className="live-card" data-testid="counter-approval"><h4>{t("پیشنهاد متقابل غیرالزام‌آور", "Nonbinding counteroffer")}</h4><p className="live-muted" data-testid="counter-binding-note">{t("پس از تأیید دقیق، پیشنهاد غیرالزام‌آور ثبت و پیام متناظر برای همین نسخهٔ قیمت در صف فروشنده قرار می‌گیرد. این اقدام خریدی انجام نمی‌دهد. اگر قیمت فروشنده تغییر کند، تأیید باطل می‌شود و بررسی تازه لازم است.", "After exact approval, the nonbinding counter is recorded and its exact message for this quote version is queued to the seller. This does not place an order. If the seller changes the quote, the approval is revoked and a fresh review is required.")}</p><label className="live-field"><span>{t("مبلغ", "Amount")}</span><input inputMode="numeric" value={counterAmount} onChange={(e) => setCounterAmount(e.target.value)} /></label><label className="live-field"><span>{t("واحد پول", "Currency")}</span><select value={counterCurrency} onChange={(e) => setCounterCurrency(e.target.value)}><option value="IRR_TOMAN">{t("تومان", "Toman")}</option><option value="IRR_RIAL">{t("ریال", "Rial")}</option></select></label><label className="live-field"><span>{t("مبنای قیمت", "Price basis")}</span><select value={counterBasis} onChange={(e) => setCounterBasis(e.target.value)}><option value="unit">{t("هر واحد", "Per unit")}</option><option value="pack">{t("هر بسته", "Per pack")}</option></select></label>{counterBasis === "pack" && <label className="live-field"><span>{t("تعداد در بسته", "Units per pack")}</span><input inputMode="numeric" value={counterPackSize} onChange={(e) => setCounterPackSize(e.target.value)} /></label>}<div className="live-thread-actions">{!currentCounterApproval && <button className="live-secondary" data-testid="review-counter" disabled={busy || haltEnabled || !Number(counterAmount) || (counterBasis === "pack" && !Number(counterPackSize))} onClick={() => void mutate(async () => {
                              const amount = Number(counterAmount);
                              const packSize = counterBasis === "pack" ? Number(counterPackSize) : undefined;
                              const created = await api.createActionApproval({ action_type: "counter", conversation_id: current.conversation, quote_id: latestSellerQuote.id, price_amount: amount, price_currency: counterCurrency, price_basis: counterBasis, pack_size: packSize, quantity: latestSellerQuote.quantity, expires_at: new Date(Date.now() + 15 * 60_000).toISOString() });
                              setCounterApproval(created.data);
                              const approved = await api.approveAction(created.data.id, created.data.action_digest);
                              setCounterApproval(approved.data);
                            }, t("تأیید دقیق اقدام آماده شد.", "Exact action approval is ready."))}>{t("بازبینی و تأیید پیشنهاد متقابل", "Review and approve counteroffer")}</button>}{currentCounterApproval?.status === "approved" && <button className="live-primary" data-testid="save-counter-draft" disabled={busy || haltEnabled || !Number(counterAmount)} onClick={() => void mutate(async () => {
                              const saved = await api.proposeCounter(current.conversation, { approval_id: currentCounterApproval.id, quote_id: latestSellerQuote.id, price_amount: Number(counterAmount), price_currency: counterCurrency, price_basis: counterBasis, pack_size: counterBasis === "pack" ? Number(counterPackSize) : undefined, quantity: latestSellerQuote.quantity });
                              setCounterNotice(`${t("پیشنهاد متقابل ثبت شد", "Counter recorded")} · v${saved.data.version} · ${t("پیام دقیق در صف تأییدشده قرار گرفت", "exact approved message queued")}`);
                              setCounterApproval(null);
                            }, t("پیش‌نویس غیرالزام‌آور ثبت شد.", "Nonbinding counter draft recorded."))}>{t("ثبت پیشنهاد متقابل", "Send approved counteroffer")}</button>}{currentCounterApproval && ["pending", "approved"].includes(currentCounterApproval.status) && <button className="live-secondary" data-testid="decline-counter-approval" disabled={busy} onClick={() => void mutate(async () => { await api.revokeAction(currentCounterApproval.id); setCounterApproval(null); }, t("تأیید اقدام باطل شد. " + stopBoundarySuffix[0], "Action approval revoked. " + stopBoundarySuffix[1]))}>{t("رد / لغو تأیید", "Decline / revoke approval")}</button>}</div>{currentCounterApproval && <small data-testid="counter-approval-status">{t("وضعیت تأیید", "Approval status")}: {approvalStatuses[currentCounterApproval.status]?.[fa ? 0 : 1] || currentCounterApproval.status} · {t("انقضا", "expires")} {date(currentCounterApproval.expires_at)}{currentCounterApproval.revoked_at ? ` · ${t("ابطال", "revoked")} ${date(currentCounterApproval.revoked_at)}` : ""}</small>}{haltEnabled && <p className="live-muted" role="status">{t("توقف فوری فعال است؛ اقدام‌های تأیید و پیش‌نویس مسدودند.", "Emergency halt is active; approval and draft actions are blocked.")}</p>}{counterNotice && <p role="status" data-testid="counter-notice">{counterNotice}</p>}</div>;
                          })()}
                        </section>
                        <section className="live-card" data-testid="conversation-approvals">
                          <h3>{t("تاریخچهٔ تأییدها", "Approval history")}</h3>
                          {errorBox(approvals.error, () => void approvals.refresh())}
                          {relatedApprovals.map((approval) => {
                            const statusLabel = approvalStatuses[approval.status]?.[fa ? 0 : 1] || approval.status;
                            return <div className="live-list-row" key={approval.id} data-testid={`approval-row-${approval.id}`}><div><strong>{approval.action_type} · {statusLabel}</strong><small>{t("انقضا", "Expires")}: {date(approval.expires_at)}{approval.revoked_at ? ` · ${t("ابطال", "Revoked")}: ${date(approval.revoked_at)}` : ""}{approval.used_at ? ` · ${t("مصرف", "Consumed")}: ${date(approval.used_at)}` : ""}</small>{approval.status === "expired" && <small className="live-reason">{t("این تأیید منقضی است و مجاز نیست.", "This approval is expired and cannot authorize an action.")}</small>}{approval.status === "revoked" && <small className="live-reason">{t("این تأیید باطل شده است.", "This approval has been revoked.")}</small>}</div>{["pending", "approved"].includes(approval.status) && !conversationInvalidated && <button className="live-secondary" disabled={busy} onClick={() => void mutate(async () => { await api.revokeAction(approval.id); if (counterApproval?.id === approval.id) setCounterApproval(null); }, t("تأیید باطل شد. " + stopBoundarySuffix[0], "Approval revoked. " + stopBoundarySuffix[1]))}>{t("لغو تأیید", "Revoke approval")}</button>}</div>;
                          })}
                          {!approvals.loading && !approvals.error && relatedApprovals.length === 0 && <p className="live-muted">{t("تأییدی برای این گفت‌وگو ثبت نشده است.", "No approval records for this conversation yet.")}</p>}
                        </section>
                        <section className="live-card" data-testid="conversation-outcome">
                          <h3>{t("نتیجهٔ گزارش‌شده توسط خریدار", "Owner-reported outcome")}</h3>
                          <p className="live-muted">{t("این نتیجه فقط گزارش مالک است؛ پرسو خرید یا پرداختی انجام نمی‌دهد.", "This outcome is owner-reported only; Persop does not execute a purchase or payment.")}</p>
                          {errorBox(conversationOutcome.error, () => void conversationOutcome.refresh())}
                          {conversationOutcome.value?.data ? <p data-testid="recorded-outcome">{outcomeLabels[conversationOutcome.value.data.outcome]?.[fa ? 0 : 1] || conversationOutcome.value.data.outcome}{conversationOutcome.value.data.notes ? ` · ${conversationOutcome.value.data.notes}` : ""}</p> : <><div className="live-field"><label htmlFor="outcome-note">{t("یادداشت اختیاری", "Optional note")}</label><textarea id="outcome-note" value={outcomeNotes} rows={2} onChange={(e) => setOutcomeNotes(e.target.value)} /></div><div className="live-thread-actions">{([["bought", "ثبت خرید", "Report bought"], ["declined", "صرف‌نظر شد", "Declined"], ["abandoned", "رها شد", "Abandoned"]] as const).map(([outcome, faLabel, enLabel]) => <button className="live-secondary" key={outcome} data-testid={`report-outcome-${outcome}`} disabled={busy || haltEnabled || conversationInvalidated} onClick={() => void mutate(async () => { const created = await api.createActionApproval({ action_type: "outcome", conversation_id: current.conversation, outcome, notes: outcomeNotes, expires_at: new Date(Date.now() + 15 * 60_000).toISOString() }); await api.approveAction(created.data.id, created.data.action_digest); await api.reportOutcome(current.conversation, outcome, outcomeNotes, created.data.id); }, t("نتیجه ثبت شد.", "Outcome recorded."))}>{t(faLabel, enLabel)}</button>)}</div></>}
                        </section>
                        <div className="live-messages">
                          {detailMessages.map((message) => {
                            const statusLabel = message.status
                              ? messageStatuses[message.status]?.[fa ? 0 : 1] || message.status
                              : message.sender === "seller"
                                ? t("فروشنده", "Seller")
                                : t("خریدار", "Buyer");
                            const approvalLabel = message.approval_status
                              ? approvalStatuses[message.approval_status]?.[fa ? 0 : 1] || message.approval_status
                              : "";
                            const reasonKey =
                              message.status === "uncertain"
                                ? message.uncertain_reason
                                : message.cancel_reason;
                            const reasonLabel = reasonKey
                              ? deliveryReasons[reasonKey]?.[fa ? 0 : 1] || reasonKey
                              : "";
                            const uncertain = message.status === "uncertain";
                            return (
                              <div
                                className={`live-message ${message.sender === "seller" ? "seller" : ""} ${uncertain ? "uncertain" : ""}`}
                                key={message.id}
                                data-delivery-status={message.status || ""}
                                data-message-id={message.id}
                              >
                                <p>{message.text}</p>
                                <div className="live-message-state">
                                  <span className="live-delivery-state">
                                    {statusLabel}
                                  </span>
                                  {message.delivered === true && message.status === "sent" && (
                                    <span className="live-delivery-confirmed">
                                      {t("تحویل قطعی", "Confirmed sent")}
                                    </span>
                                  )}
                                  {uncertain && (
                                    <span className="live-delivery-uncertain">
                                      {t("ارسال‌شده نشان داده نمی‌شود", "Not shown as sent")}
                                    </span>
                                  )}
                                  {approvalLabel && (
                                    <span
                                      className={`live-approval-state ${message.approval_status === "expired" ? "is-expired" : ""} ${message.approval_status === "revoked" ? "is-revoked" : ""}`}
                                    >
                                      {t("تأیید", "Approval")}: {approvalLabel}
                                    </span>
                                  )}
                                </div>
                                <small>{date(message.sent_at)}</small>
                                {approvalLabel && (message.approval_expires_at || message.approval_revoked_at) && (
                                  <small className="live-approval-meta">
                                    {message.approval_expires_at
                                      ? `${t("انقضای تأیید", "Approval expiry")}: ${date(message.approval_expires_at)}`
                                      : ""}
                                    {message.approval_revoked_at
                                      ? ` · ${t("ابطال تأیید", "Approval revoked")}: ${date(message.approval_revoked_at)}`
                                      : ""}
                                  </small>
                                )}
                                {reasonLabel && (
                                  <small className="live-reason">
                                    {uncertain
                                      ? t("دلیل نامشخص بودن", "Uncertainty reason")
                                      : t("دلیل لغو", "Cancel reason")}
                                    : {reasonLabel}
                                  </small>
                                )}
                                {message.status === "exhausted" && (
                                  <small className="live-reason">
                                    {t(
                                      "تلاش‌ها تمام شده است؛ ارسال مجدد خودکار انجام نمی‌شود.",
                                      "Retries are exhausted; no automatic resend will occur.",
                                    )}
                                  </small>
                                )}
                                {message.last_error &&
                                  (message.status === "cancelled" ? (
                                    <small className="live-reason">
                                      {translateError(message.last_error, fa)}
                                    </small>
                                  ) : (
                                    <p className="live-error-text">
                                      {translateError(message.last_error, fa)}
                                    </p>
                                  ))}
                                {message.approval_status === "expired" && (
                                  <small className="live-reason">
                                    {t(
                                      "این تأیید منقضی شده و دیگر مجاز نیست؛ برای ادامه تأیید تازه لازم است.",
                                      "This approval expired and is no longer valid; a fresh approval is required.",
                                    )}
                                  </small>
                                )}
                                {message.approval_status === "revoked" && (
                                  <small className="live-reason">
                                    {t(
                                      "این تأیید باطل شده و دیگر مجاز نیست.",
                                      "This approval was revoked and can no longer authorize a send.",
                                    )}
                                  </small>
                                )}
                                {uncertain && !canAssignSources && (
                                  <small>
                                    {t(
                                      "وضعیت نامشخص است؛ بازبینی اپراتور لازم است.",
                                      "Delivery is uncertain and requires operator review.",
                                    )}
                                  </small>
                                )}
                                {uncertain && canAssignSources && (
                                  <div
                                    className="live-delivery-disposition"
                                    data-testid={`delivery-disposition-${message.id}`}
                                  >
                                    <div className="live-field">
                                      <label htmlFor={`delivery-evidence-${message.id}`}>{t("شواهد اپراتور", "Operator evidence")}</label>
                                      <textarea
                                        id={`delivery-evidence-${message.id}`}
                                        rows={2}
                                        value={deliveryEvidence[message.id] || ""}
                                        placeholder={t(
                                          "شواهد بررسی نتیجهٔ تحویل را ثبت کنید",
                                          "Record evidence reviewed for this delivery outcome",
                                        )}
                                        onChange={(event) =>
                                          setDeliveryEvidence((current) => ({
                                            ...current,
                                            [message.id]: event.target.value,
                                          }))
                                        }
                                      />
                                    </div>
                                    <div className="live-thread-actions">
                                      <button
                                        className="live-primary"
                                        disabled={
                                          busy ||
                                          !(deliveryEvidence[message.id] || "").trim()
                                        }
                                        onClick={() =>
                                          void mutate(async () => {
                                            await api.resolveDelivery(
                                              current.conversation,
                                              message.id,
                                              "sent",
                                              deliveryEvidence[message.id].trim(),
                                            );
                                            setDeliveryEvidence((current) => ({
                                              ...current,
                                              [message.id]: "",
                                            }));
                                          }, t("ارسال تأیید شد.", "Delivery confirmed."))
                                        }
                                      >
                                        {t("تأیید ارسال", "Confirm sent")}
                                      </button>
                                      <button
                                        className="live-secondary"
                                        disabled={
                                          busy ||
                                          !(deliveryEvidence[message.id] || "").trim()
                                        }
                                        onClick={() =>
                                          void mutate(async () => {
                                            await api.resolveDelivery(
                                              current.conversation,
                                              message.id,
                                              "not_sent",
                                              deliveryEvidence[message.id].trim(),
                                            );
                                            setDeliveryEvidence((current) => ({
                                              ...current,
                                              [message.id]: "",
                                            }));
                                          }, t("عدم ارسال تأیید شد.", "Non-delivery confirmed."))
                                        }
                                      >
                                        {t("تأیید عدم ارسال", "Confirm not sent")}
                                      </button>
                                    </div>
                                  </div>
                                )}
                              </div>
                            );
                          })}
                        </div>
                        {detailConversation.state === "AWAITING_APPROVAL" && !conversationInvalidated && (
                          <section
                            className="live-card live-approval-card"
                            data-testid="contact-approval"
                          >
                            <h3>{t("تأیید پیام دقیق تماس", "Approve exact contact message")}</h3>
                            <p className="live-muted">
                              {t(
                                "فروشنده دقیقاً همین متن را پس از تأیید دریافت می‌کند. تأیید به نسخهٔ آگهی، نسخهٔ درخواست، حساب تلگرام و شرایط فعلی متصل می‌شود.",
                                "The seller receives exactly this text after approval. The approval is bound to the listing revision, requirement version, Telegram account, and current terms.",
                              )}
                            </p>
                            {detailConversation.approval_legacy && (
                              <div className="live-alert" role="alert">
                                {t(
                                  "این گفت‌وگو تأیید قدیمی بدون اتصال دقیق دارد و اجازهٔ ارسال ندارد.",
                                  "This conversation carries a legacy approval without exact binding and cannot authorize a send.",
                                )}
                              </div>
                            )}
                            <div className="live-field">
                              <label htmlFor="contact-message">{t("متن دقیق پیام به فروشنده", "Exact message to seller")}</label>
                              <textarea
                                id="contact-message"
                                rows={3}
                                maxLength={2000}
                                value={approvalMessage}
                                disabled={
                                  !canApproveConversation ||
                                  busy ||
                                  haltEnabled ||
                                  !session.value?.data.outreach_enabled ||
                                  !!detailConversation.approval_legacy
                                }
                                onChange={(event) => setApprovalMessage(event.target.value)}
                              />
                            </div>
                            <small>
                              {t("همین متن در صف ارسال قرار می‌گیرد.", "This exact text is what will be queued.")}{" "}
                              · {approvalMessage.length}/2000
                            </small>
                            <div className="live-thread-actions">
                              <button
                                className="live-primary"
                                data-testid="approve-contact-message"
                                disabled={
                                  !canApproveConversation ||
                                  busy ||
                                  haltEnabled ||
                                  !session.value?.data.outreach_enabled ||
                                  !approvalMessage.trim() ||
                                  !!detailConversation.approval_legacy
                                }
                                onClick={() =>
                                  void mutate(async () => {
                                    await api.action(
                                      current.conversation,
                                      "approve",
                                      approvalMessage.trim(),
                                    );
                                    setApprovalMessage("");
                                  }, t("درخواست ارسال در صف قرار گرفت.", "Outreach queued."))
                                }
                              >
                                <Check size={18} />
                                {t("تأیید و صف پیام دقیق", "Approve exact message")}
                              </button>
                            </div>
                            {!session.value?.data.outreach_enabled && (
                              <p className="live-muted">
                                {t("ارسال پیام غیرفعال است.", "Messaging is disabled.")}
                              </p>
                            )}
                            {haltEnabled && (
                              <p className="live-muted" role="status">
                                {t(
                                  "توقف فوری فعال است؛ تأیید و ارسال مسدود است.",
                                  "Emergency halt is active; approval and dispatch are blocked.",
                                )}
                              </p>
                            )}
                            {!canApproveConversation && (
                              <p className="live-muted">
                                {t(
                                  "فقط خریدار مالک یا مدیر می‌تواند این گفت‌وگو را تأیید کند.",
                                  "Only the owning buyer or an administrator can approve this conversation.",
                                )}
                              </p>
                            )}
                          </section>
                        )}
                        <div className="live-thread-actions">
                          {canAssignSources && detailConversation.state === "PAUSED" && !conversationInvalidated && (
                            <button
                              className="live-primary"
                              data-testid="resume-conversation"
                              disabled={busy || haltEnabled || hasUncertainDelivery}
                              title={
                                haltEnabled
                                  ? t("توقف فوری فعال است", "Emergency halt is active")
                                  : hasUncertainDelivery
                                    ? t(
                                        "ابتدا نتیجهٔ تحویل نامشخص را بررسی کنید",
                                        "Resolve uncertain delivery first",
                                      )
                                    : undefined
                              }
                              onClick={() =>
                                void mutate(
                                  () => api.action(current.conversation, "resume"),
                                  t("گفت‌وگو از سر گرفته شد.", "Conversation resumed."),
                                )
                              }
                            >
                              <Play size={17} />
                              {t("ادامه", "Resume conversation")}
                            </button>
                          )}
                          {canAssignSources &&
                            !conversationInvalidated &&
                            ![
                              "COMPLETED",
                              "DECLINED",
                              "OPTED_OUT",
                              "PAUSED",
                              "CLOSED",
                              "CANCELLED",
                            ].includes(detailConversation.state) && (
                              <button
                                className="live-secondary"
                                data-testid="pause-conversation"
                                disabled={busy}
                                onClick={() =>
                                  void mutate(
                                    () => api.action(current.conversation, "pause"),
                                    t("گفت‌وگو متوقف شد. " + stopBoundarySuffix[0], "Conversation paused. " + stopBoundarySuffix[1]),
                                  )
                                }
                              >
                                <Pause size={17} />
                                {t("توقف", "Pause")}
                              </button>
                            )}
                          {canApproveConversation &&
                            !conversationInvalidated &&
                            ![
                              "COMPLETED",
                              "DECLINED",
                              "OPTED_OUT",
                              "CLOSED",
                              "CANCELLED",
                            ].includes(detailConversation.state) && (
                              <button
                                className="live-secondary"
                                data-testid="cancel-conversation"
                                disabled={busy}
                                onClick={() =>
                                  void mutate(
                                    () => api.action(current.conversation, "close"),
                                    t("گفت‌وگو لغو شد. " + stopBoundarySuffix[0], "Conversation cancelled. " + stopBoundarySuffix[1]),
                                  )
                                }
                              >
                                {t("لغو گفت‌وگو", "Cancel conversation")}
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
                            "CANCELLED",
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
                            "CANCELLED",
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
                                <span className="live-pill" data-testid={`conversation-row-state-${conversation.id}`}>
                                  {conversation.invalidated_at
                                    ? t("غیرفعال‌شده", "Invalidated")
                                    : conversation.state === "CANCELLED" &&
                                        conversation.outcome === "abandoned"
                                      ? outcomeLabels.abandoned?.[fa ? 0 : 1] ||
                                        "Owner reported abandoned"
                                      : conversationStates[conversation.state]?.[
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
              )}{" "}
              {t(stopBoundarySuffix[0], stopBoundarySuffix[1])}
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
                    t("منبع حذف شد. " + stopBoundarySuffix[0], "Source removed. " + stopBoundarySuffix[1]),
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
