import { useEffect, useId, useState } from "react";
import { History, LoaderCircle } from "lucide-react";
import {
  ApiClient,
  ApiError,
  type Source,
  type SourceCrawl,
  type SourceCrawlAction,
} from "../api/client";
import { Dialog } from "./Dialog";
import { translateError } from "./translations";
import { useResource } from "./useResource";

const activeStates = new Set<SourceCrawl["status"]>(["queued", "running", "waiting"]);
const unfinishedStates = new Set<SourceCrawl["status"]>([...activeStates, "paused"]);
const states: Record<SourceCrawl["status"], [string, string]> = {
  queued: ["در صف", "Queued"],
  running: ["در حال دریافت", "Collecting"],
  waiting: ["در انتظار تلاش خودکار", "Waiting for automatic retry"],
  paused: ["متوقف‌شده", "Paused"],
  failed: ["ناموفق", "Failed"],
  completed: ["دریافت کامل شد", "Collection complete"],
  cancelled: ["لغوشده", "Cancelled"],
};
const crawlErrors: Record<string, string> = {
  "Telegram rate limit; collection will resume automatically.": "محدودیت دریافت تلگرام؛ دریافت خودکار ادامه می‌یابد.",
  "Telegram cannot read this source. Check account access, then retry.": "دسترسی تلگرام به پیام‌های این منبع برقرار نیست. دسترسی حساب را بررسی کنید و دوباره تلاش کنید.",
  "Collection failed after repeated attempts. Check the service, then retry.": "دریافت پس از چند تلاش کامل نشد. وضعیت سرویس را بررسی کنید و دوباره تلاش کنید.",
  "Collection interrupted; retry scheduled automatically.": "دریافت قطع شد؛ تلاش دوباره به‌صورت خودکار انجام می‌شود.",
  "History pagination did not advance. Retry after checking source access.": "دریافت پیام‌های قدیمی‌تر ادامه پیدا نکرد. دسترسی منبع را بررسی کنید و دوباره تلاش کنید.",
};

// The Gregorian date boundary follows Tehran even when the browser is elsewhere.
function tehranToday() {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: "Asia/Tehran", year: "numeric", month: "2-digit", day: "2-digit",
  }).formatToParts(new Date());
  const part = (type: string) => parts.find((p) => p.type === type)?.value;
  return `${part("year")}-${part("month")}-${part("day")}`;
}
function validDate(value: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value) || value < "0001-01-01") return false;
  const date = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

