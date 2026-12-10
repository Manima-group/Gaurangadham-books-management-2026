"use client";

import Link from "next/link";
import { useEffect, useState, useSyncExternalStore } from "react";

/**
 * One app-wide toast system. Every "saved", "sent", "could not…" message goes through `toast()`
 * and appears in the same place (top-right on wide screens, top of the screen on phones), floats
 * above the page so nothing shifts, and fades out on its own. A thin bar along the bottom of the
 * toast shrinks to show how long it stays; hovering or focusing it pauses the timer.
 */
export type ToastTone = "success" | "error" | "info" | "warn";
export type ToastInput = {
  tone?: ToastTone;
  title: string;
  detail?: string;
  next?: { label: string; href: string };
  /** Milliseconds on screen. Defaults: 4.5 s for good news, 8 s for problems, longer for long text. */
  duration?: number;
};
type Toast = Required<Pick<ToastInput, "tone" | "title" | "duration">> & Omit<ToastInput, "tone" | "title" | "duration"> & { id: number };

const MAX = 3;
let seq = 0;
let items: Toast[] = [];
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((l) => l());

export function toast(input: ToastInput) {
  const tone = input.tone ?? "info";
  const words = `${input.title} ${input.detail ?? ""}`.split(/\s+/).length;
  const base = tone === "error" || tone === "warn" ? 8000 : 4500;
  const duration = input.duration ?? Math.min(12000, base + Math.max(0, words - 12) * 250);
  const t: Toast = { ...input, tone, duration, id: ++seq };
  // Same message again (e.g. a double tap): replace it instead of stacking a copy.
  items = [...items.filter((x) => !(x.title === t.title && x.tone === t.tone)), t].slice(-MAX);
  emit();
  return t.id;
}
export function dismissToast(id: number) {
  items = items.filter((x) => x.id !== id);
  emit();
}

const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => listeners.delete(l);
};
const snapshot = () => items;
const empty: Toast[] = [];

const STYLE: Record<ToastTone, { icon: string; ring: string; iconBg: string; bar: string }> = {
  success: { icon: "✓", ring: "ring-emerald-200", iconBg: "bg-emerald-100 text-emerald-700", bar: "bg-emerald-500" },
  error: { icon: "!", ring: "ring-red-200", iconBg: "bg-red-100 text-red-700", bar: "bg-red-500" },
  warn: { icon: "!", ring: "ring-amber-200", iconBg: "bg-amber-100 text-amber-800", bar: "bg-amber-500" },
  info: { icon: "i", ring: "ring-sky-200", iconBg: "bg-sky-100 text-sky-700", bar: "bg-sky-500" },
};

/** Mounted once in the root layout. */
export function Toaster() {
  const list = useSyncExternalStore(subscribe, snapshot, () => empty);
  return (
    <div
      aria-live="polite"
      className="pointer-events-none fixed inset-x-3 top-[calc(0.75rem+env(safe-area-inset-top))] z-[90] flex flex-col items-stretch gap-2 sm:inset-x-auto sm:right-5 sm:top-5 sm:w-[380px]"
      data-testid="toaster"
    >
      {list.map((t) => (
        <ToastCard key={t.id} t={t} />
      ))}
    </div>
  );
}

function ToastCard({ t }: { t: Toast }) {
  const [paused, setPaused] = useState(false);
  const [leaving, setLeaving] = useState(false);
  const s = STYLE[t.tone];
  const close = () => setLeaving(true);
  useEffect(() => {
    if (!leaving) return;
    const k = setTimeout(() => dismissToast(t.id), 180);
    return () => clearTimeout(k);
  }, [leaving, t.id]);
  return (
    <div
      role={t.tone === "error" ? "alert" : "status"}
      data-testid="toast"
      data-tone={t.tone}
      onMouseEnter={() => setPaused(true)}
      onMouseLeave={() => setPaused(false)}
      onFocus={() => setPaused(true)}
      onBlur={() => setPaused(false)}
      className={`toast-card pointer-events-auto relative overflow-hidden rounded-2xl bg-white/95 shadow-lift ring-1 backdrop-blur ${s.ring} ${leaving ? "toast-out" : "toast-in"}`}
    >
      <div className="flex items-start gap-3 py-3 pl-3.5 pr-2">
        <span aria-hidden className={`mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-[13px] font-extrabold ${s.iconBg}`}>
          {s.icon}
        </span>
        <div className="min-w-0 flex-1 text-sm">
          <p className="font-semibold leading-snug text-ink-900">{t.title}</p>
          {t.detail && <p className="mt-0.5 leading-snug text-ink-600">{t.detail}</p>}
          {t.next && (
            <Link href={t.next.href} onClick={close} className="mt-1.5 inline-block font-semibold text-brand-700 underline-offset-2 hover:underline">
              {t.next.label} →
            </Link>
          )}
        </div>
        <button
          type="button"
          onClick={close}
          aria-label="Close message"
          className="flex h-8 w-8 shrink-0 cursor-pointer items-center justify-center rounded-full text-lg leading-none text-ink-400 transition hover:bg-stone-100 hover:text-ink-700 active:scale-90"
        >
          ×
        </button>
      </div>
      <span
        aria-hidden
        className={`toast-bar absolute inset-x-0 bottom-0 h-1 origin-left ${s.bar}`}
        style={{ animationDuration: `${t.duration}ms`, animationPlayState: paused || leaving ? "paused" : "running" }}
        onAnimationEnd={close}
      />
    </div>
  );
}
