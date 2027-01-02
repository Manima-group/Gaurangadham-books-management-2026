"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { SECTIONS, type NavItem } from "@/lib/nav";

function matches(path: string, href: string) {
  if (href === "/dashboard") return path === "/dashboard";
  if (href === "/stock") return path === "/stock" || (path.startsWith("/stock/") && !path.startsWith("/stock/assign-devotees") && !path.startsWith("/stock/by-date") && !path.startsWith("/stock/received"));
  return path === href || path.startsWith(href + "/");
}
/** Only the most specific matching item is active (e.g. Outreach Reports, not also Outreach Contacts). */
function activeHref(path: string, items: NavItem[]) {
  return items.filter((i) => matches(path, i.href)).sort((a, z) => z.href.length - a.href.length)[0]?.href;
}
const isActive = (path: string, href: string, items?: NavItem[]) => (items ? activeHref(path, items) === href : matches(path, href));


export type Badges = Record<string, number>;

type Section = { name: string; short: string; icon: string; items: NavItem[] };

/** Account pages, kept in the "Me" section of the side strip (Log out sits under it as its own button). */
const ME_ITEMS: NavItem[] = [
  { href: "/account", label: "My Account & Password", icon: "🔑" },
  { href: "/welcome?again=1", label: "Show the guided tour again", icon: "🧭" },
];
const ME: Section = { name: "Me", short: "Me", icon: "me", items: ME_ITEMS };

function sections(items: NavItem[]): Section[] {
  const by = new Map<string, NavItem[]>();
  for (const it of items) {
    const g = it.group ?? "Today";
    if (!by.has(g)) by.set(g, []);
    by.get(g)!.push(it);
  }
  return [...by.entries()]
    .map(([name, list]) => ({ name, short: SECTIONS[name]?.short ?? name, icon: SECTIONS[name]?.icon ?? "books", items: list }))
    .sort((a, z) => (SECTIONS[a.name]?.order ?? 50) - (SECTIONS[z.name]?.order ?? 50));
}

/** One matching line-icon style for the side strip (emoji stay on the page rows). */
const ICON_PATHS: Record<string, React.ReactNode> = {
  today: <><path d="M3 10.5 12 3l9 7.5" /><path d="M5 9.5V20a1 1 0 0 0 1 1h4v-6h4v6h4a1 1 0 0 0 1-1V9.5" /></>,
  overview: <><path d="M3 3v18h18" /><path d="M8 16v-4" /><path d="M13 16V8" /><path d="M18 16v-7" /></>,
  books: <><path d="M21 8 12 3 3 8v8l9 5 9-5z" /><path d="M3 8l9 5 9-5" /><path d="M12 13v8" /></>,
  stalls: <><path d="M3 20 12 4l9 16z" /><path d="M12 4v16" /><path d="M9 20l3-6 3 6" /></>,
  central: <><path d="M3 21V9l9-5 9 5v12" /><path d="M7 21v-8h10v8" /><path d="M7 17h10" /></>,
  outreach: <><rect x="3" y="5" width="18" height="14" rx="2" /><circle cx="9" cy="11" r="2" /><path d="M6 16c.6-1.6 1.7-2.4 3-2.4s2.4.8 3 2.4" /><path d="M15 10h3" /><path d="M15 14h3" /></>,
  people: <><circle cx="9" cy="8" r="3.2" /><path d="M3 20c.8-3.4 3.2-5.2 6-5.2s5.2 1.8 6 5.2" /><path d="M16 4.6a3.2 3.2 0 0 1 0 6.3" /><path d="M18 14.8c1.6.6 2.6 2.4 3 5.2" /></>,
  setup: <><circle cx="12" cy="12" r="3" /><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z" /></>,
  move: <><path d="M2 6h11v10H2z" /><path d="M13 9h4l4 4v3h-8" /><circle cx="6" cy="17.5" r="1.8" /><circle cx="17" cy="17.5" r="1.8" /></>,
  mine: <><path d="M6 7h12l1 14H5z" /><path d="M9 7a3 3 0 0 1 6 0" /></>,
  me: <><circle cx="12" cy="8" r="4" /><path d="M4 21c1-4 4.2-6 8-6s7 2 8 6" /></>,
  // A door, a person walking out of it, and an arrow.
  logout: <><path d="M10 3H4.5a1 1 0 0 0-1 1v16a1 1 0 0 0 1 1H10" /><circle cx="12.6" cy="5.2" r="1.7" fill="currentColor" stroke="none" /><path d="M12.3 8.2 11.4 13.4" /><path d="M11.4 13.4 9.6 16.6 8.4 20.6" /><path d="M11.4 13.4 13.6 16.2 14 20.6" /><path d="M12.1 9.4 9.5 11.4" /><path d="M12.1 9.4 14.2 11.6" /><path d="M16.5 12h6" /><path d="M20 9.5l2.5 2.5-2.5 2.5" /></>,
  search: <><circle cx="11" cy="11" r="7" /><path d="m20 20-3.5-3.5" /></>,
};
export function LineIcon({ name, size = 20 }: { name: string; size?: number }) {
  return (
    <svg viewBox="0 0 24 24" width={size} height={size} fill="none" stroke="currentColor" strokeWidth={1.9} strokeLinecap="round" strokeLinejoin="round" aria-hidden className="shrink-0">
      {ICON_PATHS[name] ?? ICON_PATHS.books}
    </svg>
  );
}

