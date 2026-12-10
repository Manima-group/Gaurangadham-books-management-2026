"use client";

import { useEffect } from "react";
import { usePathname } from "next/navigation";

/** Pages where a Darshan Sevak may still act on their own things: password, notifications, the welcome tour. */
const SELF_PAGES = ["/account", "/notifications", "/welcome"];

/**
 * Screen lock for a Darshan Sevak (view only). The real lock is on the server (every save is refused);
 * this greys out every control inside a form that saves, so nobody is tempted to try.
 * Filters and search (GET forms), links and tabs keep working.
 */
export function ReadOnlyGuard() {
  const path = usePathname();
  useEffect(() => {
    if (SELF_PAGES.some((p) => path === p || path.startsWith(p + "/"))) return;
    // A filter / search form is GET with a real page address (or role="search"). Every other form saves something.
    // Read attributes, not f.method / f.action: a field named "method" or "action" (e.g. cash/UPI) hides those properties.
    const isFilter = (f: HTMLFormElement) => {
      const a = f.getAttribute("action");
      const m = (f.getAttribute("method") ?? "get").toLowerCase();
      return m === "get" && ((a != null && a !== "" && !a.startsWith("javascript:")) || f.getAttribute("role") === "search");
    };
    const saves = (f: HTMLFormElement) => !isFilter(f) && !f.closest("[data-allow-ro]");
    const lock = () => {
      document.querySelectorAll("main form").forEach((node) => {
        const f = node as HTMLFormElement;
        if (!saves(f)) return;
        f.setAttribute("data-ro-form", "");
        f.querySelectorAll<HTMLButtonElement | HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>("button, input, select, textarea").forEach((el) => {
          if (el instanceof HTMLInputElement && el.type === "hidden") return;
          if (!el.disabled) el.disabled = true;
          if (!el.hasAttribute("data-ro")) {
            el.setAttribute("data-ro", "");
            el.setAttribute("title", "View only access");
          }
        });
      });
    };
    lock();
    const mo = new MutationObserver(() => lock());
    mo.observe(document.body, { subtree: true, childList: true, attributes: true, attributeFilter: ["disabled"] });
    // Backstop: a save that slips through is stopped before it leaves the browser.
    const stop = (e: Event) => {
      const f = e.target as HTMLFormElement;
      if (f instanceof HTMLFormElement && f.closest("main") && saves(f)) {
        e.preventDefault();
        e.stopImmediatePropagation();
      }
    };
    document.addEventListener("submit", stop, true);
    return () => {
      mo.disconnect();
      document.removeEventListener("submit", stop, true);
    };
  }, [path]);
  return null;
}

/** Gold strip under the header: who they are and until when. */
export function ReadOnlyBanner({ until, level }: { until: string | null; level: string }) {
  return (
    <div role="status" className="border-b border-amber-200 bg-gradient-to-r from-amber-50 via-yellow-50 to-amber-50 px-4 py-2 text-center text-sm text-amber-900" data-testid="ro-banner">
      👁 <b>Darshan Sevak — view only</b> <span className="whitespace-nowrap" data-testid="ro-level">({level})</span>. You can look; nothing can be changed.
      {until && <span className="ml-1 whitespace-nowrap">Access until <b>{until}</b>.</span>}
    </div>
  );
}
