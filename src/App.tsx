import React, { lazy, Suspense } from "react";
const DemoApp = lazy(() => import("./DemoApp"));
import { LiveApp } from "./live/LiveApp";
import { ThemeProvider } from "./theme/ThemeContext";

// Demo fixtures never become an implicit fallback for a failing live API.
export default function App() {
  return (
    <ThemeProvider>
      {new URLSearchParams(window.location.search).get("mode") === "demo" ? (
        <>
          <a className="demo-return" href={window.location.pathname}>
            <span lang="fa" dir="rtl">خروج از پیش‌نمایش</span>
            {" / "}
            <span lang="en" dir="ltr">Open live workspace</span>
          </a>
          <Suspense fallback={<p role="status">در حال بارگذاری پیش‌نمایش…</p>}>
            <DemoApp />
          </Suspense>
        </>
      ) : (
        <LiveApp />
      )}
    </ThemeProvider>
  );
}
