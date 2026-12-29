import { ApiError } from "../api/client";

export type LangPair = [fa: string, en: string];

/** User-facing stop boundary: new work stops, but a send already in progress
 * may still reach the seller and uncertain delivery is never resent automatically. */
export const stopBoundaryCopy: LangPair = [
  "توقف، ارسال‌های جدید را متوقف می‌کند. پیامی که ارسال آن آغاز شده ممکن است همچنان به فروشنده برسد؛ تحویل نامعین برای بررسی علامت‌گذاری می‌شود و هرگز به‌صورت خودکار دوباره ارسال نمی‌شود.",
  "Stopping blocks new sends. A message already being sent may still reach the seller; uncertain delivery is flagged for review and is never resent automatically.",
];

export const stopBoundarySuffix: LangPair = [
  "پیام‌هایی که ارسال آن‌ها آغاز شده ممکن است همچنان به فروشنده برسند و به‌صورت خودکار دوباره ارسال نمی‌شوند.",
  "Messages already being sent may still reach the seller and are not resent automatically.",
];

export const categories: Record<string, LangPair> = {
  medical_consumables: ["اقلام مصرفی پزشکی", "Medical consumables"],
  health_monitoring: ["تجهیزات پایش سلامت", "Health monitoring"],
  hygiene_products: ["محصولات بهداشتی و ضدعفونی", "Hygiene products"],
  otc_medicine: ["داروهای بدون نسخه", "OTC medicine"],
  medical_devices: ["دستگاه‌ها و تجهیزات پزشکی", "Medical devices"],
  pharmacy_products: ["محصولات داروخانه‌ای", "Pharmacy products"],
  supplements: ["مکمل‌ها", "Supplements"],
};

export const sourceTypes: Record<string, LangPair> = {
  supergroup: ["سوپرگروه", "Supergroup"],
  broadcast_channel: ["کانال", "Broadcast channel"],
  basic_group: ["گروه عادی", "Group"],
  forum: ["گروه موضوعی", "Forum"],
  channel: ["کانال", "Channel"],
};

export const ingestionStatuses: Record<string, LangPair> = {
  active: ["فعال", "Active"],
  paused: ["متوقف‌شده", "Paused"],
  error: ["خطا", "Error"],
  unauthorized: ["دسترسی تلگرام برقرار نیست", "Unauthorized"],
};

export const accessTypes: Record<string, LangPair> = {
  public: ["عمومی", "Public"],
  private: ["خصوصی", "Private"],
};

export const conversationStates: Record<string, LangPair> = {
  NEW: ["جدید", "New"],
  AWAITING_APPROVAL: ["در انتظار تأیید مدیر", "Awaiting approval"],
  AWAITING_CONSENT: ["در انتظار رضایت فروشنده", "Awaiting consent"],
  ACTIVE: ["فعال", "Active"],
  WAITING_FOR_REPLY: ["در انتظار پاسخ فروشنده", "Waiting for reply"],
  COMPLETED: ["گفت‌وگو پایان یافت", "Conversation ended"],
  DECLINED: ["ردشده", "Declined"],
  OPTED_OUT: ["انصراف فروشنده", "Opted out"],
  PAUSED: ["متوقف‌شده", "Paused"],
  CLOSED: ["بسته‌شده", "Closed"],
  CANCELLED: ["لغوشده توسط اپراتور", "Cancelled by operator"],
};

export const messageStatuses: Record<string, LangPair> = {
  sent: ["ارسال شد", "Sent"],
  delivered: ["تحویل شد", "Delivered"],
  pending: ["در انتظار ارسال", "Pending"],
  queued: ["در صف ارسال — هنوز ارسال نشده", "Queued — not sent yet"],
  sending: ["در حال ارسال — نتیجه هنوز قطعی نیست", "Sending — outcome not confirmed"],
  uncertain: ["نامشخص — نیاز به بررسی", "Uncertain — needs review"],
  exhausted: ["ارسال ناموفق — تلاش‌ها تمام شد", "Exhausted — retries ended"],
  cancelled: ["لغو شد", "Cancelled"],
  failed: ["ارسال ناموفق — تلاش مجدد", "Failed — retry pending"],
  received: ["دریافت شد", "Received"],
  seller: ["فروشنده", "Seller"],
  assistant: ["دستیار هوشمند", "Assistant"],
};

