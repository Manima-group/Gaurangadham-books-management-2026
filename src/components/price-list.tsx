"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { inr, fmtDate } from "@/lib/format";
import { groupMatches, hitLang, langLabel, type LangKey, type PriceGroup, type PriceItem, type PriceList } from "@/lib/price-list-shared";
import { BookCover } from "./ui";

/**
 * ₹ Book prices: one button in the top bar on every page (and a small card on Home) opens a
 * searchable list of every book's price, with names in English, Telugu and Hindi.
 * Right-side drawer on desktop, bottom sheet on phones. The list is loaded once when first opened.
 */

let cache: PriceList | null = null;
let inflight: Promise<PriceList> | null = null;

function loadPrices(force = false): Promise<PriceList> {
  if (cache && !force) return Promise.resolve(cache);
  if (inflight && !force) return inflight;
  inflight = fetch("/api/books/prices", { cache: "no-store" })
    .then(async (r) => {
      if (!r.ok) throw new Error((await r.json().catch(() => null))?.error ?? "Could not load the prices.");
      return (await r.json()) as PriceList;
    })
    .then((d) => (cache = d))
    .finally(() => (inflight = null));
  return inflight;
}

function usePrices(active: boolean) {
  const [data, setData] = useState<PriceList | null>(cache);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    if (!active) return;
    let live = true;
    setError(null);
    // Show what we have at once, then refresh quietly so a price changed today shows up.
    loadPrices(!!cache).then((d) => live && setData(d)).catch((e: Error) => live && !cache && setError(e.message));
    return () => { live = false; };
  }, [active]);
  return { data, error, retry: () => { setError(null); loadPrices(true).then(setData).catch((e: Error) => setError(e.message)); } };
}

const Ctx = createContext<{ open: (q?: string) => void } | null>(null);

/** Holds the panel. Put once around the app shell; buttons anywhere inside open it. */
export function PricesHost({ children }: { children: ReactNode }) {
  const [state, setState] = useState<{ open: boolean; q: string }>({ open: false, q: "" });
  const open = useCallback((q = "") => setState({ open: true, q }), []);
  return (
    <Ctx.Provider value={{ open }}>
      {children}
      {state.open && <PricePanel initialQ={state.q} onClose={() => setState({ open: false, q: "" })} />}
    </Ctx.Provider>
  );
}

function useOpen() {
  return useContext(Ctx)?.open ?? (() => {});
}

/** Top-bar button: "₹ Book prices" on desktop, "₹ Prices" on phones. */
export function PricesButton() {
  const open = useOpen();
  return (
    <button
      type="button"
      onClick={() => open()}
      onPointerEnter={() => { loadPrices().catch(() => {}); }}
      className="inline-flex h-11 shrink-0 flex-col items-center justify-center rounded-xl border border-brand-200 bg-brand-50 px-1.5 text-brand-700 shadow-sm transition hover:border-brand-300 hover:bg-brand-100 active:scale-95 sm:flex-row sm:gap-1.5 sm:px-3"
      aria-label="Book prices"
      data-testid="prices-button"
    >
      <span aria-hidden className="grid h-5 w-5 place-items-center rounded-md bg-brand-600 text-[12px] font-extrabold leading-none text-white sm:h-6 sm:w-6 sm:rounded-lg sm:text-[13px]">₹</span>
      <span className="text-[10px] font-bold leading-tight sm:text-sm"><span className="hidden sm:inline">Book </span>Prices</span>
    </button>
  );
}

const CHIPS: { k: LangKey | "all"; label: string }[] = [
  { k: "all", label: "All" },
  { k: "en", label: "English" },
  { k: "te", label: "తెలుగు" },
  { k: "hi", label: "हिंदी" },
];

function visibleItems(g: PriceGroup, lang: LangKey | "all") {
  return lang === "all" ? g.items : g.items.filter((i) => i.lang === lang || i.lang === "other");
}