function Count({ n, active }: { n?: number; active?: boolean }) {
  if (!n) return null;
  return (
    <span className={`ml-auto min-w-6 shrink-0 rounded-full px-2 py-0.5 text-center text-[11px] font-bold tabular-nums ${active ? "bg-white text-brand-700" : "bg-red-100 text-red-700"}`}>
      {n > 99 ? "99+" : n}
    </span>
  );
}

/** Wraps the typed text in a highlight inside a page name. */
function Marked({ text, q }: { text: string; q: string }) {
  const k = q ? text.toLowerCase().indexOf(q.toLowerCase()) : -1;
  if (k < 0) return <>{text}</>;
  return <>{text.slice(0, k)}<mark className="rounded-[3px] bg-brand-200 text-inherit">{text.slice(k, k + q.length)}</mark>{text.slice(k + q.length)}</>;
}

function NavLink({ it, active, badge, q = "", note }: { it: NavItem; active: boolean; badge?: number; q?: string; note?: string }) {
  return (
    <Link
      href={it.href}
      aria-current={active ? "page" : undefined}
      className={`group relative flex items-center gap-2.5 rounded-xl border-2 py-1 pl-1.5 pr-2 text-[14.5px] transition duration-150 active:scale-[0.98] ${
        active
          ? "border-brand-700 bg-brand-500 font-bold text-white shadow-[0_6px_16px_-8px_rgb(217_85_18/0.9)]"
          : "border-transparent font-medium text-ink-800 hover:border-brand-200 hover:bg-brand-50 hover:text-brand-900 active:bg-brand-100 focus-visible:border-brand-300 focus-visible:bg-brand-50"
      }`}
    >
      <span aria-hidden className={`flex h-[30px] w-[30px] shrink-0 items-center justify-center rounded-lg text-[17px] transition ${active ? "bg-white/25" : "bg-stone-100 group-hover:bg-brand-100"}`}>
        {it.icon}
      </span>
      <span className="min-w-0 flex-1 text-balance leading-tight [overflow-wrap:anywhere]">
        <Marked text={it.label} q={q} />
        {note && <span className={`block text-[11.5px] font-medium ${active ? "text-white/80" : "text-ink-400"}`}>{note}</span>}
      </span>
      <Count n={badge} active={active} />
    </Link>
  );
}

