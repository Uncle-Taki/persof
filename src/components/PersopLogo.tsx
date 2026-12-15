import React from "react";
import "./PersopLogo.css";

/** The selected continuous-line mirrored-P mark; direction never mirrors branding. */
export function PersopLogo({
  className = "",
  showWordmark = true,
}: {
  className?: string;
  showWordmark?: boolean;
}) {
  return (
    <span
      className={`persop-logo ${className}`}
      dir="ltr"
      role="img"
      aria-label="persop"
    >
      <svg
        className="persop-logo__mark"
        viewBox="0 0 630 476"
        aria-hidden="true"
        focusable="false"
      >
        <use href="/brand/persop-mark.svg#mark" />
      </svg>
      {showWordmark && (
        <span className="persop-logo__wordmark" aria-hidden="true">
          persop
        </span>
      )}
    </span>
  );
}