function PriceChip({ item, hit }: { item: PriceItem; hit: boolean }) {
  if (item.dham != null && item.dham !== item.official) {
    return (
      <div className="min-w-[5.5rem] rounded-xl border border-emerald-200 bg-emerald-50 px-2.5 py-1.5 text-center" data-testid="price-chip">
        <p className="text-[11px] font-semibold text-ink-500">{langLabel(item.language)}</p>
        <p className="font-display text-lg font-extrabold leading-tight tabular-nums text-emerald-800">{inr(item.dham)}</p>
        <p className="text-[10px] leading-tight text-ink-500">Official <span className="tabular-nums">{inr(item.official)}</span></p>
      </div>
    );
  }
  return (
    <div className={`min-w-[5.5rem] rounded-xl border px-2.5 py-1.5 text-center ${hit ? "border-brand-300 bg-brand-50 ring-2 ring-brand-400" : "border-stone-200 bg-stone-50"}`} data-testid="price-chip">
      <p className="text-[11px] font-semibold text-ink-500">{langLabel(item.language)}</p>
      <p className="font-display text-lg font-extrabold leading-tight tabular-nums text-ink-900">{inr(item.official)}</p>
    </div>
  );
}

function GroupRow({ g, lang, hit }: { g: PriceGroup; lang: LangKey | "all"; hit: LangKey | null }) {
  const items = visibleItems(g, lang);
  const native = [g.te, g.hi].filter(Boolean);
  return (
    <li className="flex gap-3 border-t border-stone-100 py-3 first:border-t-0" data-testid="price-row">
      <BookCover title={g.en} url={g.coverUrl} size={40} />
      <div className="min-w-0 flex-1">
        <p className="font-semibold leading-snug text-ink-900">
          {g.en}{" "}
          <span className={`whitespace-nowrap rounded-full px-1.5 py-0.5 align-middle text-[10px] font-semibold ${g.size === "big" ? "bg-violet-50 text-violet-700" : "bg-sky-50 text-sky-700"}`}>{g.size === "big" ? "Big" : "Small"}</span>
        </p>
        {native.length > 0 && (
          <p className="text-[13px] leading-snug text-ink-600">
            {g.te && <span lang="te">{g.te}</span>}
            {g.te && g.hi && <span className="text-stone-300"> · </span>}
            {g.hi && <span lang="hi">{g.hi}</span>}
          </p>
        )}
        <div className="mt-2 flex flex-wrap gap-1.5">
          {items.map((i) => <PriceChip key={i.bookId} item={i} hit={hit === i.lang} />)}
        </div>
      </div>
    </li>
  );
}

/** The list itself: search, language chips, rows. Used inside the panel and the Home card. */
function usePriceBody({ data, q, setQ, lang, setLang, limit, autoFocus }: {
  data: PriceList; q: string; setQ: (v: string) => void; lang: LangKey | "all"; setLang: (l: LangKey | "all") => void; limit?: number; autoFocus?: boolean;
}) {
  const shown = useMemo(() => data.groups.filter((g) => groupMatches(g, q) && visibleItems(g, lang).length > 0), [data, q, lang]);
  const hit = hitLang(shown[0] ?? data.groups[0], q);
  const list = limit ? shown.slice(0, limit) : shown;
  return { shown, list, hit, search: <SearchField q={q} setQ={setQ} autoFocus={autoFocus} />, chips: <Chips lang={lang} setLang={setLang} /> };
}

function SearchField({ q, setQ, autoFocus }: { q: string; setQ: (v: string) => void; autoFocus?: boolean }) {
  const ref = useRef<HTMLInputElement>(null);
  return (
    <div className="relative" role="search">
      <span aria-hidden className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-ink-400">🔍</span>
      <input
        ref={ref}
        type="search"
        enterKeyHint="search"
        autoComplete="off"
        autoFocus={autoFocus}
        value={q}
        onChange={(e) => setQ(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter") e.preventDefault();
          if (e.key === "Escape" && q) { e.preventDefault(); e.stopPropagation(); setQ(""); }
        }}
        placeholder="Search a book · పుస్తకం · पुस्तक"
        aria-label="Search a book"
        className="field-input pl-10 pr-11 [&::-webkit-search-cancel-button]:hidden"
        data-testid="prices-search"
      />
      {q && (
        <button type="button" onClick={() => { setQ(""); ref.current?.focus(); }} aria-label="Clear search"
          className="absolute right-1.5 top-1/2 flex h-9 w-9 -translate-y-1/2 items-center justify-center rounded-lg text-lg text-ink-400 hover:bg-stone-100 hover:text-ink-700 active:bg-stone-200">×</button>
      )}
    </div>
  );
}