/** A button in the side strip: line icon + short name; the open one is filled saffron with a bar on its left. */
function RailButton({ s, open, here, waiting, onClick }: { s: Section; open: boolean; here: boolean; waiting: number; onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={open}
      aria-label={`${s.name}${waiting ? `, ${waiting} waiting` : ""}`}
      title={s.name}
      data-testid="nav-section"
      className={`group relative flex w-full flex-col items-center gap-0.5 rounded-xl px-0.5 pb-[2px] pt-[3px] transition ${open ? "bg-brand-50" : "hover:bg-white"}`}
    >
      {open && <span aria-hidden className="absolute -left-1.5 bottom-2 top-2 w-1 rounded-r bg-brand-600" />}
      <span
        aria-hidden
        className={`flex h-7 w-10 items-center justify-center rounded-full transition ${
          open
            ? "bg-gradient-to-b from-brand-500 to-brand-600 text-white shadow-[0_6px_14px_-6px_rgb(217_85_18/0.9)]"
            : `text-ink-500 group-hover:bg-brand-100 group-hover:text-brand-700 ${here ? "ring-2 ring-inset ring-brand-300" : ""}`
        }`}
      >
        <LineIcon name={s.icon} />
      </span>
      <span className={`text-center text-[11.5px] leading-[1.15] [overflow-wrap:anywhere] ${open ? "font-bold text-brand-700" : "font-semibold text-ink-500"}`}>{s.short}</span>
      {waiting > 0 && (
        <span aria-hidden className="absolute right-2 top-0.5 flex h-[18px] min-w-[18px] items-center justify-center rounded-full bg-red-600 px-1 text-[11px] font-bold text-white ring-2 ring-stone-50">
          {waiting > 99 ? "99+" : waiting}
        </span>
      )}
    </button>
  );
}

/** "Find a page" box: type to search every page of the menu. "/" jumps here on a computer. */
function FindBox({ q, setQ, compact, onOpen }: { q: string; setQ: (v: string) => void; compact?: boolean; onOpen?: () => void }) {
  const ref = useRef<HTMLInputElement>(null);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement;
      if (e.key !== "/" || e.ctrlKey || e.metaKey || t.closest("input,textarea,select,[contenteditable=true]")) return;
      if (!ref.current?.getClientRects().length) return;
      e.preventDefault();
      ref.current.focus();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);
  if (compact)
    return (
      <button type="button" onClick={onOpen} aria-label="Find a page" title="Find a page" className="mx-auto flex h-10 w-11 items-center justify-center rounded-xl border border-stone-300 bg-stone-50 text-ink-500 transition hover:border-brand-300 hover:bg-brand-50 hover:text-brand-700">
        <LineIcon name="search" size={18} />
      </button>
    );
  return (
    <label className="flex h-10 items-center gap-2 rounded-xl border border-stone-300 bg-stone-50 px-3 text-ink-400 transition focus-within:border-brand-500 focus-within:bg-white focus-within:text-ink-900 focus-within:ring-4 focus-within:ring-brand-100">
      <LineIcon name="search" size={18} />
      <input
        ref={ref}
        type="search"
        value={q}
        onChange={(e) => setQ(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Escape") setQ("");
          if (e.key === "Enter") (e.currentTarget.closest("[data-nav-root]")?.querySelector("[data-nav-hits] a") as HTMLAnchorElement | null)?.click();
        }}
        placeholder="Find a page…"
        aria-label="Find a page"
        data-testid="nav-find"
        className="min-w-0 flex-1 bg-transparent text-[14.5px] text-ink-900 outline-none placeholder:text-ink-400 [&::-webkit-search-cancel-button]:cursor-pointer"
      />
      {!q && <kbd className="hidden rounded-md border border-stone-200 bg-white px-1.5 text-[11px] font-semibold text-ink-400 lg:inline">/</kbd>}
    </label>
  );
}

function LogoutSlot({ logout }: { logout?: React.ReactNode }) {
  return logout ? <div className="mt-1 flex justify-center">{logout}</div> : null;
}

/**
 * Main menu without scrolling: a strip of sections on the left and, on the right, only the pages of the open
 * section (the one holding the current page opens by itself). "Find a page" searches all of them.
 * Very short menus (one section, or five pages or fewer) stay one plain list.
 * Every link stays in the page (closed sections are only hidden), so tests and screen readers still find them.
 */
