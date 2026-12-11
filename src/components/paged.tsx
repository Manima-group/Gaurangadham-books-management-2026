"use client";

import { Children, useEffect, useMemo, useRef, useState, type ReactNode } from "react";

/**
 * Long lists and tables, shown a page at a time with a pager underneath, so the page stays short
 * without trapping the scroll wheel or a finger inside a box. Only where a list must stay long
 * (height="md"/"lg") does it get a fixed-height panel, and only on desktop. Only the display changes; every row is still on the
 * page's data, so search, links and buttons in a row work exactly as before.
 */
const SIZES = [10, 25, 50, 100];

function usePages(children: ReactNode, pageSize: number, resetOn?: unknown) {
  const rows = useMemo(() => Children.toArray(children), [children]);
  const [size, setSize] = useState(pageSize);
  const [page, setPage] = useState(0);
  // A new search starts again from page 1.
  useEffect(() => {
    setPage(0);
  }, [resetOn]);
  const pages = Math.max(1, Math.ceil(rows.length / size));
  // If the list shrinks (filter, delete), never sit on an empty page.
  useEffect(() => {
    if (page > pages - 1) setPage(pages - 1);
  }, [page, pages]);
  const p = Math.min(page, pages - 1);
  return { initial: pageSize, rows, total: rows.length, size, setSize, page: p, setPage, pages, slice: rows.slice(p * size, p * size + size) };
}

type Common = {
  children: ReactNode;
  /** Rows per page. */
  pageSize?: number;
  /** What a row is, for "Showing 1–10 of 72 people". */
  label?: string;
  /** Desktop-only inner scroll: sm ≈ 380px, md ≈ 560px, lg ≈ 680px. Default none: pages only. */
  height?: "sm" | "md" | "lg" | "none";
  testId?: string;
  /** When this changes (e.g. the search text), go back to page 1. */
  resetOn?: unknown;
};

const panelClass = (h: Common["height"]) => (h === "none" ? "" : `scroll-panel ${h === "sm" ? "scroll-panel-sm" : h === "lg" ? "scroll-panel-lg" : ""}`);

/** A paged list: <Paged as="ul" className="divide-y …">{items.map(…<li/>)}</Paged> */
export function Paged({ as = "div", className = "", pageSize = 10, label = "items", height = "none", testId, resetOn, children }: Common & { as?: "div" | "ul" | "ol"; className?: string }) {
  const s = usePages(children, pageSize, resetOn);
  const box = useRef<HTMLDivElement>(null);
  const Tag = as;
  // "md:hidden" / "hidden md:block" on a list must hide its pager too: otherwise a desktop page shows
  // the phone list's pager (which turns pages of a hidden list) next to the table's own pager.
  const vis = /^(?:(?:sm|md|lg|xl):)?(?:hidden|block)$/;
  const outer = className.split(/\s+/).filter((c) => vis.test(c)).join(" ");
  const inner = className.split(/\s+/).filter((c) => c && !vis.test(c)).join(" ");
  return (
    <div className={outer || undefined}>
      <div ref={box} className={height === "none" ? "" : `${panelClass(height)} -mx-1 px-1`}>
        <Tag className={inner} data-testid={testId}>{s.slice}</Tag>
      </div>
      <Pager {...s} label={label} box={box} />
    </div>
  );
}

/** A paged table: the <thead> row stays put while the body scrolls. */
export function PagedTable({
  head,
  foot,
  tableClass = "data-table",
  headClass,
  bodyClass,
  pageSize = 15,
  label = "rows",
  height = "none",
  testId,
  children,
}: Common & { head: ReactNode; foot?: ReactNode; tableClass?: string; headClass?: string; bodyClass?: string }) {
  const s = usePages(children, pageSize);
  const box = useRef<HTMLDivElement>(null);
  return (
    <div>
      <div ref={box} className={`${panelClass(height)} ${height === "none" ? "overflow-x-auto" : ""}`}>
        <table className={tableClass} data-testid={testId}>
          <thead className={headClass}>{head}</thead>
          <tbody className={bodyClass}>{s.slice}</tbody>
          {foot && <tfoot>{foot}</tfoot>}
        </table>
      </div>
      <Pager {...s} label={label} box={box} />
    </div>
  );
}

