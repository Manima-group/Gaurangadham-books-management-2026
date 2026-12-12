"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import type { NavItem } from "@/lib/nav";

function matches(path: string, href: string) {
  if (href === "/dashboard") return path === "/dashboard";
  if (href === "/stock") return path === "/stock" || (path.startsWith("/stock/") && !path.startsWith("/stock/assign-devotees"));
  return path === href || path.startsWith(href + "/");
}
/** Only the most specific matching item is active (e.g. Outreach Reports, not also Outreach Contacts). */
function activeHref(path: string, items: NavItem[]) {
  return items.filter((i) => matches(path, i.href)).sort((a, z) => z.href.length - a.href.length)[0]?.href;
}
const isActive = (path: string, href: string, items?: NavItem[]) => (items ? activeHref(path, items) === href : matches(path, href));

function groupItems(items: NavItem[]) {
  const groups = new Map<string, NavItem[]>();
  for (const it of items) {
    const g = it.group ?? "";
    if (!groups.has(g)) groups.set(g, []);
    groups.get(g)!.push(it);
  }
  return [...groups.entries()];
}

export type Badges = Record<string, number>;

function Count({ n, active }: { n?: number; active?: boolean }) {
  if (!n) return null;
  return (
    <span className={`ml-auto min-w-6 shrink-0 rounded-full px-2 py-0.5 text-center text-[11px] font-bold tabular-nums ${active ? "bg-white text-brand-700" : "bg-red-100 text-red-700"}`}>
      {n > 99 ? "99+" : n}
    </span>
  );
}

