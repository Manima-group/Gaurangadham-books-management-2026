"use client";

import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { markGreetingSeen, myGreeting } from "@/app/actions/greeting";
import { PRABHUPADA_IMG } from "@/lib/brand";
import { photoPosition } from "@/lib/greeting-presets";

export type GreetingView = {
  id: number;
  photo: string;
  title: string;
  titleTe: string | null;
  titleHi: string | null;
  message: string;
  verse: string | null;
  showPrabhupada: boolean;
};

/**
 * Shows today's festival greeting once per person. Waits for the opening intro to finish and for the
 * picture to load, and is marked as seen only when it is really on screen.
 */
const RECHECK_MS = 60_000;

export function GreetingHost({ greeting: first, firstName, userId }: { greeting: GreetingView | null; firstName: string; userId: string }) {
  const [later, setLater] = useState<GreetingView | null>(null);
  const greeting = first ?? later;

  // An installed app often stays open in the background for days: when it comes back to the front, ask again.
  useEffect(() => {
    let last = Date.now();
    const back = () => {
      if (document.visibilityState !== "visible" || Date.now() - last < RECHECK_MS) return;
      last = Date.now();
      myGreeting().then((g) => { if (g) setLater(g); }).catch(() => {});
    };
    document.addEventListener("visibilitychange", back);
    window.addEventListener("pageshow", back);
    return () => { document.removeEventListener("visibilitychange", back); window.removeEventListener("pageshow", back); };
  }, []);

  const [open, setOpen] = useState<GreetingView | null>(null);
  const shown = useRef<number | null>(null); // a layout refresh must not open the same greeting again

  useEffect(() => {
    if (!greeting || shown.current === greeting.id) return;
    // Also remembered on this phone: a page saved for offline use still carries the greeting it was saved with.
    const key = `gb-greeting-${greeting.id}-${userId}`;
    try { if (localStorage.getItem(key)) return; } catch {}
    let stop = false;
    let t: ReturnType<typeof setTimeout>;
    const img = new Image();
    let tries = 0;
    const show = () => {
      if (stop) return;
      const el = document.activeElement;
      const busy =
        (!!document.getElementById("intro-splash") && !document.documentElement.classList.contains("no-splash")) ||
        !!document.querySelector('[role="dialog"][aria-modal="true"]') ||
        (!!el && /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName)); // never interrupt typing
      if (busy) { t = setTimeout(show, 400); return; }
      shown.current = greeting.id;
      setOpen(greeting);
      try { localStorage.setItem(key, "1"); } catch {}
      void markGreetingSeen(greeting.id).catch(() => {});
    };
    img.onload = show;
    img.onerror = () => { if (!stop && ++tries < 3) t = setTimeout(() => { img.src = `${greeting.photo}?r=${tries}`; }, 3000); };
    img.src = greeting.photo;
    return () => { stop = true; clearTimeout(t); };
  }, [greeting, userId]);

  if (!open) return null;
  return <GreetingDialog g={open} firstName={firstName} onClose={() => setOpen(null)} />;
}

const PETALS = Array.from({ length: 20 }, (_, i) => ({
  left: `${(i % 2) * 68 + ((i * 53) % 30)}%`, // only at the sides, so the Lordships' faces stay clear
  background: ["#f26b1d", "#ffb020", "#e0455e"][i % 3],
  animationDuration: `${5 + ((i * 7) % 5)}s`,
  animationDelay: `${((i * 43) % 600) / 100}s`,
  ["--dx" as string]: `${((i * 37) % 40) - 20}px`,
}));

const r1 = (n: number) => Math.round(n * 10) / 10;

function Bead({ x, y, i, r }: { x: number; y: number; i: number; r: number }) {
  return (
    <>
      <circle cx={r1(x)} cy={r1(y)} r={r} fill={i % 5 === 4 ? "#fff3d0" : i % 2 ? "#ffb020" : "#f26b1d"} />
      <circle cx={r1(x)} cy={r1(y)} r={r1(r * 0.45)} fill="#000" fillOpacity={0.1} />
    </>
  );
}

function Garland() {
  return (
    <svg className="pointer-events-none absolute inset-x-0 top-0 w-full" viewBox="0 0 360 130" aria-hidden>
      {[0, 1, 2].flatMap((a) => Array.from({ length: 14 }, (_, i) => { const u = i / 13; return <Bead key={`${a}-${i}`} x={a * 120 + u * 120} y={2 + 4 * u * (1 - u) * 36} i={i} r={6} />; }))}
      {[[12, 104], [120, 40], [240, 40], [348, 92]].map(([x, n], j) => (
        <g key={x} className="gg-sway" style={{ transformOrigin: `${x}px 0`, animationDelay: `-${j * 0.8}s` }}>
          {Array.from({ length: Math.ceil((n - 4) / 10) }, (_, i) => <Bead key={i} x={x} y={4 + i * 10} i={i} r={5.5} />)}
          <path d={`M${x} ${n}q-9 9 0 24q9-15 0-24`} fill="#3f7d3a" />
        </g>
      ))}
    </svg>
  );
}