function Pager({
  initial,
  total,
  size,
  setSize,
  page,
  setPage,
  pages,
  label,
  box,
}: {
  initial: number;
  total: number;
  size: number;
  setSize: (n: number) => void;
  page: number;
  setPage: (n: number) => void;
  pages: number;
  label: string;
  box: React.RefObject<HTMLDivElement | null>;
}) {
  if (total <= initial) return null;
  const go = (n: number) => {
    setPage(n);
    box.current?.scrollTo({ top: 0 });
    // Bring the list's top back into view if the panel is above the fold.
    const top = box.current?.getBoundingClientRect().top ?? 0;
    if (top < 64) box.current?.scrollIntoView({ block: "start", behavior: "smooth" });
  };
  const from = page * size + 1;
  const to = Math.min(total, from + size - 1);
  const nums = pageList(page, pages);
  const btn =
    "inline-flex h-9 min-w-9 cursor-pointer items-center justify-center rounded-lg px-2 text-sm font-semibold transition focus:outline-none focus-visible:ring-4 focus-visible:ring-brand-100 disabled:cursor-not-allowed disabled:opacity-40";
  return (
    <nav aria-label={`Pages of ${label}`} className="mt-3 flex flex-wrap items-center justify-between gap-x-4 gap-y-2 border-t border-stone-100 pt-3 text-sm" data-testid="pager">
      <div className="flex items-center gap-3 text-ink-500">
        <p>
          <span className="font-semibold text-ink-800">{from}–{to}</span> of <span className="font-semibold text-ink-800">{total.toLocaleString("en-IN")}</span> {label}
        </p>
        <label className="hidden items-center gap-1.5 sm:flex">
          <span className="sr-only">Rows per page</span>
          <select
            value={size}
            onChange={(e) => {
              setSize(Number(e.target.value));
              setPage(0);
              box.current?.scrollTo({ top: 0 });
            }}
            className="h-8 cursor-pointer rounded-lg border border-stone-200 bg-white px-1.5 text-xs font-semibold text-ink-700 hover:border-stone-300 focus:outline-none focus-visible:ring-4 focus-visible:ring-brand-100"
          >
            {SIZES.map((n) => (
              <option key={n} value={n}>{n} per page</option>
            ))}
          </select>
        </label>
      </div>
      <div className="flex items-center gap-0.5">
        <button type="button" className={`${btn} text-ink-600 hover:bg-stone-100 active:bg-stone-200`} onClick={() => go(page - 1)} disabled={page === 0} aria-label="Previous page">
          ‹
        </button>
        {nums.map((n, i) =>
          n === -1 ? (
            <span key={`e${i}`} aria-hidden className="px-1 text-ink-400">…</span>
          ) : (
            <button
              key={n}
              type="button"
              onClick={() => go(n)}
              aria-current={n === page ? "page" : undefined}
              aria-label={`Page ${n + 1}`}
              className={`${btn} ${n === page ? "bg-ink-900 text-white shadow-sm" : "text-ink-700 hover:bg-stone-100 active:bg-stone-200"}`}
            >
              {n + 1}
            </button>
          ),
        )}
        <button type="button" className={`${btn} text-ink-600 hover:bg-stone-100 active:bg-stone-200`} onClick={() => go(page + 1)} disabled={page >= pages - 1} aria-label="Next page">
          ›
        </button>
      </div>
    </nav>
  );
}

/** 1 … 4 5 6 … 12 — at most 7 slots, so it fits on a phone. */
function pageList(page: number, pages: number): number[] {
  if (pages <= 7) return Array.from({ length: pages }, (_, i) => i);
  const set = new Set([0, pages - 1, page, page - 1, page + 1]);
  if (page <= 2) [1, 2, 3].forEach((n) => set.add(n));
  if (page >= pages - 3) [pages - 4, pages - 3, pages - 2].forEach((n) => set.add(n));
  const sorted = [...set].filter((n) => n >= 0 && n < pages).sort((a, b) => a - b);
  const out: number[] = [];
  sorted.forEach((n, i) => {
    if (i && n - sorted[i - 1] > 1) out.push(-1);
    out.push(n);
  });
  return out;
}