export function SideNav({ items, badges = {}, compact, logout, footer }: { items: NavItem[]; badges?: Badges; compact?: boolean; logout?: React.ReactNode; footer?: React.ReactNode }) {
  const path = usePathname();
  const all = useMemo(() => sections(items), [items]);
  const current = activeHref(path, [...items, ...ME_ITEMS]);
  const holding = [...all, ME].find((s) => s.items.some((it) => it.href === current))?.name;
  const [open, setOpen] = useState<string>(holding ?? all[0]?.name ?? "Me");
  const [fly, setFly] = useState(false);
  const [q, setQ] = useState("");
  const flat = all.length < 2 || items.length <= 5;
  const box = useRef<HTMLDivElement>(null);

  useEffect(() => { setOpen(holding ?? all[0]?.name ?? "Me"); setFly(false); setQ(""); }, [path]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (!fly) return;
    const away = (e: MouseEvent) => !box.current?.contains(e.target as Node) && setFly(false);
    const esc = (e: KeyboardEvent) => e.key === "Escape" && setFly(false);
    document.addEventListener("mousedown", away);
    document.addEventListener("keydown", esc);
    return () => { document.removeEventListener("mousedown", away); document.removeEventListener("keydown", esc); };
  }, [fly]);

  const sum = (s: Section) => s.items.reduce((a, it) => a + (badges[it.href] ?? 0), 0);
  const list = (l: NavItem[], notes?: (it: NavItem) => string | undefined) => (
    <ul className="space-y-0.5">
      {l.map((it) => (
        <li key={it.href}>
          <NavLink it={it} active={current === it.href} badge={badges[it.href]} q={q.trim()} note={notes?.(it)} />
        </li>
      ))}
    </ul>
  );
  const needle = q.trim().toLowerCase();
  const hits = needle
    ? [...all, ME].flatMap((s) => s.items.filter((it) => it.label.toLowerCase().includes(needle)).map((it) => ({ it, s: s.name })))
    : [];
  const results = (
    <div data-nav-hits>
      <div className="flex items-baseline justify-between px-1.5 pb-2 pt-0.5">
        <b className="font-display text-[15px] font-bold text-ink-900">Pages matching “{q.trim()}”</b>
        <span className="text-[11.5px] font-semibold text-ink-400">{hits.length}</span>
      </div>
      {hits.length ? list(hits.map((h) => h.it), (it) => (flat ? undefined : hits.find((h) => h.it === it)?.s)) : <p className="px-2 py-3 text-[14.5px] text-ink-500">No page with that name.</p>}
    </div>
  );

  if (flat) {
    const me = ME_ITEMS.filter((m) => !items.some((it) => it.href === m.href));
    return (
      <div data-nav-root className="flex min-h-0 flex-1 flex-col">
        <div className="pb-2"><FindBox q={q} setQ={setQ} /></div>
        <nav aria-label="Main menu" className="min-h-0 flex-1 overflow-y-auto overscroll-contain">
          {needle ? results : (
            <>
              {all.map((s) => (
                <div key={s.name}>
                  {all.length > 1 && <p className="px-2 pb-1 pt-2.5 text-[11.5px] font-bold uppercase tracking-[0.12em] text-ink-500">{s.name}</p>}
                  {list(s.items)}
                </div>
              ))}
              <div className="mt-2 border-t border-stone-200 pt-1.5">{list(me)}</div>
            </>
          )}
        </nav>
        <div className="flex items-end gap-2 pt-2">
          <div className="min-w-0 flex-1">{footer}</div>
          {logout && <div className="mb-6 shrink-0">{logout}</div>}
        </div>
      </div>
    );
  }

  const panels = [...all, ME].map((s) => (
    <div key={s.name} hidden={!!needle || open !== s.name} data-testid="nav-panel">
      <div className="flex items-baseline justify-between px-1.5 pb-2 pt-0.5">
        <b className="font-display text-[15px] font-bold text-ink-900">{s.name}</b>
        {s !== ME && <span className="text-[11.5px] font-semibold text-ink-400">{s.items.length} {s.items.length === 1 ? "page" : "pages"}</span>}
      </div>
      {list(s.items)}
    </div>
  ));
  const rail = (
    <div className={`flex shrink-0 flex-col overflow-y-auto overscroll-contain px-1.5 py-1 ${compact ? "w-full flex-1" : "w-[76px] border-r border-stone-200 bg-stone-50"}`}>
      {all.map((s) => (
        <RailButton key={s.name} s={s} open={!!(!needle || compact) && open === s.name && (!compact || fly)} here={holding === s.name} waiting={sum(s)} onClick={() => { setQ(""); if (compact) setFly((f) => !(f && open === s.name)); setOpen(s.name); }} />
      ))}
      <span className="min-h-2 flex-1" />
      <RailButton s={ME} open={!!(!needle || compact) && open === "Me" && (!compact || fly)} here={holding === "Me"} waiting={0} onClick={() => { setQ(""); if (compact) setFly((f) => !(f && open === "Me")); setOpen("Me"); }} />
      <LogoutSlot logout={logout} />
    </div>
  );

  if (compact)
    return (
      <div ref={box} data-nav-root className="relative flex min-h-0 flex-1 flex-col">
        <div className="pb-2"><FindBox q={q} setQ={setQ} compact onOpen={() => { setFly(true); setOpen("__find"); }} /></div>
        <nav aria-label="Main menu" className="flex min-h-0 flex-1 flex-col">{rail}</nav>
        <div
          hidden={!fly}
          className="fixed left-[5.25rem] top-24 z-50 max-h-[calc(100dvh-7rem)] w-60 overflow-y-auto rounded-2xl border border-stone-200 bg-white p-2.5 shadow-[0_20px_40px_-16px_rgb(15_29_58/0.35)]"
        >
          {open === "__find" && <div className="pb-2"><FindBox q={q} setQ={setQ} /></div>}
          {needle ? results : panels}
        </div>
      </div>
    );

  return (
    <div data-nav-root className="flex min-h-0 flex-1 flex-col">
      <div className="pb-2"><FindBox q={q} setQ={setQ} /></div>
      <nav aria-label="Main menu" className="-mx-3 flex min-h-0 flex-1 border-t border-stone-100">
        {rail}
        <div className="flex min-w-0 flex-1 flex-col overflow-y-auto overscroll-contain py-2.5 pl-2.5 pr-2">
          {needle ? results : panels}
          <div className="mt-auto pt-2">{footer}</div>
        </div>
      </nav>
    </div>
  );
}

