"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { createPortal } from "react-dom";

/** Report state of one day, as the dot under it shows. */
export type DayState = "approved" | "sent" | "open" | "none";

const DOT: Record<DayState, string> = { approved: "bg-emerald-600", sent: "bg-blue-600", open: "bg-brand-500", none: "" };
const WORD: Record<DayState, string> = { approved: "approved", sent: "sent, waiting for check", open: "not sent yet", none: "no sales yet" };
const WD = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const WD_LONG = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
const MON = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const MON_LONG = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];

// Dates are plain YYYY-MM-DD strings; all maths in UTC so the phone's time zone never shifts a day.
const parse = (d: string) => new Date(d + "T00:00:00Z");
const iso = (d: Date) => d.toISOString().slice(0, 10);
const shift = (d: string, n: number) => { const x = parse(d); x.setUTCDate(x.getUTCDate() + n); return iso(x); };
const daysBetween = (a: string, b: string) => Math.round((parse(b).getTime() - parse(a).getTime()) / 86400000);

/**
 * Date bar at the top of Today's Sales: the chosen day in big text, a swipe strip of recent days with
 * a dot for each day's report, and "Pick a date" (calendar sheet). Choosing a day opens /my/sales for it.
 * If the sales form below has numbers not yet sent, it asks before leaving the day.
 */