/** The greeting itself. Full screen on a phone, a tall card on a computer. */
export function GreetingDialog({ g, firstName, onClose }: { g: GreetingView; firstName: string; onClose: () => void }) {
  const ok = useRef<HTMLButtonElement>(null);
  const close = useRef(onClose);
  close.current = onClose;
  useEffect(() => {
    const before = document.activeElement as HTMLElement | null;
    ok.current?.focus({ preventScroll: true });
    const key = (e: KeyboardEvent) => e.key === "Escape" && close.current();
    document.addEventListener("keydown", key);
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => { document.removeEventListener("keydown", key); document.body.style.overflow = prev; before?.focus?.({ preventScroll: true }); };
  }, []);

  return createPortal(
    <div className="fixed inset-0 z-[85] flex items-center justify-center" role="dialog" aria-modal="true" aria-labelledby="gg-title" data-greeting data-testid="greeting">
      <div className="fb-backdrop absolute inset-0 bg-ink-900/70" onClick={onClose} />
      <div className="gg-card relative flex h-dvh w-full flex-col overflow-hidden bg-[#fffaf1] sm:h-[min(780px,94dvh)] sm:max-w-[420px] sm:rounded-[32px] sm:shadow-2xl">
        <div className="relative min-h-[150px] flex-1 overflow-hidden">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={g.photo} alt={g.title} className="gg-photo absolute inset-0 h-full w-full object-cover" style={{ objectPosition: photoPosition(g.photo) }} />
        </div>
        <Garland />
        {PETALS.map((s, i) => <i key={i} aria-hidden className="gg-petal" style={s} />)}
        <div className={`gg-words relative -mt-10 flex max-h-[68%] shrink-0 flex-col items-center bg-[#fffaf1] px-5 pb-[max(1.1rem,env(safe-area-inset-bottom))] text-center text-[#4a1d0c] ${g.showPrabhupada ? "pt-[66px]" : "pt-8"}`}>
          {g.showPrabhupada && (
            <div className="gg-guru absolute left-1/2 top-[-64px] h-32 w-32">
              <svg viewBox="0 0 128 128" className="gg-ring absolute inset-0" aria-hidden>
                {Array.from({ length: 30 }, (_, i) => { const a = (i * Math.PI) / 15; return <Bead key={i} x={64 + 57 * Math.cos(a)} y={64 + 57 * Math.sin(a)} i={i} r={6.4} />; })}
              </svg>
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={PRABHUPADA_IMG} alt="Srila Prabhupada" className="absolute left-3 top-3 h-[104px] w-[104px] rounded-full border-[3px] border-[#ffe08a] object-cover" />
            </div>
          )}
          <div className="min-h-0 w-full overflow-y-auto">
            <p className="text-sm font-semibold text-[#9a3a10]">Hare Krishna, {firstName} 🙏</p>
            <h2 id="gg-title" className="mt-0.5 text-balance text-[28px] font-extrabold leading-tight text-[#a3320b]">{g.title}</h2>
            {g.titleTe && <p lang="te" className="mt-1 text-[15px] font-semibold leading-normal text-[#7a3c12]">{g.titleTe}</p>}
            {g.titleHi && <p lang="hi" className="text-[15px] font-semibold leading-normal text-[#7a3c12]">{g.titleHi}</p>}
            <p className="mt-1.5 text-pretty text-[15px] leading-normal">{g.message}</p>
            {g.verse && <p className="mt-1.5 text-[13px] italic leading-normal text-[#6b4630]">{g.verse}</p>}
          </div>
          <button ref={ok} type="button" onClick={onClose} className="btn-primary mt-3 w-full shrink-0 text-base" data-testid="greeting-ok">Hare Krishna 🙏</button>
        </div>
        <button type="button" onClick={onClose} aria-label="Close" title="Close (Esc)" className="absolute right-3 top-[max(0.75rem,env(safe-area-inset-top))] z-10 flex h-11 w-11 items-center justify-center rounded-full bg-[#fffaf1] text-2xl leading-none text-[#4a1d0c] shadow active:scale-90" data-testid="greeting-close">×</button>
      </div>
    </div>,
    document.body,
  );
}