export function SourceCrawlPanel({ api, source, fa, numberFormat }: {
  api: ApiClient;
  source: Source;
  fa: boolean;
  numberFormat?: "latin" | "locale";
}) {
  const t = (persian: string, english: string) => fa ? persian : english;
  const [dialog, setDialog] = useState(false);
  const [startDate, setStartDate] = useState("");
  const [busy, setBusy] = useState(false);
  const [actionError, setActionError] = useState<unknown>(null);
  const [notice, setNotice] = useState("");
  const dateID = useId();
  const helpID = useId();
  const latest = useResource(() => api.latestSourceCrawl(source.id), [api, source.id, source.is_active, source.ingestion_status]);
  const job = latest.value?.data.job;
  const active = !!job && activeStates.has(job.status);
  const unfinished = !!job && unfinishedStates.has(job.status);
  const readable = source.is_active && source.ingestion_status === "active" && !!source.capabilities?.can_read_history;
  const number = (value: number) => new Intl.NumberFormat(numberFormat === "latin" || !fa ? "en-US" : "fa-IR").format(value);
  const selectedDate = validDate(startDate) ? new Intl.DateTimeFormat(fa ? "fa-IR" : "en-GB", {
    calendar: "gregory", timeZone: "UTC", dateStyle: "medium",
    ...(numberFormat === "latin" ? { numberingSystem: "latn" } : {}),
  }).format(new Date(`${startDate}T12:00:00Z`)) : "";
  const date = (value: string) => new Intl.DateTimeFormat(fa ? "fa-IR" : "en-GB", {
    timeZone: "Asia/Tehran", dateStyle: "medium", timeStyle: "short",
    ...(numberFormat === "latin" ? { numberingSystem: "latn" } : {}),
  }).format(new Date(value));

  useEffect(() => {
    if (!active) return;
    const refresh = () => {
      if (document.visibilityState === "visible") void latest.refresh();
    };
    const timer = window.setInterval(refresh, 5000);
    document.addEventListener("visibilitychange", refresh);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", refresh);
    };
  }, [active, latest.refresh]);

  const errorText = (error: unknown) => error instanceof ApiError && error.status === 409
    ? t("وضعیت دریافت تغییر کرده یا دریافت دیگری در جریان است. وضعیت تازه را بررسی کنید.", "The crawl changed or another crawl is unfinished. Check the refreshed status.")
    : translateError(error, fa);

  async function perform(action?: SourceCrawlAction) {
    if (busy) return;
    setActionError(null);
    setNotice("");
    if (!action && (!validDate(startDate) || startDate > tehranToday())) {
      setActionError(new Error(t("یک تاریخ میلادی معتبر تا امروز انتخاب کنید.", "Choose a valid Gregorian date up to today.")));
      return;
    }
    setBusy(true);
    try {
      if (action && job) await api.sourceCrawlAction(source.id, job.id, action);
      else await api.startSourceCrawl(source.id, startDate);
      setDialog(false);
      setNotice(t("درخواست ذخیره شد.", "Request saved."));
      await latest.refresh();
    } catch (error) {
      setActionError(error);
      await latest.refresh();
    } finally {
      setBusy(false);
    }
  }

  return <section className="live-crawl-panel" aria-label={t("دریافت پیام‌های گذشته", "History crawl")}>
    <div className="live-crawl-heading">
      <strong><History size={16} aria-hidden="true" />{t("پیام‌های گذشته", "Message history")}</strong>
      {!unfinished && <button type="button" className="live-secondary" disabled={!readable || busy || latest.loading || !!latest.error}
        onClick={() => { setStartDate(tehranToday()); setActionError(null); setDialog(true); }}>
        {t("دریافت پیام‌های گذشته", "Crawl history")}
      </button>}
    </div>
    {!readable && <p className="live-crawl-hint">{t("برای شروع یا ادامهٔ دریافت، منبع باید فعال باشد و دسترسی به پیام‌های گذشته داشته باشد.", "Starting or resuming requires an active source with history access.")}</p>}
    {latest.loading && <p className="live-crawl-hint">{t("دریافت وضعیت…", "Loading crawl status…")}</p>}
    {latest.error && <div className="live-alert" role="alert">
      <span>{errorText(latest.error)}</span>
      <button type="button" onClick={() => void latest.refresh()}>{t("دریافت دوبارهٔ وضعیت", "Reload status")}</button>
    </div>}
    {actionError != null && !dialog && <div className="live-alert" role="alert">{errorText(actionError)}</div>}
    <span className="live-crawl-announcement" role="status">{notice}</span>
    {job && <>
      <p className="live-crawl-state" role="status"><strong>{states[job.status][fa ? 0 : 1]}</strong><span>{t("زمان تهران", "Tehran time")} · <bdi>Asia/Tehran</bdi></span></p>
      <p className="live-crawl-range">{t("از", "From")} <bdi>{date(job.start_at)}</bdi> {t("تا", "to")} <bdi>{date(job.end_at)}</bdi></p>
      <dl className="live-crawl-counts">
        {([[t("بررسی‌شده", "Scanned"), job.scanned], [t("جدید", "New"), job.new_count], [t("به‌روزشده", "Updated"), job.updated_count], [t("کنارگذاشته‌شده", "Skipped"), job.skipped_count]] as [string, number][]).map(([label, count]) => <div key={label}><dt>{label}</dt><dd>{number(count)}</dd></div>)}
      </dl>
      {job.last_error && (job.status === "failed" || job.status === "waiting") && <p className="live-crawl-hint">{fa ? (crawlErrors[job.last_error] || "دریافت کامل نشد. وضعیت منبع و سرویس را بررسی کنید.") : job.last_error}</p>}
      {job.oldest_at && <p className="live-crawl-hint">{t("قدیمی‌ترین پیام بررسی‌شده", "Oldest message reached")}: <bdi>{date(job.oldest_at)}</bdi></p>}
      {job.status === "waiting" && job.available_at && <p className="live-crawl-hint">{t("تلاش خودکار بعدی", "Next automatic retry")}: <bdi>{date(job.available_at)}</bdi></p>}
      {job.status === "failed" && <p className="live-crawl-hint">{t("دریافت کامل نشد. با «تلاش دوباره»، همان بازه از آخرین نقطهٔ ذخیره‌شده ادامه می‌یابد.", "Collection did not finish. Retry continues the original range from its saved checkpoint.")}</p>}
      <p className="live-crawl-hint">{t("پردازش پیشنهادها ممکن است پس از پایان دریافت ادامه داشته باشد.", "Offer processing may continue after collection completes.")}</p>
      <div className="live-crawl-actions">
        {active && <button type="button" className="live-secondary" disabled={busy} onClick={() => void perform("pause")}>{t("توقف دریافت", "Pause crawl")}</button>}
        {job.status === "paused" && <button type="button" className="live-secondary" disabled={busy || !readable} onClick={() => void perform("resume")}>{t("ادامهٔ دریافت", "Resume crawl")}</button>}
        {job.status === "failed" && <button type="button" className="live-secondary" disabled={busy || !readable} onClick={() => void perform("retry")}>{t("تلاش دوباره", "Retry crawl")}</button>}
        {unfinished && <button type="button" className="live-secondary live-danger" disabled={busy} onClick={() => void perform("cancel")}>{t("لغو دریافت", "Cancel crawl")}</button>}
        {busy && <LoaderCircle size={16} className="live-spin" aria-label={t("ذخیرهٔ درخواست", "Saving request")} />}
      </div>
    </>}
    {dialog && <Dialog title={t("دریافت پیام‌های گذشته", "Crawl history")} onClose={() => { if (!busy) setDialog(false); }} error={actionError ? errorText(actionError) : undefined}>
      <form className="live-crawl-form" onSubmit={(event) => { event.preventDefault(); void perform(); }}>
        <label htmlFor={dateID}>{t("تاریخ شروع میلادی (سال-ماه-روز)", "Gregorian start date (YYYY-MM-DD)")}</label>
        <input id={dateID} type="date" lang="en" dir="ltr" required min="0001-01-01" max={tehranToday()} value={startDate} onChange={(event) => setStartDate(event.target.value)} aria-describedby={helpID} disabled={busy} />
        <p id={helpID} className="live-crawl-hint">{t("از نیمه‌شب تاریخ انتخاب‌شده به وقت تهران تا لحظهٔ شروع دریافت.", "From midnight on the selected date in Tehran through the time Start is clicked.")} <bdi>Asia/Tehran</bdi></p>
        {validDate(startDate) && <p className="live-crawl-preview"><bdi>{selectedDate} · {number(0).padStart(2, fa && numberFormat !== "latin" ? "۰" : "0")}:{number(0).padStart(2, fa && numberFormat !== "latin" ? "۰" : "0")} · Asia/Tehran</bdi> — {t("تا لحظهٔ شروع", "until Start")}</p>}
        <p className="live-crawl-hint">{t("پیام‌های تکراری بدون تغییر، دوباره پردازش نمی‌شوند. با بستن این صفحه، دریافت ادامه دارد.", "Unchanged messages are skipped. Collection continues after you close this page.")}</p>
        <div className="live-crawl-actions">
          <button className="live-primary" type="submit" disabled={busy || !readable || !validDate(startDate) || startDate > tehranToday()}>{busy && <LoaderCircle size={16} className="live-spin" />}{t("شروع دریافت", "Start crawl")}</button>
          <button className="live-secondary" type="button" disabled={busy} onClick={() => setDialog(false)}>{t("بستن", "Close")}</button>
        </div>
      </form>
    </Dialog>}
  </section>;
}