export const quoteStatuses: Record<string, LangPair> = {
  pending: ["در انتظار بررسی", "Pending"],
  countered: ["پیشنهاد متقابل داده شد", "Countered"],
  declined: ["ردشده", "Declined"],
  expired: ["منقضی‌شده", "Expired"],
};

export const outcomeLabels: Record<string, LangPair> = {
  bought: ["خرید گزارش‌شده توسط مالک", "Owner reported bought"],
  declined: ["صرف‌نظر گزارش‌شده", "Owner reported declined"],
  abandoned: ["رها گزارش‌شده", "Owner reported abandoned"],
};

export const approvalStatuses: Record<string, LangPair> = {
  pending: ["در انتظار تأیید", "Pending approval"],
  approved: ["تأییدشده", "Approved"],
  used: ["مصرف‌شده", "Consumed"],
  revoked: ["باطل‌شده", "Revoked"],
  expired: ["منقضی‌شده", "Expired"],
};

export const deliveryReasons: Record<string, LangPair> = {
  emergency_halt: ["توقف فوری ارسال", "Emergency outreach halt"],
  claim_invalidated: ["ابطال به‌دلیل تغییر پیام یا شرایط", "Invalidated after message or terms changed"],
  paused: ["توقف گفت‌وگو", "Conversation paused"],
  paused_after_claim: ["گفت‌وگو پس از شروع ارسال متوقف شد", "Paused after send started"],
  cancelled_after_claim: ["گفت‌وگو پس از شروع ارسال لغو شد", "Cancelled after send started"],
  emergency_halt_during_send: ["توقف فوری هنگام ارسال", "Emergency halt during send"],
  operator_cancelled: ["لغو توسط اپراتور", "Cancelled by operator"],
  operator_confirmed_unsent: ["اپراتور تأیید کرد ارسال نشده است", "Operator confirmed not sent"],
  source_assignment_changed: ["تغییر دسترسی منبع", "Source assignment changed"],
  source_disabled: ["غیرفعال‌شدن منبع", "Source disabled"],
  source_removed: ["حذف منبع", "Source removed"],
  source_disabled_during_send: ["منبع هنگام ارسال غیرفعال شد", "Source disabled during send"],
  source_removed_during_send: ["منبع هنگام ارسال حذف شد", "Source removed during send"],
  buyer_authorization_changed: ["تغییر مجوز خریدار", "Buyer authorization changed"],
  permission_revoked_during_send: ["مجوز هنگام ارسال لغو شد", "Permission revoked during send"],
  listing_changed_during_send: ["آگهی هنگام ارسال تغییر کرد", "Listing changed during send"],
  listing_revision_changed: ["نسخهٔ آگهی تغییر کرد", "Listing revision changed"],
  listing_expired: ["منقضی‌شدن آگهی", "Listing expired"],
  listing_deleted: ["حذف آگهی", "Listing deleted"],
  listing_item_withdrawn: ["پس‌گرفتن آگهی", "Listing withdrawn"],
  listing_not_offered: ["آگهی ارائه نشده", "Listing not offered"],
  source_message_missing_after_reconciliation: [
    "پیام منبع پس از تطبیق حذف شده است",
    "Source message missing after reconciliation",
  ],
  source_assignment_replaced: ["جایگزینی دسترسی منبع", "Source assignment replaced"],
  quote_changed: ["پیشنهاد قیمت تغییر کرد", "Quote changed"],
  quote_changed_during_send: ["پیشنهاد قیمت هنگام ارسال تغییر کرد", "Quote changed during send"],
  seller_stop: ["توقف تماس از سوی فروشنده", "Seller stop requested"],
  seller_stop_during_send: ["توقف تماس هنگام ارسال", "Seller stop during send"],
  contact_permission_revoked: ["لغو مجوز تماس", "Contact permission revoked"],
  buyer_requirement_removed: ["حذف درخواست خرید", "Buyer requirement removed"],
  owner_requirement_abandoned: ["رهاکردن درخواست خرید", "Owner requirement abandoned"],
  owner_requirement_changed: ["تغییر درخواست خرید", "Owner requirement changed"],
  owner_requirement_product_changed: ["تغییر کالای درخواست خرید", "Buyer requirement product changed"],
  conversation_closed: ["بسته‌شدن گفت‌وگو", "Conversation closed"],
  outcome_recorded: ["ثبت نتیجه", "Outcome recorded"],
  legacy_approval: ["تأیید قدیمی بدون اتصال دقیق", "Legacy approval without exact binding"],
  approval_binding_migrated: ["مهاجرت اتصال تأیید", "Approval binding migrated"],
  claim_lease_expired: ["انقضای مهلت ارسال", "Send lease expired"],
  claim_recovered_inactive: ["بازیابی ارسال غیرفعال", "Recovered inactive send"],
  fixture_supervised_parked: ["متوقف‌شده برای بازبینی", "Parked for supervised review"],
};

