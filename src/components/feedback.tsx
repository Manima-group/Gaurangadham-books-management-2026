"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import { createPortal } from "react-dom";
import { submitFeedback } from "@/app/actions/feedback";
import { toast } from "./toast";
import { logoutAction } from "@/app/actions/auth";
import { FEEDBACK_TAGS, MANIMA_INSTA, MANIMA_PHONE, MANIMA_TEL, RATING_WORD } from "@/lib/feedback";
import { MANIMA_NAME, MANIMA_SITE, MANIMA_URL } from "@/lib/brand";
import { PendingButton } from "./client";

const EVENT = "gb:feedback-logout";

/**
 * Feedback popup host. Shows once per login from the 2nd login on (about 20 s after the page
 * opens), and again when the user taps Log out — until feedback is given; then never again.
 */
export function FeedbackHost({ due, loginCount, reviewUrl = null }: { due: boolean; loginCount: number; reviewUrl?: string | null }) {
  const [mode, setMode] = useState<null | "auto" | "logout">(null);
  const [mounted, setMounted] = useState(false);
  useEffect(() => setMounted(true), []);

  useEffect(() => {
    if (!due || loginCount < 2) return;
    const key = `gb-fb-asked-${loginCount}`;
    try { if (localStorage.getItem(key)) return; } catch {}
    const t = setTimeout(() => {
      // Never interrupt typing in a form.
      const el = document.activeElement;
      if (el && /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName)) return;
      try { localStorage.setItem(key, "1"); } catch {}
      setMode((m) => m ?? "auto");
    }, 20000);
    return () => clearTimeout(t);
  }, [due, loginCount]);

  useEffect(() => {
    const on = () => setMode((m) => m ?? "logout");
    window.addEventListener(EVENT, on);
    return () => window.removeEventListener(EVENT, on);
  }, []);

  if (!mounted || !mode) return null;
  return createPortal(<FeedbackDialog mode={mode} reviewUrl={reviewUrl} onClose={() => setMode(null)} />, document.body);
}

/** Log-out button: if feedback is still due, the popup comes first. */
export function LogoutButton({ feedbackDue }: { feedbackDue: boolean }) {
  return (
    <form action={logoutAction} data-allow-ro>
      <PendingButton
        pending="Logging out…"
        data-testid="logout"
        onClick={(e) => {
          if (!feedbackDue) return;
          e.preventDefault();
          window.dispatchEvent(new Event(EVENT));
        }}
        className="w-full rounded-xl px-3 py-2 text-left text-sm font-medium text-red-700 hover:bg-red-50"
      >
        ⎋ Log out
      </PendingButton>
    </form>
  );
}

