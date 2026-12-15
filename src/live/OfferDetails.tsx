import React, { useState } from "react";
import { ApiClient, ApiError } from "../api/client";
import { useResource } from "./useResource";

function SourceMessage({
  api,
  id,
  fa,
}: {
  api: ApiClient;
  id: string;
  fa: boolean;
}) {
  const message = useResource(() => api.offerMessage(id), [api, id]);
  const t = (a: string, b: string) => (fa ? a : b);
  const unavailable =
    message.error instanceof ApiError &&
    [404, 410].includes(message.error.status);
  return (
    <section
      className="live-source-message"
      aria-label={t("متن پیام", "Source message")}
    >
      <strong>{t("متن پیام", "Source message")}</strong>
      {message.loading && (
        <p role="status">{t("در حال دریافت…", "Loading…")}</p>
      )}
      {message.error && (
        <div
          className="live-source-message-error"
          role={unavailable ? "status" : "alert"}
        >
          <p>
            {message.error instanceof ApiError && message.error.status === 410
              ? t("پیام حذف شده است.", "Message deleted.")
              : unavailable
                ? t("متن پیام در دسترس نیست.", "Message unavailable.")
                : t(
                    "دریافت متن پیام ناموفق بود.",
                    "Couldn’t load the message.",
                  )}
          </p>
          {!unavailable && (
            <button
              className="live-secondary"
              onClick={() => void message.refresh()}
            >
              {t("تلاش مجدد", "Retry")}
            </button>
          )}
        </div>
      )}
      {message.value && (
        <>
          {message.value.data.edited_at && (
            <small className="live-muted">{t("ویرایش‌شده", "Edited")}</small>
          )}
          <p className="live-source-message-text" dir="auto">
            {message.value.data.text ||
              t("پیام بدون متن", "No text in this message")}
          </p>
          {message.value.data.original_text && (
            <details className="live-original-revision">
              <summary>{t("نسخهٔ اولیه", "First captured version")}</summary>
              <p className="live-source-message-text" dir="auto">
                {message.value.data.original_text}
              </p>
            </details>
          )}
        </>
      )}
    </section>
  );
}

export function OfferDetails({
  api,
  id,
  fa,
  children,
}: {
  api: ApiClient;
  id: string;
  fa: boolean;
  children: React.ReactNode;
}) {
  const [open, setOpen] = useState(false);
  return (
    <details onToggle={(event) => setOpen(event.currentTarget.open)}>
      <summary>{fa ? "جزئیات" : "Details"}</summary>
      {open && <SourceMessage api={api} id={id} fa={fa} />}
      {children}
    </details>
  );
}