function NavLink({ it, active, compact, badge }: { it: NavItem; active: boolean; compact?: boolean; badge?: number }) {
  return (
    <Link
      href={it.href}
      aria-current={active ? "page" : undefined}
      title={compact ? it.label : undefined}
      className={`group relative flex items-center gap-3 rounded-xl border-2 text-[14.5px] transition duration-150 active:scale-[0.98] ${compact ? "justify-center px-0 py-1" : "px-2.5 py-1.5"} ${
        active
          ? "border-brand-700 bg-brand-500 font-bold text-white shadow-[0_6px_16px_-8px_rgb(217_85_18/0.9)]"
          : "border-transparent font-medium text-ink-800 hover:border-brand-200 hover:bg-brand-50 hover:text-brand-900 active:bg-brand-100 focus-visible:border-brand-300 focus-visible:bg-brand-50"
      }`}
    >
      <span aria-hidden className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-[17px] transition ${active ? "bg-white/25" : "bg-stone-100 group-hover:bg-brand-100 group-hover:ring-1 group-hover:ring-brand-300"}`}>
        {it.icon}
      </span>
      {compact ? (
        <>
          <span className="sr-only">{it.label}</span>
          {!!badge && <span className="absolute right-1 top-0.5 h-2.5 w-2.5 rounded-full bg-red-600 ring-2 ring-white" aria-hidden />}
        </>
      ) : (
        <>
          <span className="min-w-0 flex-1 text-balance leading-tight [overflow-wrap:anywhere]">{it.label}</span>
          <Count n={badge} active={active} />
        </>
      )}
    </Link>
  );
}

/** Main menu: every item always visible, grouped under small headings; the current page is filled saffron. */
export function SideNav({ items, compact, badges = {} }: { items: NavItem[]; compact?: boolean; badges?: Badges }) {
  const path = usePathname();
  const current = activeHref(path, items);
  const groups = groupItems(items);
  const links = (list: NavItem[]) => (
    <ul className="space-y-0.5">
      {list.map((it) => (
        <li key={it.href}>
          <NavLink it={it} active={current === it.href} compact={compact} badge={badges[it.href]} />
        </li>
      ))}
    </ul>
  );
  if (compact)
    return (
      <nav aria-label="Main menu" className="space-y-1">
        {groups.map(([g, list], i) => <div key={g || "main"} className={i ? "border-t border-stone-200 pt-2" : ""}>{links(list)}</div>)}
      </nav>
    );
  return <Accordion groups={groups} current={current} links={links} badges={badges} />;
}

/** Only one menu section is open at a time; the section holding the current page opens by itself. */
function Accordion({ groups, current, links, badges }: { groups: [string, NavItem[]][]; current?: string; links: (l: NavItem[]) => React.ReactNode; badges: Badges }) {
  const KEY = "gb-nav-open";
  const holding = groups.find(([g, list]) => g && list.some((it) => it.href === current))?.[0];
  const [openG, setOpenG] = useState<string | null>(holding ?? null);
  useEffect(() => {
    if (holding) return setOpenG(holding);
    try { const v = localStorage.getItem(KEY); setOpenG(v === "" ? null : v ?? groups.find(([g]) => g)?.[0] ?? null); } catch {}
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [holding]);
  const toggle = (g: string) =>
    setOpenG((o) => {
      const next = o === g ? null : g;
      try { localStorage.setItem(KEY, next ?? ""); } catch {}
      return next;
    });
  return (
    <nav aria-label="Main menu" className="space-y-1.5">
      {groups.map(([g, list]) =>
        g ? (
          <NavGroup
            key={g}
            title={g}
            open={openG === g}
            onToggle={() => toggle(g)}
            waiting={list.reduce((a, it) => a + (badges[it.href] ?? 0), 0)}
          >
            {links(list)}
          </NavGroup>
        ) : (
          <div key="main" className="pb-1">{links(list)}</div>
        ),
      )}
    </nav>
  );
}

/** A menu section heading; tap to open it (others close). A closed section still shows how many things wait inside. */
function NavGroup({ title, open, onToggle, waiting, children }: { title: string; open: boolean; onToggle: () => void; waiting: number; children: React.ReactNode }) {
  const id = `nav-${title.replace(/\W+/g, "-").toLowerCase()}`;
  return (
    <div className="border-t border-stone-100 pt-1.5">
      <button
        type="button"
        onClick={onToggle}
        aria-expanded={open}
        aria-controls={id}
        className={`group flex min-h-10 w-full items-center gap-2 rounded-xl px-3 text-left text-[11.5px] font-bold uppercase tracking-[0.12em] transition hover:bg-brand-50 hover:text-brand-900 active:bg-brand-100 ${open ? "text-ink-900" : "text-ink-500"}`}
      >
        <span className="flex-1">{title}</span>
        {!open && waiting > 0 && <span className="rounded-full bg-red-100 px-2 py-0.5 text-[11px] font-bold normal-case tracking-normal text-red-700">{waiting}</span>}
        <span
          aria-hidden
          className={`flex h-7 w-7 items-center justify-center rounded-full transition duration-200 ${open ? "bg-brand-100 text-brand-700" : "-rotate-90 bg-stone-100 text-ink-500 group-hover:bg-brand-100 group-hover:text-brand-700"}`}
        >
          <svg viewBox="0 0 20 20" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round"><path d="M5 7.5l5 5 5-5" /></svg>
        </span>
      </button>
      <div id={id} hidden={!open} className="pt-1">{children}</div>
    </div>
  );
}

/** Desktop sidebar that can fold down to an icon rail. The choice is remembered on this device. */
export function DesktopSidebar({ items, brand, brandSmall, footer, badges }: { items: NavItem[]; brand: React.ReactNode; brandSmall: React.ReactNode; footer: React.ReactNode; badges?: Badges }) {
  const [compact, setCompact] = useState(false);
  useEffect(() => {
    try { setCompact(localStorage.getItem("gb-sidebar") === "compact"); } catch {}
  }, []);
  const toggle = () => {
    setCompact((c) => {
      try { localStorage.setItem("gb-sidebar", c ? "full" : "compact"); } catch {}
      return !c;
    });
  };
  return (
    <aside className={`sticky top-0 hidden h-dvh flex-col overflow-y-auto overflow-x-hidden overscroll-contain border-r border-stone-200 bg-white py-4 lg:flex ${compact ? "w-[4.75rem] px-2" : "w-[17.5rem] px-3"}`}>
      <div className={`mb-4 flex items-center ${compact ? "flex-col gap-3" : "justify-between gap-2"}`}>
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
      <div className="flex-1">
        <SideNav items={items} compact={compact} badges={badges} />
      </div>
      {!compact && footer}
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

export function MobileMenu({ items, children, badges }: { items: NavItem[]; children?: React.ReactNode; badges?: Badges }) {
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
        <div className="flex shrink-0 items-center justify-between p-4 pb-3">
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
        {/* Menu links scroll; account, logo and version stay pinned at the bottom. */}
        <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-4" data-testid="menu-scroll">
          <SideNav items={items} badges={badges} />
        </div>
        {children && (
          <div className="shrink-0 bg-white px-4 pb-[max(0.75rem,env(safe-area-inset-bottom))] shadow-[0_-6px_12px_-8px_rgb(0_0_0/0.12)] [&>*:first-child]:mt-0" data-testid="menu-footer">
            {children}
          </div>
        )}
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