export const missingFields: Record<string, LangPair> = {
  price: ["قیمت", "Price"],
  condition: ["وضعیت کالا", "Condition"],
  warranty_until: ["تاریخ پایان گارانتی", "Warranty expiration"],
  branded: ["وضعیت برند به گفتهٔ فروشنده", "Brand authenticity"],
  manufacturer: ["شرکت سازنده", "Manufacturer"],
  expiration_date: ["تاریخ انقضا", "Expiration date"],
  seller_city: ["شهر فروشنده", "Seller city"],
  seller_tehran_area: ["محدوده تهران", "Tehran district"],
};

export const priceBases: Record<string, LangPair> = {
  unit: ["هر عدد / واحد", "per unit"],
  box: ["هر جعبه", "per box"],
  pack: ["هر بسته", "per pack"],
  carton: ["هر کارتن", "per carton"],
  unknown: ["مبنای قیمت نامشخص", "unknown basis"],
};

export const themeLabels: Record<string, LangPair> = {
  system: ["هماهنگ با سیستم", "System preference"],
  light: ["حالت روشن", "Light theme"],
  dark: ["حالت تیره", "Dark theme"],
};

export const conditions: Record<string, LangPair> = {
  new: ["نو", "New"],
  like_new: ["در حد نو", "Like new"],
  used_good: ["کارکرده خوب", "Used (good)"],
  used_fair: ["کارکرده متوسط", "Used (fair)"],
  used_poor: ["کارکرده ضعیف", "Used (poor)"],
  unknown: ["نامشخص", "Unknown condition"],
};

const errorMessages: Record<string, string> = {
  "invalid username or password": "نام کاربری یا رمز عبور درست نیست.",
  "password must contain 8–64 characters": "۸ تا ۶۴ کاراکتر",
  "current password is incorrect": "رمز عبور فعلی درست نیست.",
  "account inactive": "این حساب غیرفعال است. با مدیر سامانه تماس بگیرید.",
  "username or email is already in use": "این نام کاربری یا ایمیل قبلاً استفاده شده است. مورد دیگری وارد کنید.",
  "keep at least one active super_admin": "دست‌کم یک مدیر ارشد باید فعال بماند.",
  "assignments changed; reload before saving": "دسترسی خریداران تغییر کرده است. فهرست را دوباره باز کنید و تغییرات را ذخیره کنید.",
  "assign only active buyer accounts": "فقط حساب‌های فعال خریدار را انتخاب کنید.",
  "name and category are required": "نام محصول و دسته‌بندی را وارد کنید.",
  "invalid csrf token or origin": "درخواست قابل تأیید نیست. صفحه را به‌روزرسانی کنید و دوباره تلاش کنید.",
  "connected telegram account cannot read this source": "حساب تلگرام متصل به پیام‌های این منبع دسترسی ندارد. دسترسی حساب را در تلگرام بررسی کنید.",
  "resolve this source with the connected telegram account before resuming": "پیش از فعال‌سازی پایش، دسترسی حساب تلگرام به این منبع را بررسی کنید.",
  "telegram gateway unreachable": "ارتباط با تلگرام برقرار نشد. وضعیت اتصال حساب تلگرام را بررسی کنید.",
  "telegram gateway unavailable": "ارتباط با تلگرام در دسترس نیست. کمی بعد دوباره تلاش کنید.",
  "telegram not authorized": "حساب تلگرام وارد نشده است. برای اتصال حساب با مدیر سامانه هماهنگ کنید.",
  "buyer requirement changed": "درخواست خرید تغییر کرده است.",
  "inbox notification not found or unauthorized": "اعلان پیدا نشد یا به حساب شما تعلق ندارد.",
};