/**
 * Desktop sidebar that can fold down to the section strip. The choice is kept in a cookie that the server reads,
 * so every page is drawn folded or open from the start and the page never jumps. Only the « » button changes it.
 */
export function DesktopSidebar({ items, brand, brandSmall, footer, logout, badges, folded = false }: { items: NavItem[]; brand: React.ReactNode; brandSmall: React.ReactNode; footer: React.ReactNode; logout?: React.ReactNode; badges?: Badges; folded?: boolean }) {
  const [compact, setCompact] = useState(folded);
  const save = (c: boolean) => {
    document.cookie = `gb-sidebar=${c ? "compact" : "full"}; path=/; max-age=31536000; samesite=lax`;
    try { localStorage.removeItem("gb-sidebar"); } catch {}
  };
  useEffect(() => {
    // One-time move of the old setting (kept in this browser only) into the cookie.
    try {
      const old = localStorage.getItem("gb-sidebar");
      if (old && !document.cookie.includes("gb-sidebar=")) { const c = old === "compact"; setCompact(c); save(c); }
    } catch {}
  }, []);
  const toggle = () => {
    setCompact((c) => {
      save(!c);
      return !c;
    });
  };
  return (
    <aside className={`sticky top-0 z-40 hidden h-dvh flex-col overflow-x-hidden border-r border-stone-200 bg-white pt-2.5 lg:flex ${compact ? "w-[5.25rem] px-1" : "w-[17.5rem] px-3"}`}>
      <div className={`mb-2 flex items-center ${compact ? "flex-col gap-2.5" : "justify-between gap-2"}`}>
        {compact ? brandSmall : brand}
        <button
          type="button"
          onClick={toggle}
          aria-label={compact ? "Expand menu" : "Collapse menu"}
          title={compact ? "Expand menu" : "Collapse menu"}
          className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-stone-200 text-ink-500 transition hover:border-stone-300 hover:bg-stone-50 hover:text-ink-900 active:bg-stone-100"
        >
          <span aria-hidden className="text-sm">{compact ? "»" : "«"}</span>
        </button>
      </div>
      <SideNav items={items} compact={compact} badges={badges} logout={logout} footer={footer} />
    </aside>
  );
}

