import React, { useEffect, useRef } from "react";
import {
  X,
  Layers,
  CheckCircle2,
  AlertTriangle,
  ExternalLink,
  ShieldCheck,
  Activity,
} from "lucide-react";
import type { ScoredOffer } from "../api/client";
import {
  priceBases,
  conditions,
  sourceTypes,
  categories,
} from "./translations";

interface Props {
  offers: ScoredOffer[];
  fa: boolean;
  numberFormat?: "locale" | "latin";
  onClose: () => void;
}

export function ComparisonModal({
  offers,
  fa,
  numberFormat = "locale",
  onClose,
}: Props) {
  const t = (a: string, b: string) => (fa ? a : b);

  const dialogRef = useRef<HTMLDialogElement>(null);
  const isOpen = offers.length > 0;
  useEffect(() => {
    const dialog = dialogRef.current;
    if (!isOpen || !dialog) return;
    const previousFocus =
      document.activeElement instanceof HTMLElement
        ? document.activeElement
        : null;
    const previousOverflow = document.body.style.overflow;
    dialog.showModal();
    document.body.style.overflow = "hidden";
    return () => {
      dialog.close();
      document.body.style.overflow = previousOverflow;
      previousFocus?.focus();
    };
  }, [isOpen]);

  if (!offers.length) return null;

  const product = offers[0].offer.product;
  const productName =
    product?.name ||
    offers[0].offer.brand ||
    t("کالای انتخابی", "Selected product");

  // Determine price-basis compatibility
  const bases = Array.from(
    new Set(offers.map((o) => o.offer.price_basis || "unknown")),
  );
  const hasMultipleBases = bases.length > 1;
  const hasUnknownBasis = bases.includes("unknown");

  // Helper to format numbers with Persian or English digits
  const formatNum = (n: number | string | null | undefined) => {
    if (n == null || n === "") return t("نامشخص", "Unknown");
    const num = Number(n);
    if (isNaN(num)) return String(n);
    return num.toLocaleString(
      fa && numberFormat !== "latin" ? "fa-IR" : "en-US",
    );
  };

  const formatDate = (iso?: string | null) => {
    if (!iso) return t("نامشخص در آگهی", "Not specified in listing");
    try {
      const d = new Date(iso);
      return fa
        ? new Intl.DateTimeFormat("fa-IR", {
            dateStyle: "medium",
            ...(numberFormat === "latin" ? { numberingSystem: "latn" } : {}),
          }).format(d)
        : new Intl.DateTimeFormat("en-US", { dateStyle: "medium" }).format(d);
    } catch {
      return iso;
    }
  };

  // Helper to calculate normalized price per piece if possible
  const getNormalizedUnitPrice = (offer: ScoredOffer["offer"]) => {
    if (offer.price_amount == null) return null;
    const basis = offer.price_basis || "unknown";
    const packSize = offer.pack_size;
    if (basis === "unit") {
      return offer.price_amount;
    }
    if (
      (basis === "box" || basis === "pack" || basis === "carton") &&
      packSize != null &&
      packSize > 0
    ) {
      return offer.price_amount / packSize;
    }
    return null;
  };

  return (
    <dialog
      ref={dialogRef}
      className="live-comparison-backdrop"
      onCancel={(event) => {
        event.preventDefault();
        onClose();
      }}
      onClick={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
      aria-modal="true"
      aria-labelledby="comparison-title"
    >
      <div
        className="live-comparison-modal"
        dir={fa ? "rtl" : "ltr"}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="live-comparison-header">
          <h2 id="comparison-title">
            <Layers size={20} />
            <span>
              {t("مقایسه", "Side-by-side offer comparison")}:{" "}
              <bdi>{productName}</bdi>
            </span>
          </h2>
          <button
            type="button"
            className="live-icon"
            aria-label={t("بستن مقایسه", "Close comparison")}
            onClick={onClose}
          >
            <X size={20} />
          </button>
        </div>

        <div className="live-comparison-content">
          {hasMultipleBases && (
            <div className="live-price-basis-warning">
              <AlertTriangle
                size={16}
                style={{
                  display: "inline",
                  verticalAlign: "middle",
                  marginInlineEnd: 6,
                }}
              />
              <strong>
                {t("واحد قیمت‌ها متفاوت است.", "Price basis variance warning:")}
              </strong>{" "}
              {t(
                "قیمت هر واحد را بررسی کنید. محاسبهٔ آن به تعداد هر بسته نیاز دارد.",
                "Offers use different price bases. A per-unit estimate is available only when the listing specifies its pack size.",
              )}
            </div>
          )}

          {hasUnknownBasis && (
            <div
              className="live-price-basis-warning"
              style={{
                background: "#fff2f0",
                borderColor: "#f6cfc9",
                color: "#8d3730",
              }}
            >
              <AlertTriangle
                size={16}
                style={{
                  display: "inline",
                  verticalAlign: "middle",
                  marginInlineEnd: 6,
                }}
              />
              {t(
                "واحد قیمت مشخص نیست. تعداد و بسته‌بندی را از فروشنده بپرسید.",
                "Some price bases are unknown. Confirm the quantity and packaging with the seller before comparing prices.",
              )}
            </div>
          )}

          <div
            className="live-comparison-table-wrapper"
            style={{ marginTop: 14 }}
          >
            <table className="live-comparison-table">
              <thead>
                <tr>
                  <th scope="col">{t("مشخصات", "Comparison criteria")}</th>
                  {offers.map((row, idx) => (
                    <th scope="col" key={row.offer.id}>
                      <div
                        style={{
                          display: "flex",
                          justifyContent: "space-between",
                          alignItems: "center",
                        }}
                      >
                        <span>
                          {t(
                            `پیشنهاد ${formatNum(idx + 1)}`,
                            `Offer ${idx + 1}`,
                          )}
                        </span>
                        <span
                          className="live-pill"
                          style={{
                            background: "var(--mint-soft)",
                            color: "var(--action)",
                          }}
                        >
                          {formatNum(
                            Math.round(row.score_breakdown.final_score),
                          )}
                          /{formatNum(100)}
                        </span>
                      </div>
                      <small
                        style={{
                          fontWeight: 400,
                          color: "var(--muted)",
                          display: "block",
                          marginTop: 4,
                        }}
                      >
                        {row.offer.brand || productName}
                      </small>
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {/* 1. Verified Catalog Specifications */}
                <tr>
                  <th scope="row">
                    {t("دسته‌بندی و مشخصات کاتالوگ", "Catalog & specs")}
                  </th>
                  {offers.map((row, idx) => (
                    <td
                      key={row.offer.id}
                      data-label={t(
                        `پیشنهاد ${formatNum(idx + 1)}`,
                        `Offer ${idx + 1}`,
                      )}
                    >
                      <strong>
                        {categories[row.offer.product?.category || ""]?.[
                          fa ? 0 : 1
                        ] ||
                          row.offer.product?.category ||
                          t("عمومی", "General")}
                      </strong>
                      <br />
                      {row.offer.product?.unit && (
                        <span>
                          {t("واحد پایه:", "Base unit:")}{" "}
                          {row.offer.product.unit}
                        </span>
                      )}
                      <br />
                      <span className="live-comparison-badge-verified">
                        <CheckCircle2
                          size={11}
                          style={{
                            display: "inline",
                            verticalAlign: "middle",
                            marginInlineEnd: 3,
                          }}
                        />
                        {row.offer.product
                          ? t("ثبت‌شده در کاتالوگ", "Listed in catalog")
                          : t(
                              "با کاتالوگ تطبیق ندارد",
                              "Not matched to catalog",
                            )}
                      </span>
                    </td>
                  ))}
                </tr>

                {/* 2. Price and Packaging Basis */}
                <tr>
                  <th scope="row">
                    {t("قیمت و مبنای بسته‌بندی", "Price & packaging basis")}
                  </th>
                  {offers.map((row, idx) => {
                    const unitPrice = getNormalizedUnitPrice(row.offer);
                    const basisKey = row.offer.price_basis || "unknown";
                    const basisLabel =
                      priceBases[basisKey]?.[fa ? 0 : 1] || basisKey;
                    return (
                      <td
                        key={row.offer.id}
                        data-label={t(
                          `پیشنهاد ${formatNum(idx + 1)}`,
                          `Offer ${idx + 1}`,
                        )}
                      >
                        <div
                          style={{
                            fontSize: 14,
                            fontWeight: 700,
                            color: "var(--action)",
                          }}
                        >
                          {row.offer.price_amount != null
                            ? `${formatNum(row.offer.price_amount)} ${row.offer.price_currency === "IRR_RIAL" ? t("ریال", "Rial") : t("تومان", "Toman")}`
                            : t("قیمت اعلام نشده", "Price not provided")}
                        </div>
                        <span
                          className="live-price-basis"
                          style={{ display: "inline-block", marginTop: 4 }}
                        >
                          ({basisLabel})
                        </span>
                        {unitPrice != null &&
                          unitPrice !== row.offer.price_amount && (
                            <div
                              style={{
                                fontSize: 11,
                                color: "var(--action)",
                                marginTop: 4,
                              }}
                            >
                              {t("قیمت تقریبی هر واحد:", "Estimated per unit:")}{" "}
                              {formatNum(unitPrice)}{" "}
                              {row.offer.price_currency === "IRR_RIAL"
                                ? t("ریال", "Rial")
                                : t("تومان", "Toman")}
                            </div>
                          )}
                        <br />
                        <span className="live-comparison-badge-claim">
                          {t("ادعای فروشنده", "Seller claim")}
                        </span>
                      </td>
                    );
                  })}
                </tr>

                {/* 3. Available Quantity and Min Order */}
                <tr>
                  <th scope="row">
                    {t(
                      "تعداد اعلام‌شده و اندازهٔ بسته",
                      "Listed quantity & pack size",
                    )}
                  </th>
                  {offers.map((row, idx) => (
                    <td
                      key={row.offer.id}
                      data-label={t(
                        `پیشنهاد ${formatNum(idx + 1)}`,
                        `Offer ${idx + 1}`,
                      )}
                    >
                      <div>
                        {t("تعداد اعلام‌شده:", "Listed quantity:")}{" "}
                        <strong>{formatNum(row.offer.quantity)}</strong>{" "}
                        {row.offer.product?.unit || t("واحد", "units")}
                      </div>
                      <div style={{ marginTop: 4, color: "var(--muted)" }}>
                        {t("تعداد در هر بسته:", "Pack size:")}{" "}
                        {row.offer.pack_size
                          ? `${formatNum(row.offer.pack_size)} ${t("عدد", "units")}`
                          : t("نامشخص", "Unspecified")}
                      </div>
                    </td>
                  ))}
                </tr>

                {/* 4. Manufacturer, Brand & Model */}
                <tr>
                  <th scope="row">
                    {t("سازنده، برند و مدل", "Manufacturer, brand & model")}
                  </th>
                  {offers.map((row, idx) => (
                    <td
                      key={row.offer.id}
                      data-label={t(
                        `پیشنهاد ${formatNum(idx + 1)}`,
                        `Offer ${idx + 1}`,
                      )}
                    >
                      <div>
                        <strong>
                          {row.offer.brand || t("نامشخص", "Unknown")}
                        </strong>
                      </div>
                      {row.offer.manufacturer && (
                        <div>{row.offer.manufacturer}</div>
                      )}
                      {row.offer.model && (
                        <div
                          dir="ltr"
                          style={{ fontSize: 11, color: "var(--muted)" }}
                        >
                          {row.offer.model}
                        </div>
                      )}
                      <span className="live-comparison-badge-claim">
                        {row.offer.branded_known
                          ? row.offer.branded
                            ? t(
                                "برنددار، به گفتهٔ فروشنده",
                                "Branded, according to seller",
                              )
                            : t(
                                "بدون برند، به گفتهٔ فروشنده",
                                "Unbranded, according to seller",
                              )
                          : t(
                              "وضعیت برند اعلام نشده",
                              "Brand status not provided",
                            )}
                      </span>
                    </td>
                  ))}
                </tr>

                {/* 5. Condition & Expiration */}
                <tr>
                  <th scope="row">
                    {t("وضعیت کالا و انقضا", "Condition & expiry")}
                  </th>
                  {offers.map((row, idx) => (
                    <td
                      key={row.offer.id}
                      data-label={t(
                        `پیشنهاد ${formatNum(idx + 1)}`,
                        `Offer ${idx + 1}`,
                      )}
                    >
                      <div>
                        {t("وضعیت:", "Condition:")}{" "}
                        <strong>
                          {conditions[row.offer.condition]?.[fa ? 0 : 1] ||
                            row.offer.condition}
                        </strong>
                      </div>
                      <div style={{ marginTop: 4 }}>
                        {t("انقضا:", "Expiry:")}{" "}
                        {formatDate(
                          (row.offer as { expiration_date?: string })
                            .expiration_date,
                        )}
                      </div>
                    </td>
                  ))}
                </tr>

                {/* 6. Location */}
                <tr>
                  <th scope="row">
                    {t("موقعیت و شهر فروشنده", "Seller location")}
                  </th>
                  {offers.map((row, idx) => (
                    <td
                      key={row.offer.id}
                      data-label={t(
                        `پیشنهاد ${formatNum(idx + 1)}`,
                        `Offer ${idx + 1}`,
                      )}
                    >
                      <strong>
                        {row.offer.seller_city ||
                          t("شهر نامشخص", "City unspecified")}
                      </strong>
                      {row.offer.seller_area && (
                        <span> · {row.offer.seller_area}</span>
                      )}
                    </td>
                  ))}
                </tr>

                {/* 7. Provenance & Telegram Source */}
                <tr>
                  <th scope="row">{t("منبع آگهی", "Source provenance")}</th>
                  {offers.map((row, idx) => {
                    const source = row.offer.source;
                    const typeLabel = source?.source_type
                      ? sourceTypes[source.source_type]?.[fa ? 0 : 1] ||
                        source.source_type
                      : t("نوع منبع نامشخص", "Source type unknown");
                    const isPublic =
                      source?.access_type === "public" && source?.username;
                    const telegramLink =
                      isPublic && row.offer.source_message_id
                        ? `https://t.me/${source.username}/${row.offer.source_message_id.split("_").pop()}`
                        : null;
                    return (
                      <td
                        key={row.offer.id}
                        data-label={t(
                          `پیشنهاد ${formatNum(idx + 1)}`,
                          `Offer ${idx + 1}`,
                        )}
                      >
                        <strong>
                          {source?.title ||
                            t(
                              "منبع تلگرام ثبت‌شده",
                              "Registered Telegram source",
                            )}
                        </strong>
                        <div style={{ marginTop: 2 }}>
                          <span
                            className="live-pill"
                            style={{ fontSize: 10, padding: "1px 6px" }}
                          >
                            {typeLabel}
                          </span>
                        </div>
                        <div
                          style={{
                            marginTop: 4,
                            fontSize: 11,
                            color: "var(--muted)",
                          }}
                        >
                          {formatDate(
                            row.offer.source_published_at ||
                              row.offer.created_at,
                          )}
                        </div>
                        {telegramLink ? (
                          <a
                            href={telegramLink}
                            target="_blank"
                            rel="noopener noreferrer"
                            style={{
                              display: "inline-flex",
                              alignItems: "center",
                              gap: 4,
                              marginTop: 6,
                              fontSize: 11,
                              color: "var(--action)",
                            }}
                          >
                            <ExternalLink size={12} />
                            {t("مشاهده در تلگرام", "Open in Telegram")}
                          </a>
                        ) : (
                          <div
                            style={{
                              marginTop: 6,
                              fontSize: 10,
                              color: "var(--muted)",
                            }}
                          >
                            {t(
                              "پیوند عمومی آگهی در دسترس نیست",
                              "Public listing link unavailable",
                            )}
                          </div>
                        )}
                      </td>
                    );
                  })}
                </tr>

                {/* 8. Rationale Breakdown */}
                <tr>
                  <th scope="row">
                    {t(
                      "دلیل امتیاز و اطمینان استخراج",
                      "Score rationale & extraction confidence",
                    )}
                  </th>
                  {offers.map((row, idx) => (
                    <td
                      key={row.offer.id}
                      data-label={t(
                        `پیشنهاد ${formatNum(idx + 1)}`,
                        `Offer ${idx + 1}`,
                      )}
                    >
                      <div
                        style={{
                          fontSize: 11,
                          lineHeight: 1.5,
                          color: "var(--ink)",
                        }}
                      >
                        {row.score_breakdown.explanation}
                      </div>
                      <div
                        style={{
                          marginTop: 6,
                          fontSize: 11,
                          color: "var(--muted)",
                        }}
                      >
                        {t(
                          "اطمینان استخراج قیمت:",
                          "Price extraction confidence:",
                        )}{" "}
                        {row.offer.price_confidence != null
                          ? `${formatNum((row.offer.price_confidence * 100).toFixed(0))}${fa ? "٪" : "%"}`
                          : t("نامشخص", "Unknown")}
                      </div>
                    </td>
                  ))}
                </tr>
              </tbody>
            </table>
          </div>
        </div>
      </div>
    </dialog>
  );
}