function Chips({ lang, setLang }: { lang: LangKey | "all"; setLang: (l: LangKey | "all") => void }) {
  return (
    <div className="flex flex-wrap gap-1.5" role="group" aria-label="Language">
      {CHIPS.map((c) => (
        <button key={c.k} type="button" onClick={() => setLang(c.k)} aria-pressed={lang === c.k}
          className={`rounded-full px-3 py-1.5 text-sm font-semibold transition ${lang === c.k ? "sel-chip" : "bg-stone-100 text-ink-700 hover:bg-stone-200 active:bg-stone-300"}`}>
          {c.label}
        </button>
      ))}
    </div>
  );
}

function Loading({ error, retry }: { error: string | null; retry: () => void }) {
  if (error) {
    return (
      <div className="px-4 py-8 text-center text-sm text-ink-600">
        <p>{error}</p>
        <button type="button" onClick={retry} className="btn-secondary btn-sm mt-3">Try again</button>
      </div>
    );
  }
  return (
    <ul className="space-y-3 px-4 py-4" aria-busy>
      {[0, 1, 2, 3].map((i) => <li key={i} className="h-20 animate-pulse rounded-xl bg-stone-100" />)}
    </ul>
  );
}

function PricePanel({ initialQ, onClose }: { initialQ: string; onClose: () => void }) {
  const { data, error, retry } = usePrices(true);
  const [q, setQ] = useState(initialQ);
  const [lang, setLang] = useState<LangKey | "all">("all");
  const [mounted, setMounted] = useState(false);
  useEffect(() => {
    setMounted(true);
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    document.addEventListener("keydown", onKey);
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => { document.removeEventListener("keydown", onKey); document.body.style.overflow = prev; };
  }, [onClose]);
  if (!mounted) return null;
  return createPortal(
    <div className="fixed inset-0 z-[70]" role="dialog" aria-modal="true" aria-label="Book prices" data-testid="prices-panel">
      <button type="button" aria-label="Close book prices" onClick={onClose} className="absolute inset-0 cursor-default bg-navy-950/40 backdrop-blur-[1px]" />
      <div className="absolute inset-x-0 bottom-0 top-6 flex flex-col overflow-hidden rounded-t-3xl bg-white shadow-lift lg:inset-y-0 lg:left-auto lg:right-0 lg:top-0 lg:w-[540px] lg:rounded-none lg:rounded-l-3xl">
        <div aria-hidden className="mx-auto mt-2 h-1.5 w-12 shrink-0 rounded-full bg-stone-300 lg:hidden" />
        {data ? <PanelContent data={data} q={q} setQ={setQ} lang={lang} setLang={setLang} onClose={onClose} /> : (
          <>
            <PanelHead onClose={onClose} />
            <Loading error={error} retry={retry} />
          </>
        )}
      </div>
    </div>,
    document.body,
  );
}

function PanelHead({ onClose }: { onClose: () => void }) {
  return (
    <div className="flex items-center gap-2 px-4 pt-3">
      <span aria-hidden className="grid h-9 w-9 place-items-center rounded-xl bg-brand-600 font-extrabold text-white">₹</span>
      <div className="min-w-0 flex-1">
        <h2 className="font-display text-xl font-extrabold text-ink-900">Book prices</h2>
        <p className="text-xs text-ink-500"><span lang="te">పుస్తకాల ధరలు</span> · <span lang="hi">पुस्तकों के दाम</span></p>
      </div>
      <button type="button" onClick={onClose} aria-label="Close" className="grid h-11 w-11 place-items-center rounded-xl border border-stone-200 text-lg text-ink-600 hover:bg-stone-50 active:bg-stone-100" data-testid="prices-close">×</button>
    </div>
  );
}

