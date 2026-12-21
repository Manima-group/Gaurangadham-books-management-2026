"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { createPortal } from "react-dom";
import { useRouter } from "next/navigation";
import { matches, NoMatch, SearchBox } from "@/components/search";
import { Paged } from "@/components/paged";

/** Plain data from the server (feedback-popup.ts), so the long list stays light. */
export type PopupListRow = {
  id: string;
  name: string;
  where: string; // "Sector Sevak · Nithyanandhadham"
  shown: number;
  ignored: number;
  loggedOut: number;
  first: "given" | "dismissed" | "logout" | "none" | null;
  given: string | null; // "20 Dec"
  google: string | null;
  lastShown: string | null;
  href: string;
};

const PILL = {
  green: "bg-emerald-50 text-emerald-800 ring-emerald-200",
  amber: "bg-amber-50 text-amber-800 ring-amber-200",
  red: "bg-red-50 text-red-700 ring-red-200",
  blue: "bg-blue-50 text-blue-800 ring-blue-200",
  gray: "bg-stone-100 text-ink-500 ring-stone-200",
} as const;
function Pill({ tone, children }: { tone: keyof typeof PILL; children: React.ReactNode }) {
  return <span className={`inline-flex items-center whitespace-nowrap rounded-full px-2.5 py-0.5 text-xs font-semibold ring-1 ring-inset ${PILL[tone]}`}>{children}</span>;
}
const FIRST: Record<string, [keyof typeof PILL, string]> = {
  given: ["green", "Gave feedback"],
  dismissed: ["amber", "Maybe later"],
  logout: ["red", "Logged out"],
  none: ["gray", "No answer"],
};
function FirstPill({ f }: { f: PopupListRow["first"] }) {
  if (!f) return <span className="text-ink-400">—</span>;
  const [tone, text] = FIRST[f];
  return <Pill tone={tone}>{text}</Pill>;
}

const COLS = "md:grid md:grid-cols-[minmax(180px,2.2fr)_64px_72px_86px_minmax(110px,1fr)_minmax(110px,1fr)_minmax(120px,1fr)_84px] md:items-center md:gap-3";

/** Users and the popup: search + pages. A row opens that person's popup story. */
export function PopupUserList({ rows }: { rows: PopupListRow[] }) {
  const [q, setQ] = useState("");
  const shown = useMemo(() => (q.trim() ? rows.filter((r) => matches(`${r.name} ${r.where}`, q)) : rows), [rows, q]);
  return (
    <div className="space-y-2">
      {rows.length > 8 && <SearchBox value={q} onChange={setQ} placeholder="Search name or Dham" testId="popup-users-search" />}
      {shown.length === 0 ? <NoMatch q={q.trim()} what="person" onClear={() => setQ("")} /> : (
      <>
      <div className={`hidden rounded-lg bg-stone-50 px-3 py-2.5 text-[11px] font-semibold uppercase tracking-wider text-ink-500 ${COLS}`} aria-hidden>
        <span>Name</span><span className="text-center">Shown</span><span className="text-center">Ignored</span><span className="text-center">Logged out</span>
        <span>First popup</span><span>Feedback</span><span>Google review</span><span>Last shown</span>
      </div>
      <Paged as="ul" className="space-y-2 md:space-y-0" pageSize={15} label="users" testId="popup-users" resetOn={q}>
        {shown.map((r) => (
          <li key={r.id}>
            <Link href={r.href} scroll={false} className={`block rounded-xl border border-stone-200/80 p-3 transition hover:border-stone-300 hover:bg-stone-50 md:rounded-none md:border-0 md:border-b md:border-stone-100 md:px-3 md:py-2.5 ${COLS}`} data-testid="popup-user-row">
              <div className="flex items-start justify-between gap-2 md:block">
                <div className="min-w-0">
                  <p className="font-semibold text-ink-900">{r.name}</p>
                  <p className="text-xs text-ink-500">{r.where}</p>
                </div>
                <span className="shrink-0 text-xs text-ink-500 md:hidden">{r.lastShown ?? "Not shown"}</span>
              </div>
              {/* Phone: three small counters + pills */}
              <div className="mt-2 grid grid-cols-3 gap-1.5 md:hidden">
                {[[r.shown, "shown"], [r.ignored, "ignored"], [r.loggedOut, "logged out"]].map(([n, l]) => (
                  <div key={l} className="rounded-lg bg-stone-50 px-2 py-1.5 text-[11px] text-ink-500"><b className="block font-display text-base text-ink-900">{n}</b>{l}</div>
                ))}
              </div>
              <div className="mt-2 flex flex-wrap gap-1.5 md:hidden">
                {r.given ? <Pill tone="green">Feedback given · {r.given}</Pill> : <Pill tone="gray">No feedback yet</Pill>}
                {r.google && <Pill tone="blue">Opened Google review · {r.google}</Pill>}
                {r.first && <span className="text-xs text-ink-500">First popup: <FirstPill f={r.first} /></span>}
              </div>
              {/* Desktop columns */}
              <span className="hidden text-center font-semibold tabular-nums md:block">{r.shown}</span>
              <span className="hidden text-center font-semibold tabular-nums md:block">{r.ignored}</span>
              <span className="hidden text-center font-semibold tabular-nums md:block">{r.loggedOut}</span>
              <span className="hidden md:block"><FirstPill f={r.first} /></span>
              <span className="hidden md:block">{r.given ? <Pill tone="green">Given · {r.given}</Pill> : <Pill tone="gray">Not yet</Pill>}</span>
              <span className="hidden md:block">{r.google ? <Pill tone="blue">Opened · {r.google}</Pill> : <span className="text-ink-400">—</span>}</span>
              <span className="hidden text-sm text-ink-500 md:block">{r.lastShown ?? "—"}</span>
            </Link>
          </li>
        ))}
      </Paged>
      </>
      )}
    </div>
  );
}