function FeedbackDialog({ mode, reviewUrl, onClose }: { mode: "auto" | "logout"; reviewUrl: string | null; onClose: () => void }) {
  const [rating, setRating] = useState(0);
  const [tags, setTags] = useState<string[]>([]);
  const [comment, setComment] = useState("");
  const [anonymous, setAnonymous] = useState(false);
  const setError = (m: string) => { if (m) toast({ tone: "error", title: m }); };
  const [done, setDone] = useState(false);
  const [pending, start] = useTransition();
  const [leaving, startLeave] = useTransition();
  const first = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    first.current?.focus();
    const esc = (e: KeyboardEvent) => e.key === "Escape" && !done && later();
    document.addEventListener("keydown", esc);
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => { document.removeEventListener("keydown", esc); document.body.style.overflow = prev; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [done]);

  const finish = () => (mode === "logout" ? startLeave(() => logoutAction()) : onClose());
  function later() { finish(); }
  const toggleTag = (t: string) => setTags((a) => (a.includes(t) ? a.filter((x) => x !== t) : [...a, t]));
  const send = () => {
    if (!rating) return setError("Please tap a star rating.");
    setError("");
    start(async () => {
      const r = await submitFeedback({ rating, comment: comment.trim() || undefined, anonymous, tags });
      if (r.ok || r.error.startsWith("You have already")) setDone(true);
      else setError(r.error);
    });
  };

  return (
    <div className="fixed inset-0 z-[80] flex items-end justify-center sm:items-center" role="dialog" aria-modal="true" aria-labelledby="fb-title" data-testid="feedback-dialog">
      <div className="fb-backdrop absolute inset-0 bg-ink-900/50 backdrop-blur-[2px]" onClick={() => !done && later()} />
      {done ? (
        <div className="fb-pop relative m-4 w-full max-w-sm overflow-hidden rounded-[28px] bg-white p-6 text-center shadow-2xl" data-testid="feedback-thanks">
          <button type="button" onClick={finish} disabled={leaving} aria-label="Close" title="Close (Esc)" className="absolute right-3 top-3 z-10 flex h-9 w-9 cursor-pointer items-center justify-center rounded-full bg-white/90 text-xl leading-none text-ink-500 transition hover:bg-stone-100 hover:text-ink-900 active:scale-90" data-testid="fb-close">×</button>
          {["🎉", "✨", "🌼", "🎊", "⭐", "🌸", "✨", "🎉"].map((c, i) => (
            <span key={i} aria-hidden className="fb-confetti text-xl" style={{ left: `${8 + i * 11}%`, animationDelay: `${i * 90}ms`, ["--dx" as string]: `${(i % 2 ? 1 : -1) * (10 + i * 4)}px` }}>{c}</span>
          ))}
          <div className="mx-auto mb-4 flex h-20 w-20 items-center justify-center rounded-full bg-emerald-500 shadow-[0_0_0_10px_rgb(209_250_229)]">
            <svg viewBox="0 0 24 24" className="h-11 w-11" fill="none" stroke="white" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" aria-hidden><path className="fb-check" d="M5 12.5l4.5 4.5L19 7.5" /></svg>
          </div>
          <h2 id="fb-title" className="font-display text-2xl font-extrabold">Thank you!</h2>
          <p className="mt-1 text-ink-500">for your valuable feedback 🙏</p>
          <div className="mt-5 border-t border-dashed border-stone-200 pt-4">
            <p className="text-xs text-ink-500">This app is built by</p>
            <p className="font-display text-base font-extrabold text-navy-900">{MANIMA_NAME}</p>
            <p className="mt-1 text-[13px] text-ink-500">For any project, connect with us</p>
            <div className="mt-3 grid gap-2 text-sm font-semibold">
              <a href={MANIMA_URL} target="_blank" rel="noopener noreferrer" className="rounded-xl border border-stone-200 bg-stone-50 px-3 py-2.5 hover:bg-brand-50">🌐 {MANIMA_SITE}</a>
              <a href={MANIMA_TEL} className="rounded-xl border border-stone-200 bg-stone-50 px-3 py-2.5 hover:bg-brand-50">📞 {MANIMA_PHONE}</a>
              <a href={MANIMA_INSTA} target="_blank" rel="noopener noreferrer" className="rounded-xl border border-stone-200 bg-stone-50 px-3 py-2.5 hover:bg-brand-50">📸 Instagram @manima_stack</a>
            </div>
          </div>
          {/* Same optional invitation for every rating, tag and comment — never filtered by sentiment, no incentive. */}
          {reviewUrl && <GoogleReviewInvite url={reviewUrl} />}
          <button onClick={finish} disabled={leaving} className="btn-primary mt-5 w-full">{mode === "logout" ? (leaving ? "Logging out…" : "Done & log out") : "Done"}</button>
        </div>
      ) : (
        <div className="fb-sheet relative max-h-[92dvh] w-full max-w-md overflow-y-auto rounded-t-[28px] bg-white px-5 pb-6 pt-3 shadow-2xl sm:m-4 sm:rounded-[28px]">
          <button type="button" onClick={later} disabled={leaving} aria-label="Close" title="Close (Esc)" className="absolute right-3 top-3 z-10 flex h-9 w-9 cursor-pointer items-center justify-center rounded-full bg-white/90 text-xl leading-none text-ink-500 transition hover:bg-stone-100 hover:text-ink-900 active:scale-90" data-testid="fb-close">×</button>
          <div className="mx-auto mb-3 h-1.5 w-11 rounded-full bg-stone-200" aria-hidden />
          <h2 id="fb-title" className="text-center font-display text-xl font-extrabold leading-snug">🙏 Hare Krishna!<br />Are you loving this app?</h2>
          <p className="mt-1 text-center text-sm text-ink-500">Your rating helps us make it better for every devotee.</p>

          <div className="mt-4 flex justify-center gap-1.5" role="radiogroup" aria-label="Rating out of 5">
            {[1, 2, 3, 4, 5].map((n) => (
              <button
                key={n}
                ref={n === 1 ? first : undefined}
                type="button"
                role="radio"
                aria-checked={rating === n}
                aria-label={`${n} star${n > 1 ? "s" : ""} — ${RATING_WORD[n]}`}
                onClick={() => { setRating(n); setError(""); }}
                className={`flex h-12 w-12 items-center justify-center rounded-full text-[38px] leading-none transition ${n <= rating ? "fb-star-on text-amber-400 drop-shadow-[0_2px_6px_rgb(245_158_11/0.45)]" : "text-stone-200 hover:text-amber-200"}`}
                data-testid={`star-${n}`}
              >
                ★
              </button>
            ))}
          </div>
          <p className="mt-1 h-5 text-center text-sm font-bold text-amber-700" aria-live="polite">{rating ? `${rating} · ${RATING_WORD[rating]}` : "Tap a star"}</p>

          <p className="mt-4 text-sm font-semibold">What do you like? <span className="font-normal text-ink-500">(tap any)</span></p>
          <div className="mt-2 flex flex-wrap gap-2">
            {FEEDBACK_TAGS.map((t) => (
              <button key={t} type="button" aria-pressed={tags.includes(t)} onClick={() => toggleTag(t)}
                className={`rounded-full border px-3 py-1.5 text-[13px] transition ${tags.includes(t) ? "sel-chip border-transparent font-semibold" : "border-stone-200 text-ink-700 hover:bg-stone-50"}`}>
                {t}
              </button>
            ))}
          </div>

          <label htmlFor="fb-comment" className="mt-4 block text-sm font-semibold">Share your experience</label>
          <p className="text-xs text-ink-500">What do you like most? Any idea to make it even better? (optional)</p>
          <textarea id="fb-comment" value={comment} onChange={(e) => setComment(e.target.value)} maxLength={2000} rows={3}
            placeholder="e.g. Adding today's sales is so quick! It would be nice if…"
            className="mt-1.5 w-full rounded-2xl border border-stone-200 px-3 py-2.5 text-sm focus:border-brand-400 focus:outline-none focus:ring-2 focus:ring-brand-200" />

          <label className="mt-3 flex cursor-pointer items-center gap-2.5 text-sm">
            <input type="checkbox" checked={anonymous} onChange={(e) => setAnonymous(e.target.checked)} className="h-5 w-5 accent-brand-600" data-testid="fb-anon" />
            Send without my name (anonymous)
          </label>

          <button onClick={send} disabled={pending} className="btn-primary mt-4 w-full text-base" data-testid="fb-submit">{pending ? "Sending…" : "Submit feedback"}</button>
          <button onClick={later} disabled={leaving} className="mt-2 w-full py-2 text-sm font-semibold text-ink-500 hover:text-ink-900">
            {mode === "logout" ? (leaving ? "Logging out…" : "Maybe later — just log out") : "Maybe later"}
          </button>
        </div>
      )}
    </div>
  );
}

/** Optional link to Manima's Google review page. Opens Google in a new tab; nothing is sent or prefilled. */
export function GoogleReviewInvite({ url }: { url: string }) {
  return (
    <div className="mt-4 rounded-2xl border border-stone-200 bg-stone-50 p-3 text-left" data-testid="google-review">
      <p className="text-[13px] text-ink-700">
        Would you also like to share your experience with {MANIMA_NAME} on Google? This is optional — your honest opinion is welcome.
      </p>
      <a
        href={url}
        target="_blank"
        rel="noopener noreferrer"
        className="btn-secondary mt-2.5 w-full"
        data-testid="google-review-link"
      >
        <span aria-hidden>💬</span> Review us on Google <span className="sr-only">(opens in a new tab)</span>
      </a>
    </div>
  );
}