/** Localize known failures without guessing their cause or exposing internal errors. */
export function translateError(error: unknown, fa: boolean): string {
  const raw = typeof error === "string" ? error : error instanceof Error ? error.message : "";
  if (!fa) return raw || "The request could not be completed. Please retry.";
  const lower = raw.trim().toLowerCase();
  if (errorMessages[lower]) return errorMessages[lower];
  if (error instanceof ApiError) {
    if (error.status === 401) return "برای ادامه دوباره وارد حساب شوید.";
    if (error.status === 403) return "اجازهٔ دسترسی یا انجام این کار را ندارید.";
    if (error.status === 429) return "تعداد درخواست‌ها زیاد است. کمی بعد دوباره تلاش کنید.";
    if (error.status === 404) return "مورد درخواستی پیدا نشد. صفحه را به‌روزرسانی کنید.";
    if (error.status === 400 || error.status === 422) return "اطلاعات واردشده را بررسی کنید و دوباره تلاش کنید.";
  }
  if ((error instanceof Error && error.name === "TimeoutError") || /timed?\s*out|timeout/.test(lower)) {
    return "پاسخ درخواست در زمان تعیین‌شده دریافت نشد. پیش از تکرار، وضعیت را بررسی کنید.";
  }
  if (/failed to fetch|network\s?error|network error|load failed/.test(lower)) {
    return "ارتباط با سرور برقرار نشد. اتصال را بررسی کنید و دوباره تلاش کنید.";
  }
  return "پردازش درخواست با خطا روبه‌رو شد. وضعیت را بررسی کنید و در صورت نیاز دوباره تلاش کنید.";
}

export type InboxSection =
  | "all"
  | "needs_approval"
  | "waiting"
  | "attention"
  | "completed";

export const inboxSections: Record<InboxSection, LangPair> = {
  all: ["همه", "All"],
  needs_approval: ["نیاز به تأیید", "Needs approval"],
  waiting: ["در انتظار پاسخ", "Waiting"],
  attention: ["نیاز به بررسی", "Needs attention"],
  completed: ["پایان‌یافته", "Completed"],
};

/**
 * Normalizes Persian and Arabic text for tolerant matching:
 * - Maps Arabic yeh (ي, ى) to Persian yeh (ی)
 * - Maps Arabic kaf (ك) to Persian kaf (ک)
 * - Maps Arabic/Persian digits to English digits
 * - Removes diacritics, ZWNJ, and extra spaces
 */
export function normalizePersian(text: string): string {
  if (!text) return "";
  let s = text;
  // Arabic to Persian letters
  s = s.replace(/[\u064A\u0649]/g, "ی");
  s = s.replace(/\u0643/g, "ک");
  s = s.replace(/\u0629/g, "ه");
  s = s.replace(/[\u0622\u0623\u0625]/g, "ا");
  // ZWNJ and soft hyphens
  s = s.replace(/[\u200C\u200B\u00AD]/g, " ");
  // Diacritics (tanwin, tashdid, sukun, fatha, damma, kasra)
  s = s.replace(/[\u064B-\u065F\u0670]/g, "");
  // Eastern Arabic & Persian digits to Latin
  const digits: Record<string, string> = {
    "۰": "0",
    "۱": "1",
    "۲": "2",
    "۳": "3",
    "۴": "4",
    "۵": "5",
    "۶": "6",
    "۷": "7",
    "۸": "8",
    "۹": "9",
    "٠": "0",
    "١": "1",
    "٢": "2",
    "٣": "3",
    "٤": "4",
    "٥": "5",
    "٦": "6",
    "٧": "7",
    "٨": "8",
    "٩": "9",
  };
  s = s.replace(/[۰-۹٠-٩]/g, (d) => digits[d] || d);
  return s.toLowerCase().trim().replace(/\s+/g, " ");
}