export type TimelineEvent = { kind: string; via: string | null; when: string; rating: number | null };

const EV: Record<string, { icon: string; bg: string; title: (e: TimelineEvent) => string; then?: (e: TimelineEvent) => string }> = {
  shown: { icon: "📣", bg: "bg-orange-500", title: (e) => (e.via === "logout" ? "Popup shown at log out" : "Popup shown after login") },
  dismissed: { icon: "🙈", bg: "bg-amber-500", title: () => "Ignored", then: (e) => (e.via === "close" ? "closed it (× / outside tap / Esc)" : "tapped “Maybe later”") },
  logout: { icon: "🚪", bg: "bg-red-600", title: () => "Logged out", then: () => "“Maybe later — just log out”" },
  given: { icon: "💬", bg: "bg-emerald-600", title: (e) => `Gave feedback${e.rating ? ` (${e.rating}★)` : ""}`, then: (e) => (e.via === "before" ? "before tracking started" : "") },
  google: { icon: "⭐", bg: "bg-blue-600", title: () => "Opened Google review", then: () => "tapped “Review us on Google”" },
};

/** One person's popup story, as a dialog over the page. Closing goes back to the list (same filter). */
export function PopupTimeline({ name, where, counts, events, closeHref }: { name: string; where: string; counts: { shown: number; ignored: number; loggedOut: number; given: boolean }; events: TimelineEvent[]; closeHref: string }) {
  const router = useRouter();
  const [mounted, setMounted] = useState(false);
  const close = () => router.replace(closeHref, { scroll: false });
  useEffect(() => {
    setMounted(true);
    const esc = (e: KeyboardEvent) => e.key === "Escape" && close();
    document.addEventListener("keydown", esc);
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => { document.removeEventListener("keydown", esc); document.body.style.overflow = prev; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [closeHref]);
  if (!mounted) return null;
  return createPortal(
    <div className="fixed inset-0 z-[70] flex items-end justify-center sm:items-center" role="dialog" aria-modal="true" aria-labelledby="pt-title" data-testid="popup-timeline">
      <button type="button" aria-label="Close" className="absolute inset-0 cursor-default bg-ink-900/45" onClick={close} />
      <div className="relative max-h-[88dvh] w-full max-w-md overflow-y-auto rounded-t-[28px] bg-white px-5 pb-6 pt-4 shadow-2xl sm:m-4 sm:rounded-[28px]">
        <button type="button" onClick={close} aria-label="Close" title="Close (Esc)" className="absolute right-3 top-3 flex h-9 w-9 items-center justify-center rounded-full text-xl leading-none text-ink-500 hover:bg-stone-100 hover:text-ink-900">×</button>
        <h2 id="pt-title" className="pr-10 font-display text-xl font-extrabold text-ink-900">{name}</h2>
        <p className="text-sm text-ink-500">{where}</p>
        <div className="mt-3 grid grid-cols-4 gap-1.5">
          {[[counts.shown, "shown"], [counts.ignored, "ignored"], [counts.loggedOut, "logged out"]].map(([n, l]) => (
            <div key={l as string} className="rounded-xl bg-stone-50 px-2.5 py-2 text-[11.5px] text-ink-500"><b className="block font-display text-lg text-ink-900">{n}</b>{l}</div>
          ))}
          <div className="rounded-xl bg-stone-50 px-2.5 py-2 text-[11.5px] text-ink-500"><b className={`block font-display text-lg ${counts.given ? "text-emerald-700" : "text-ink-900"}`}>{counts.given ? "Yes" : "No"}</b>feedback</div>
        </div>
        {events.length === 0 ? (
          <p className="mt-5 text-sm text-ink-500">The popup has not been shown to this person yet.</p>
        ) : (
          <ol className="mt-5">
            {events.map((e, i) => {
              const d = EV[e.kind] ?? { icon: "•", bg: "bg-stone-400", title: () => e.kind };
              const then = d.then?.(e);
              return (
                <li key={i} className="relative pb-4 pl-8 last:pb-0">
                  {i < events.length - 1 && <span aria-hidden className="absolute bottom-0 left-[9px] top-6 w-0.5 bg-stone-200" />}
                  <span aria-hidden className={`absolute left-0 top-0.5 flex h-5 w-5 items-center justify-center rounded-full text-[10px] ${d.bg}`}>{d.icon}</span>
                  <p className="text-xs text-ink-500">{e.when}</p>
                  <p className="text-sm font-semibold text-ink-900">{d.title(e)}{then && <span className="font-normal text-ink-700"> → {then}</span>}</p>
                </li>
              );
            })}
          </ol>
        )}
        <button type="button" onClick={close} className="btn-secondary mt-5 w-full">Close</button>
      </div>
    </div>,
    document.body,
  );
}