export function DateBar({
  date,
  today,
  minDate,
  stripDays,
  states,
  forDevotee,
  limitNote,
  olderNote,
}: {
  date: string;
  today: string;
  /** Oldest day that may be chosen. */
  minDate: string;
  /** How many days (back from today) the strip shows. */
  stripDays: number;
  states: Record<string, DayState>;
  forDevotee?: string;
  limitNote: string;
  /** Shown in the calendar: what to do for a day older than minDate. */
  olderNote?: string;
}) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [going, setGoing] = useState<string | null>(null);
  const [ask, setAsk] = useState<string | null>(null);
  const [sheet, setSheet] = useState(false);
  const [month, setMonth] = useState(date.slice(0, 7));
  const strip = useRef<HTMLDivElement>(null);

  const ago = daysBetween(date, today);
  const isPast = ago > 0;
  const d = parse(date);
  const big = `${isPast ? "" : "Today, "}${WD_LONG[d.getUTCDay()]} ${d.getUTCDate()} ${MON[d.getUTCMonth()]}${date.slice(0, 4) !== today.slice(0, 4) ? ` ${date.slice(0, 4)}` : ""}`;

  // Keep the chosen day in view inside the strip (sideways only, never the page).
  useEffect(() => {
    const box = strip.current;
    const on = box?.querySelector<HTMLElement>("[aria-pressed=true]");
    if (box && on) box.scrollLeft = Math.max(0, on.offsetLeft - box.clientWidth / 2 + on.clientWidth / 2);
  }, [date]);

  useEffect(() => {
    if (!sheet) return;
    const esc = (e: KeyboardEvent) => e.key === "Escape" && setSheet(false);
    document.addEventListener("keydown", esc);
    return () => document.removeEventListener("keydown", esc);
  }, [sheet]);

  const href = (day: string) => `/my/sales?${forDevotee ? `for=${encodeURIComponent(forDevotee)}&` : ""}date=${day}`;
  const go = (day: string, force = false) => {
    setSheet(false);
    if (day === date) return;
    // The sales form marks itself when it holds numbers that are not sent yet.
    if (!force && document.querySelector("form[data-dirty=true]")) return setAsk(day);
    setAsk(null);
    setGoing(day);
    start(() => router.push(href(day)));
  };

  const days = Array.from({ length: stripDays + 1 }, (_, i) => shift(today, -i)).filter((x) => x >= minDate);
  const fmtShort = (x: string) => { const p = parse(x); return `${WD[p.getUTCDay()]} ${p.getUTCDate()} ${MON[p.getUTCMonth()]}`; };

  // Calendar sheet: Monday-first month grid.
  const first = parse(month + "-01");
  const lead = (first.getUTCDay() + 6) % 7;
  const nDays = new Date(Date.UTC(first.getUTCFullYear(), first.getUTCMonth() + 1, 0)).getUTCDate();
  const cells: (string | null)[] = [...Array(lead).fill(null), ...Array.from({ length: nDays }, (_, i) => `${month}-${String(i + 1).padStart(2, "0")}`)];
  while (cells.length % 7) cells.push(null);
  const prevMonth = iso(new Date(Date.UTC(first.getUTCFullYear(), first.getUTCMonth() - 1, 1))).slice(0, 7);
  const nextMonth = iso(new Date(Date.UTC(first.getUTCFullYear(), first.getUTCMonth() + 1, 1))).slice(0, 7);

  return (
    <section
      className={`mb-4 overflow-hidden rounded-3xl border bg-white shadow-card ${isPast ? "border-brand-300" : "border-stone-200/80"}`}
      data-testid="date-bar"
      aria-label="Choose the day of your sales"
    >
      <div className={`flex items-center gap-3 px-4 pb-2.5 pt-3.5 ${isPast ? "bg-brand-50" : ""}`}>
        <span className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl text-white ${isPast ? "bg-brand-700" : "bg-brand-600"}`} aria-hidden>
          <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><rect x="3" y="4.5" width="18" height="16" rx="3" /><path d="M3 9.5h18M8 2.5v4M16 2.5v4" /></svg>
        </span>
        <div className="min-w-0 flex-1">
          <p className={`text-xs font-semibold ${isPast ? "text-brand-700" : "text-ink-500"}`}>
            {isPast ? `Past day · ${ago === 1 ? "yesterday" : `${ago} days ago`}` : forDevotee ? "Adding sales for" : "Adding your sales for"}
          </p>
          <p className="font-display text-lg font-extrabold leading-tight text-ink-900" data-testid="date-bar-day">{big}</p>
        </div>
        <button
          type="button"
          onClick={() => { setMonth(date.slice(0, 7)); setSheet(true); }}
          className="inline-flex min-h-11 shrink-0 items-center gap-1.5 rounded-xl border border-brand-200 bg-brand-50 px-3 text-[13px] font-bold text-brand-700 transition hover:bg-brand-100 active:scale-95"
          data-testid="pick-date"
        >
          <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" aria-hidden><path d="M6 9l6 6 6-6" /></svg>
          Pick a date
        </button>
      </div>

      <div ref={strip} className="date-strip flex snap-x gap-2 overflow-x-auto px-4 pb-3 pt-1" role="group" aria-label="Recent days">
        {days.map((day, i) => {
          const st = states[day] ?? "none";
          const on = day === date;
          const p = parse(day);
          const missed = st === "none" && i > 0;
          return (
            <button
              key={day}
              type="button"
              onClick={() => go(day)}
              aria-pressed={on}
              aria-label={`${fmtShort(day)}, ${WORD[st]}`}
              data-testid={`day-${day}`}
              className={`flex w-14 shrink-0 snap-start flex-col items-center gap-0.5 rounded-2xl py-2 transition active:scale-95 ${
                on
                  ? "bg-brand-600 text-white shadow-[0_6px_14px_-4px_rgb(217_85_18/0.55)]"
                  : missed
                    ? "border-[1.5px] border-dashed border-brand-300 bg-white text-ink-800 hover:bg-brand-50"
                    : "border border-stone-200 bg-white text-ink-800 hover:border-stone-300 hover:bg-stone-50"
              } ${going === day && pending ? "animate-pulse" : ""}`}
            >
              <span className="text-[11px] font-semibold opacity-85">{i === 0 ? "Today" : i === 1 ? "Yest." : WD[p.getUTCDay()]}</span>
              <span className="font-display text-xl font-extrabold leading-none">{p.getUTCDate()}</span>
              <span
                aria-hidden
                className={`h-2 w-2 rounded-full ${st === "none" ? `border-[1.5px] border-dashed ${on ? "border-white" : "border-ink-400"}` : on ? "bg-white" : DOT[st]}`}
              />
            </button>
          );
        })}
      </div>

      {ask && (
        <div className="mx-4 mb-3 rounded-2xl border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900" role="alert" data-testid="date-leave-ask">
          <p>You have numbers here that are not sent yet. Leave this day and open {fmtShort(ask)}? The numbers will be lost.</p>
          <div className="mt-2 flex flex-wrap gap-2">
            <button type="button" className="btn-secondary btn-sm" onClick={() => setAsk(null)}>Stay here</button>
            <button type="button" className="btn-sm rounded-xl bg-amber-600 px-3 font-semibold text-white hover:bg-amber-700" onClick={() => go(ask, true)} data-testid="date-leave-yes">Leave this day</button>
          </div>
        </div>
      )}

      <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5 border-t border-stone-100 px-4 py-2.5 text-[11.5px] text-ink-600">
        <span className="flex items-center gap-1.5"><span className="h-2 w-2 rounded-full bg-emerald-600" />Approved</span>
        <span className="flex items-center gap-1.5"><span className="h-2 w-2 rounded-full bg-blue-600" />Sent</span>
        <span className="flex items-center gap-1.5"><span className="h-2 w-2 rounded-full bg-brand-500" />Not sent</span>
        <span className="flex items-center gap-1.5"><span className="h-2 w-2 rounded-full border-[1.5px] border-dashed border-ink-400" />No sales</span>
        <span className="ml-auto text-ink-500">{limitNote}</span>
      </div>
      {isPast && (
        <div className="flex items-center justify-between gap-2 border-t border-brand-200 bg-brand-50 px-4 py-2">
          <p className="text-[13px] text-brand-800">Not this day? Go back to today.</p>
          <button type="button" onClick={() => go(today)} className="min-h-10 rounded-xl bg-brand-600 px-3 text-[13px] font-bold text-white hover:bg-brand-700" data-testid="back-to-today">
            Back to today
          </button>
        </div>
      )}

      {sheet && createPortal(
        <div className="fixed inset-0 z-[70] flex items-end justify-center sm:items-center" role="dialog" aria-modal="true" aria-labelledby="ds-title">
          <button type="button" aria-label="Close calendar" className="absolute inset-0 cursor-default bg-ink-900/45" onClick={() => setSheet(false)} />
          <div className="ds-sheet relative w-full max-w-sm rounded-t-[28px] bg-white px-5 pb-6 pt-3 shadow-2xl sm:m-4 sm:rounded-[28px]" data-testid="date-sheet">
            <div className="mx-auto mb-3 h-1.5 w-11 rounded-full bg-stone-200 sm:hidden" aria-hidden />
            <div className="flex items-center gap-2">
              <button type="button" aria-label="Previous month" disabled={prevMonth < minDate.slice(0, 7)} onClick={() => setMonth(prevMonth)} className="flex h-10 w-10 items-center justify-center rounded-full text-lg text-ink-700 hover:bg-stone-100 disabled:opacity-25">‹</button>
              <p id="ds-title" className="flex-1 text-center font-display text-lg font-extrabold text-ink-900">{MON_LONG[first.getUTCMonth()]} {first.getUTCFullYear()}</p>
              <button type="button" aria-label="Next month" disabled={nextMonth > today.slice(0, 7)} onClick={() => setMonth(nextMonth)} className="flex h-10 w-10 items-center justify-center rounded-full text-lg text-ink-700 hover:bg-stone-100 disabled:opacity-25">›</button>
              <button type="button" aria-label="Close" onClick={() => setSheet(false)} className="flex h-10 w-10 items-center justify-center rounded-full bg-stone-100 text-xl leading-none text-ink-500 hover:text-ink-900">×</button>
            </div>
            <p className="mt-1 text-center text-[13px] text-ink-500">{limitNote}</p>
            <div className="mt-3 grid grid-cols-7 gap-1 text-center text-[11px] font-bold text-ink-400" aria-hidden>
              {["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"].map((w) => <span key={w}>{w}</span>)}
            </div>
            <div className="mt-1.5 grid grid-cols-7 gap-1">
              {cells.map((c, i) => {
                if (!c) return <span key={i} />;
                const ok = c >= minDate && c <= today;
                const on = c === date;
                const st = states[c] ?? "none";
                return (
                  <button
                    key={c}
                    type="button"
                    disabled={!ok}
                    onClick={() => go(c)}
                    aria-label={`${fmtShort(c)}${ok ? `, ${WORD[st]}` : ", not available"}`}
                    aria-pressed={on}
                    className={`flex h-11 flex-col items-center justify-center gap-0.5 rounded-xl text-sm font-bold transition ${
                      on ? "bg-brand-600 text-white" : c === today ? "border-[1.5px] border-brand-400 bg-brand-50 text-ink-900" : ok ? "text-ink-900 hover:bg-stone-100" : "text-stone-300"
                    }`}
                  >
                    {Number(c.slice(8))}
                    <span aria-hidden className={`h-1.5 w-1.5 rounded-full ${st === "none" ? "" : on ? "bg-white" : DOT[st]}`} />
                  </button>
                );
              })}
            </div>
            {olderNote && <p className="mt-3 rounded-xl bg-stone-50 px-3 py-2 text-[13px] text-ink-600">{olderNote}</p>}
          </div>
        </div>,
        document.body,
      )}
    </section>
  );
}