function PanelContent({ data, q, setQ, lang, setLang, onClose }: { data: PriceList; q: string; setQ: (v: string) => void; lang: LangKey | "all"; setLang: (l: LangKey | "all") => void; onClose: () => void }) {
  const { shown, hit, search, chips } = usePriceBody({ data, q, setQ, lang, setLang, autoFocus: typeof window !== "undefined" && window.matchMedia("(min-width: 1024px)").matches });
  return (
    <>
      <div className="shrink-0 border-b border-stone-200 pb-3">
        <PanelHead onClose={onClose} />
        <div className="mt-3 space-y-3 px-4">
          {search}
          {chips}
          {q && <p className="text-xs text-ink-500" data-testid="prices-count">{shown.length} {shown.length === 1 ? "book" : "books"} found for “{q}”</p>}
          {data.dham ? (
            <div className="rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-2 text-[13px] leading-snug text-emerald-900" data-testid="prices-dham-note">
              <b>{data.dham.name} prices</b> are shown in green. Collect the green price from the buyer. The small “Official” price is what goes back to the Central Store.
            </div>
          ) : (
            <p className="text-[12px] text-ink-500">Official prices set by the Chakra Sevak{data.updatedAt ? ` · last changed ${fmtDate(data.updatedAt)}` : ""}</p>
          )}
        </div>
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-4">
        {shown.length === 0 ? (
          <div className="py-10 text-center text-sm text-ink-600" data-testid="prices-empty">
            <p>No book matches “{q}”.</p>
            <button type="button" onClick={() => { setQ(""); setLang("all"); }} className="mt-2 font-semibold text-brand-700 underline">Show all books</button>
          </div>
        ) : (
          <ul>{shown.map((g) => <GroupRow key={g.key} g={g} lang={lang} hit={hit} />)}</ul>
        )}
      </div>
      <p className="shrink-0 border-t border-stone-200 bg-stone-50 px-4 py-2.5 pb-[calc(0.625rem+env(safe-area-inset-bottom))] text-center text-xs text-ink-500">Prices are per copy. Past sales keep the price they were sold at.</p>
    </>
  );
}

/** Small card for Home: search box + first few books + "See all". */
export function HomePriceCard() {
  const open = useOpen();
  const { data, error, retry } = usePrices(true);
  const [q, setQ] = useState("");
  const [lang, setLang] = useState<LangKey | "all">("all");
  return (
    <section className="rounded-2xl border border-stone-200 bg-white p-4 shadow-card sm:p-5" data-testid="home-prices">
      <div className="mb-3 flex items-start gap-2">
        <span aria-hidden className="grid h-8 w-8 shrink-0 place-items-center rounded-lg bg-brand-600 font-extrabold text-white">₹</span>
        <div className="min-w-0">
          <h2 className="font-display text-lg font-bold text-ink-900">Book prices</h2>
          <p className="text-sm text-ink-500">Search any book in English, తెలుగు or हिंदी</p>
        </div>
      </div>
      {data ? <HomeBody data={data} q={q} setQ={setQ} lang={lang} setLang={setLang} onAll={() => open(q)} /> : <Loading error={error} retry={retry} />}
    </section>
  );
}

function HomeBody({ data, q, setQ, lang, setLang, onAll }: { data: PriceList; q: string; setQ: (v: string) => void; lang: LangKey | "all"; setLang: (l: LangKey | "all") => void; onAll: () => void }) {
  const { shown, list, hit, search } = usePriceBody({ data, q, setQ, lang, setLang, limit: 3 });
  return (
    <>
      {search}
      {data.dham && <p className="mt-2 text-xs font-medium text-emerald-800">Green = {data.dham.name} price (collect this). Small “Official” = goes back to the Central Store.</p>}
      {list.length === 0 ? (
        <p className="py-4 text-center text-sm text-ink-600">No book matches “{q}”.</p>
      ) : (
        <ul className="mt-1">{list.map((g) => <GroupRow key={g.key} g={g} lang={lang} hit={hit} />)}</ul>
      )}
      <button type="button" onClick={onAll} className="btn-secondary btn-sm mt-2 w-full" data-testid="home-prices-all">
        {shown.length > list.length ? `See all ${shown.length} books →` : "Open the full price list →"}
      </button>
    </>
  );
}
