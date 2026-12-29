import type { components } from "./schema";
export type Product = components["schemas"]["Product"];
export type CatalogProduct = Product;
export type Offer = components["schemas"]["Offer"];
export type ScoredOffer = components["schemas"]["ScoredOffer"];
export type Interest = components["schemas"]["Interest"];
export type Source = components["schemas"]["TelegramSource"];
export type Conversation = components["schemas"]["Conversation"];
export type QueueMessage = components["schemas"]["QueueMessage"];
export type ActionApproval = components["schemas"]["ActionApproval"];
export type Session = components["schemas"]["Session"];
export type Resolution = components["schemas"]["ResolveSourceResponse"];
export type Account = components["schemas"]["Account"];
export type Preferences = components["schemas"]["Preferences"];
export type InterestFilters = components["schemas"]["UpdateInterestRequest"];
export type SourceCrawl = components["schemas"]["SourceCrawl"];
export type SourceCrawlAction = "pause" | "resume" | "cancel" | "retry";
export type SourceAssignments = {
  source_id: string;
  workspace_id: string;
  buyer_ids: string[];
  version: number;
  linked_peer_policy: "explicit";
  linked_discussion_peer_id?: number | null;
};
export type OwnerRequirementVersion = {
  requirement_id: string;
  version: number;
  raw_text: string;
  product_id?: string;
  product_candidates: { product_id: string; name: string; confidence: number; reason: string }[];
  quantity?: number;
  unit?: string;
  location?: string;
  deadline?: string;
  max_price_amount?: number;
  max_price_currency?: string;
  price_basis?: string;
  required_attributes?: Record<string, unknown>;
  clarifications: { field: string; message: string; blocking?: boolean }[];
  digest: string;
  status: string;
};
export type OwnerRequirement = {
  id: string;
  status: string;
  current_version: number;
  confirmed_version?: number;
  current?: OwnerRequirementVersion;
  created_at: string;
  updated_at: string;
};
export type OwnerInboxItem = {
  id: string;
  kind: string;
  subject: string;
  body: string;
  requirement_id: string | null;
  read_at?: string | null;
  created_at: string;
};
export type RequirementShortlist = {
  id: string;
  requirement_id: string;
  requirement_version: number;
  abstained: boolean;
  reason: string;
  uncertainty: string;
  items: { offer_id: string; product_id: string; seller_id: number; price_amount?: number; currency?: string; price_basis?: string; pack_size?: number; quantity?: number; unit_price_toman?: number; rank: number; tied?: boolean; rationale: string; unknowns?: string[]; clarification_required?: boolean; evidence: { source_message_id: string; source_item_key?: string; revision_at: string; content_hash: string; seller_city?: string } }[];
  alternatives: { key: string; sample_size: number; priced_size: number; median_toman?: number; reason: string }[];
};
export type SellerClaim = {
  id: string; conversation_id: string; offer_id: string; seller_id: number;
  field: string; value_text: string; value_amount?: number; currency?: string;
  provenance: string; evidence_message_id?: string; source_message_id: string;
  status: string; conflict: boolean; expires_at?: string; review_note?: string;
  listing_revision?: string; version: number; stale: boolean; expired: boolean;
};
export type SellerQuote = {
  id: string; conversation_id: string; seller_id: number; product_id?: string;
  listing_revision?: string; version: number; round: number; max_rounds: number;
  direction: string; price_amount: number; price_currency: string; price_basis: string;
  pack_size?: number; quantity?: number; expires_at?: string; status: string;
  nonbinding: boolean; exhausted?: boolean; created_at?: string;
};
export type ConversationOutcome = { conversation_id: string; outcome: string; notes?: string; reported_by?: string; created_at: string };
export type Message = QueueMessage;
export type Meta = { total: number; limit: number; offset: number };
export class ApiError extends Error {
  constructor(
    message: string,
    public status: number,
  ) {
    super(message);
  }
}
export class StaleIdentityError extends Error {
  constructor() {
    super("Authentication identity changed while the request was in flight");
    this.name = "StaleIdentityError";
  }
}
export class ApiClient {
  private csrfToken = "";
  private identityEpoch = 0;
  constructor(private base = "/api/v1") {}
  /** Invalidate in-flight requests and forget the previous identity's CSRF token. */
  resetIdentity() {
    this.identityEpoch++;
    this.csrfToken = "";
  }
  async request<T>(
    path: string,
    options: RequestInit = {},
  ): Promise<{ data: T; meta?: Meta }> {
    const epoch = this.identityEpoch;
    const response = await fetch(this.base + path, {
      ...options,
      credentials: "same-origin",
      headers: {
        "Content-Type": "application/json",
        ...(this.csrfToken ? { "X-CSRF-Token": this.csrfToken } : {}),
        ...options.headers,
      },
      signal: options.signal ?? AbortSignal.timeout(45000),
    });
    if (epoch !== this.identityEpoch) throw new StaleIdentityError();
    if (response.status === 204) return { data: undefined as T };
    const body = await response.json().catch(() => null);
    if (epoch !== this.identityEpoch) throw new StaleIdentityError();
    if (!response.ok || !body?.success)
      throw new ApiError(
        body?.error || `Request failed (${response.status})`,
        response.status,
      );
    if (body.data?.csrf_token && epoch === this.identityEpoch)
      this.csrfToken = body.data.csrf_token;
    return { data: body.data, meta: body.meta };
  }
  login = (username: string, password: string) =>
    this.request<components["schemas"]["LoginResult"]>("/auth/login", {
      method: "POST",
      body: JSON.stringify({ username, password }),
    });
  logout = () => this.request("/auth/logout", { method: "POST", body: "{}" });
  me = () => this.request<Account>("/me");
  profile = (data: { username: string; full_name: string; email: string }) =>
    this.request<Account>("/me", {
      method: "PATCH",
      body: JSON.stringify(data),
    });
  preferences = (data: Preferences) =>
    this.request<Preferences>("/me/preferences", {
      method: "PATCH",
      body: JSON.stringify(data),
    });
  password = (current_password: string, password: string) =>
    this.request("/me/password", {
      method: "POST",
      body: JSON.stringify({ current_password, password }),
    });
  users = () => this.request<Account[]>("/users");
  createUser = (data: {
    username: string;
    full_name: string;
    email: string;
    role: Account["role"];
    password: string;
  }) =>
    this.request<Account>("/users", {
      method: "POST",
      body: JSON.stringify(data),
    });
  updateUser = (
    id: string,
    data: {
      username?: string;
      full_name?: string;
      email?: string;
      role?: Account["role"];
      active?: boolean;
    },
  ) =>
    this.request<Account>(`/users/${id}`, {
      method: "PATCH",
      body: JSON.stringify(data),
    });
  resetPassword = (id: string, password: string) =>
    this.request(`/users/${id}/reset-password`, {
      method: "POST",
      body: JSON.stringify({ password }),
    });
  session = () => this.request<Session>("/session");
  products = (query?: URLSearchParams | string) =>
    this.request<CatalogProduct[]>(
      "/products" +
        (query
          ? typeof query === "string"
            ? query.startsWith("?")
              ? query
              : `?${query}`
            : `?${query.toString()}`
          : "?limit=20"),
    );
  product = (id: string) => this.request<CatalogProduct>(`/products/${id}`);
  offerMessage = (id: string) => this.request<components["schemas"]["OfferMessage"]>(`/offers/${id}/message`);
  offer = (id: string) => this.request<{ offer: Offer; score_breakdown: components["schemas"]["ScoreBreakdown"] }>(`/offers/${id}`);
  source = (id: string) => this.request<Source>(`/sources/${id}`);
  createProduct = (data: components["schemas"]["CreateProductRequest"]) =>
    this.request<CatalogProduct>("/products", { method: "POST", body: JSON.stringify(data) });
  deleteProduct = (id: string) => this.request<void>(`/products/${id}`, { method: "DELETE" });
  updateProduct = (id: string, data: components["schemas"]["UpdateProductRequest"]) =>
    this.request<CatalogProduct>(`/products/${id}`, { method: "PATCH", body: JSON.stringify(data) });
  offers = (query: URLSearchParams) =>
    this.request<ScoredOffer[]>(`/offers?${query}`);
  interests = () => this.request<Interest[]>("/interests");
  sources = () => this.request<Source[]>("/sources");
  latestSourceCrawl = (id: string) =>
    this.request<{ job: SourceCrawl | null }>(`/sources/${id}/crawls/latest`);
  startSourceCrawl = (id: string, start_date: string) =>
    this.request<SourceCrawl>(`/sources/${id}/crawls`, {
      method: "POST",
      body: JSON.stringify({ start_date }),
    });
  sourceCrawlAction = (id: string, jobId: string, action: SourceCrawlAction) =>
    this.request<SourceCrawl>(`/sources/${id}/crawls/${jobId}/${action}`, {
      method: "POST",
      body: "{}",
    });
  assignments = (id: string) =>
    this.request<SourceAssignments>(`/sources/${id}/assignments`);
  replaceAssignments = (id: string, buyer_ids: string[], version: number) =>
    this.request<SourceAssignments>(`/sources/${id}/assignments`, {
      method: "PUT",
      body: JSON.stringify({ buyer_ids, version }),
    });
  conversations = (query?: URLSearchParams | string) =>
    this.request<Conversation[]>(
      "/conversations" +
        (query
          ? typeof query === "string"
            ? query.startsWith("?")
              ? query
              : `?${query}`
            : `?${query.toString()}`
          : "?limit=20"),
    );
  requirements = () => this.request<OwnerRequirement[]>("/requirements");
  requirement = (id: string) => this.request<OwnerRequirement>(`/requirements/${id}`);
  previewRequirement = (text: string, requirement_id?: string) =>
    this.request<{ requirement: OwnerRequirement; preview: OwnerRequirementVersion }>("/requirements/preview", {
      method: "POST", body: JSON.stringify({ text, ...(requirement_id ? { requirement_id } : {}) }),
    });
  confirmRequirement = (id: string, version: number, digest: string) =>
    this.request<OwnerRequirement>(`/requirements/${id}/confirm`, {
      method: "POST", body: JSON.stringify({ version, digest }),
    });
  shortlistRequirement = (id: string) =>
    this.request<RequirementShortlist>(`/requirements/${id}/shortlist`, { method: "POST", body: "{}" });
  abandonRequirement = (id: string) =>
    this.request(`/requirements/${id}/abandon`, { method: "POST", body: "{}" });
  ownerInbox = () => this.request<OwnerInboxItem[]>("/inbox");
  markInboxRead = (id: string) =>
    this.request<OwnerInboxItem>(`/inbox/${id}/read`, { method: "POST", body: "{}" });
  approvals = () => this.request<ActionApproval[]>("/action-approvals");
  haltStatus = () => this.request<{ enabled: boolean; reason?: string }>("/controls/halt");
  setHalt = (enabled: boolean, reason: string) =>
    this.request<{ enabled: boolean }>("/controls/halt", { method: "POST", body: JSON.stringify({ enabled, reason }) });
  claims = (conversationID: string) => this.request<SellerClaim[]>(`/conversations/${conversationID}/claims`);
  reviewClaim = (claimID: string, approve: boolean, note: string, version?: number) =>
    this.request<SellerClaim>(`/claims/${claimID}/review`, { method: "POST", body: JSON.stringify({ approve, note, ...(version ? { version } : {}) }) });
  requestAvailability = (requirementID: string, offerID: string) =>
    this.request<{ conversation: Conversation; question: string }>(`/requirements/${requirementID}/offers/${offerID}/availability`, { method: "POST", body: "{}" });
  quotes = (conversationID: string) => this.request<SellerQuote[]>(`/conversations/${conversationID}/quotes`);
  outcome = (conversationID: string) => this.request<ConversationOutcome | null>(`/conversations/${conversationID}/outcome`);
  reportOutcome = (conversationID: string, outcome: string, notes: string, approval_id: string) =>
    this.request<ConversationOutcome>(`/conversations/${conversationID}/outcome`, { method: "POST", body: JSON.stringify({ approval_id, outcome, notes }) });
  createActionApproval = (data: { action_type: string; conversation_id: string; quote_id?: string; price_amount?: number; price_currency?: string; price_basis?: string; pack_size?: number; quantity?: number; content?: string; message?: string; outcome?: string; notes?: string; purpose?: string; expires_at?: string; action_digest?: string; terms?: unknown }) =>
    this.request<ActionApproval>("/action-approvals", { method: "POST", body: JSON.stringify(data) });
  approveAction = (id: string, digest: string) =>
    this.request<ActionApproval>(`/action-approvals/${id}/approve`, { method: "POST", body: JSON.stringify({ digest }) });
  revokeAction = (id: string) => this.request(`/action-approvals/${id}/revoke`, { method: "POST", body: "{}" });
  proposeCounter = (conversationID: string, data: { approval_id: string; quote_id: string; price_amount: number; price_currency: string; price_basis: string; pack_size?: number; quantity?: number }) =>
    this.request<SellerQuote>(`/conversations/${conversationID}/counter`, { method: "POST", body: JSON.stringify(data) });
  gateway = () =>
    this.request<{
      connected: boolean;
      mock: boolean;
      authorization_required: boolean;
    }>("/telegram/status");
  resolve = (address: string) =>
    this.request<Resolution>("/sources/resolve", {
      method: "POST",
      body: JSON.stringify({ address }),
    });
  addSource = (address: string) =>
    this.request<Source>("/sources", {
      method: "POST",
      body: JSON.stringify({ address }),
    });
  sourceStatus = (id: string, active: boolean) =>
    this.request<Source>(`/sources/${id}/status`, {
      method: "PUT",
      body: JSON.stringify({
        ingestion_status: active ? "active" : "paused",
        is_active: active,
      }),
    });
  removeSource = (id: string) =>
    this.request(`/sources/${id}`, { method: "DELETE" });
  addInterest = (id: string, filters: InterestFilters = {}) =>
    this.request<Interest>("/interests", {
      method: "POST",
      body: JSON.stringify({ product_id: id, ...filters }),
    });
  updateInterest = (id: string, filters: InterestFilters) =>
    this.request<Interest>(`/interests/${id}`, { method: "PATCH", body: JSON.stringify(filters) });
  removeInterest = (id: string) =>
    this.request(`/interests/${id}`, { method: "DELETE" });
  conversation = (id: string) =>
    this.request<{ conversation: Conversation; messages: Message[] }>(
      `/conversations/${id}`,
    );
  action = (id: string, action: "approve" | "pause" | "resume" | "close", message?: string) =>
    this.request(`/conversations/${id}/${action}`, {
      method: "POST",
      body: JSON.stringify(action === "approve" && message ? { message } : {}),
    });
  resolveDelivery = (
    id: string,
    outboundID: string,
    disposition: "sent" | "not_sent",
    evidence: string,
  ) =>
    this.request<{ outbound_id: string; status: string; idempotent: boolean }>(
      `/conversations/${id}/delivery`,
      {
        method: "POST",
        body: JSON.stringify({
          outbound_id: outboundID,
          disposition,
          evidence,
        }),
      },
    );
  statistics = (id: string) =>
    this.request<components["schemas"]["PriceStatistics"]>(
      `/products/${id}/statistics`,
    );
}