export function BottomNav({ items }: { items: NavItem[] }) {
  const path = usePathname();
  const list = items.filter((i) => i.mobile).slice(0, 5);
  return (
    <nav aria-label="Quick menu" className="fixed inset-x-0 bottom-0 z-40 border-t border-stone-200/80 bg-white/95 pb-[env(safe-area-inset-bottom)] shadow-[0_-6px_20px_-12px_rgb(15_29_58/0.25)] backdrop-blur lg:hidden">
      <ul className="grid" style={{ gridTemplateColumns: `repeat(${list.length}, minmax(0,1fr))` }}>
        {list.map((it) => {
          const active = isActive(path, it.href, items);
          return (
            <li key={it.href}>
              <Link
                href={it.href}
                aria-current={active ? "page" : undefined}
                className={`group flex min-h-16 flex-col items-center justify-center gap-0.5 px-1 text-[11px] font-semibold transition focus:outline-none focus-visible:bg-brand-50 ${
                  active ? "text-brand-700" : "text-ink-500 hover:text-ink-900"
                }`}
              >
                <span aria-hidden className={`flex h-8 w-12 items-center justify-center rounded-full text-xl transition group-active:scale-90 ${active ? "bg-brand-100" : "opacity-75 group-hover:bg-stone-100 group-hover:opacity-100"}`}>{it.icon}</span>
                <span className="line-clamp-2 max-w-full text-center leading-tight">{it.short ?? it.label}</span>
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}

export function MobileMenu({ items, footer, logout, badges }: { items: NavItem[]; footer?: React.ReactNode; logout?: React.ReactNode; badges?: Badges }) {
  const [open, setOpen] = useState(false);
  const [mounted, setMounted] = useState(false);
  const path = usePathname();
  useEffect(() => setMounted(true), []);
  useEffect(() => setOpen(false), [path]);
  useEffect(() => {
    if (!open) return;
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    window.addEventListener("keydown", onKey);
    return () => {
      document.body.style.overflow = prev;
      window.removeEventListener("keydown", onKey);
    };
  }, [open]);

  // The drawer is rendered into <body> (portal). The sticky header uses backdrop-filter,
  // which would otherwise trap a position:fixed drawer inside the header's 50px height.
  const drawer = (
    <div className="fixed inset-0 z-[60] lg:hidden" role="dialog" aria-modal="true" aria-label="Menu">
      <div className="absolute inset-0 bg-navy-950/60 backdrop-blur-[2px]" onClick={() => setOpen(false)} />
      <div
        className="absolute inset-y-0 left-0 flex w-80 max-w-[86%] flex-col bg-white shadow-2xl"
        onClick={(e) => (e.target as HTMLElement).closest("a[href]") && setOpen(false)}
      >
        <div className="flex shrink-0 items-center justify-between px-3.5 pb-2.5 pt-3.5">
          <span className="font-display text-lg font-bold text-ink-900">Menu</span>
          <button
            type="button"
            className="inline-flex min-h-10 items-center rounded-lg border border-stone-200 px-3 text-sm font-medium text-ink-700 transition hover:border-stone-300 hover:bg-stone-50 active:bg-stone-100"
            onClick={() => setOpen(false)}
            autoFocus
          >
            Close ✕
          </button>
        </div>
        {/* Section strip + pages of the open section: fits the screen, so the menu needs no scrolling. */}
        <div className="flex min-h-0 flex-1 flex-col px-3 pb-[max(0.5rem,env(safe-area-inset-bottom))]" data-testid="menu-scroll">
          <SideNav items={items} badges={badges} logout={logout} footer={footer} />
        </div>
      </div>
    </div>
  );

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-stone-200 bg-white text-ink-800 shadow-sm transition hover:border-stone-300 hover:bg-stone-50 active:scale-95 active:bg-stone-100 lg:hidden"
        aria-label="Open menu"
        aria-expanded={open}
      >
        <span aria-hidden className="text-lg leading-none">☰</span>
      </button>
      {open && mounted && createPortal(drawer, document.body)}
    </>
  );
}
