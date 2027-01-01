"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import { createPortal } from "react-dom";
import { logPopupEvent, submitFeedback, type PopupEvent } from "@/app/actions/feedback";
import { toast } from "./toast";
import { logoutAction } from "@/app/actions/auth";
import { FEEDBACK_TAGS, MANIMA_INSTA, MANIMA_PHONE, MANIMA_TEL, RATING_WORD } from "@/lib/feedback";
import { MANIMA_NAME, MANIMA_SITE, MANIMA_URL } from "@/lib/brand";
import { PendingButton } from "./client";
import { LineIcon } from "./nav";

const EVENT = "gb:feedback-logout";

/** Popup tracking: fire and forget, never waits or fails the popup. */
const track = (e: PopupEvent) => { void logPopupEvent(e).catch(() => {}); };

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
    let t: ReturnType<typeof setTimeout>;
    const ask = () => {
      // A festival greeting is open: wait until it is closed.
      if (document.querySelector("[data-greeting]")) { t = setTimeout(ask, 10000); return; }
      // Never interrupt typing in a form.
      const el = document.activeElement;
      if (el && /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName)) return;
      try { localStorage.setItem(key, "1"); } catch {}
      setMode((m) => m ?? "auto");
    };
    t = setTimeout(ask, 20000);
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
/** Log out. `icon`: the side menu's button (door + person walking out + arrow, small "Log out" under it). */
export function LogoutButton({ feedbackDue, icon }: { feedbackDue: boolean; icon?: boolean }) {
  return (
    <form action={logoutAction} data-allow-ro>
      <PendingButton
        pending={icon ? "…" : "Logging out…"}
        data-testid="logout"
        title="Log out"
        onClick={(e) => {
          if (!feedbackDue) return;
          e.preventDefault();
          window.dispatchEvent(new Event(EVENT));
        }}
        className={
          icon
            ? "flex w-[60px] flex-col items-center justify-center gap-px rounded-xl border border-red-200 bg-red-50 px-0 pb-0.5 pt-[3px] text-red-700 transition hover:border-red-300 hover:bg-red-100 active:scale-95"
            : "w-full rounded-xl px-3 py-2 text-left text-sm font-medium text-red-700 hover:bg-red-50"
        }
      >
        {icon ? (
          <>
            <LineIcon name="logout" size={22} />
            <span className="text-[11.5px] font-semibold leading-[1.15]">Log out</span>
          </>
        ) : (
          "⎋ Log out"
        )}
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
  const counted = useRef(false);

  // Counted once per popup (the ref survives React's dev double-run).
  useEffect(() => {
    if (counted.current) return;
    counted.current = true;
    track({ kind: "shown", via: mode === "logout" ? "logout" : "login" });
  }, [mode]);

  useEffect(() => {
    first.current?.focus();
    const esc = (e: KeyboardEvent) => e.key === "Escape" && !done && later("close");
    document.addEventListener("keydown", esc);
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => { document.removeEventListener("keydown", esc); document.body.style.overflow = prev; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [done]);

  const finish = () => (mode === "logout" ? startLeave(() => logoutAction()) : onClose());
  /** Skipped without feedback: at log out that means "logged out", otherwise "ignored" (Maybe later / × / Esc / outside tap). */
  function later(how: "later" | "close" = "later") {
    if (leaving) return;
    if (mode === "logout") {
      startLeave(async () => {
        await logPopupEvent({ kind: "logout" }).catch(() => {});
        await logoutAction();
      });
      return;
    }
    track({ kind: "dismissed", via: how });
    onClose();
  }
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
      <div className="fb-backdrop absolute inset-0 bg-ink-900/50 backdrop-blur-[2px]" onClick={() => !done && later("close")} />
      {done ? (
        <div className="fb-pop relative m-4 max-h-[92dvh] w-full max-w-sm overflow-y-auto overflow-x-hidden rounded-[28px] bg-white p-6 text-center shadow-2xl" data-testid="feedback-thanks">
          <button type="button" onClick={finish} disabled={leaving} aria-label="Close" title="Close (Esc)" className="absolute right-3 top-3 z-10 flex h-9 w-9 cursor-pointer items-center justify-center rounded-full bg-white/90 text-xl leading-none text-ink-500 transition hover:bg-stone-100 hover:text-ink-900 active:scale-90" data-testid="fb-close">×</button>
          {["🎉", "✨", "🌼", "🎊", "⭐", "🌸", "✨", "🎉"].map((c, i) => (
            <span key={i} aria-hidden className="fb-confetti text-xl" style={{ left: `${8 + i * 11}%`, animationDelay: `${i * 90}ms`, ["--dx" as string]: `${(i % 2 ? 1 : -1) * (10 + i * 4)}px` }}>{c}</span>
          ))}
          <div className="mx-auto mb-4 flex h-20 w-20 items-center justify-center rounded-full bg-emerald-500 shadow-[0_0_0_10px_rgb(209_250_229)]">
            <svg viewBox="0 0 24 24" className="h-11 w-11" fill="none" stroke="white" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" aria-hidden><path className="fb-check" d="M5 12.5l4.5 4.5L19 7.5" /></svg>
          </div>
          <h2 id="fb-title" className="font-display text-2xl font-extrabold">Thank you!</h2>
          <p className="mt-1 text-ink-500">for your valuable feedback 🙏</p>
          {/* Same optional invitation for every rating, tag and comment — never filtered by sentiment, no incentive. */}
          {reviewUrl && <GoogleReviewInvite url={reviewUrl} onOpen={() => track({ kind: "google" })} />}
          <div className="mt-4 border-t border-dashed border-stone-200 pt-3">
            <p className="text-xs text-ink-500">This app is built by <b className="text-navy-900">{MANIMA_NAME}</b> · for any project, connect with us</p>
            <div className="mt-2.5 grid grid-cols-3 gap-2 text-[12.5px] font-semibold text-ink-800">
              <a href={MANIMA_URL} target="_blank" rel="noopener noreferrer" title={MANIMA_SITE} className="ct-btn flex flex-col items-center gap-1.5 rounded-2xl border border-stone-200 bg-white px-1 py-2.5 hover:border-blue-200 hover:bg-blue-50" style={{ animationDelay: "1.5s" }} data-testid="manima-site">
                <span className="ct-icon flex h-10 w-10 items-center justify-center rounded-full bg-gradient-to-br from-sky-500 to-blue-700 text-white shadow-md" style={{ animationDelay: "2.4s" }} aria-hidden>
                  <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><circle cx="12" cy="12" r="9" /><path d="M3 12h18M12 3c2.5 2.6 3.8 5.6 3.8 9s-1.3 6.4-3.8 9c-2.5-2.6-3.8-5.6-3.8-9S9.5 5.6 12 3z" /></svg>
                </span>
                Website
              </a>
              <a href={MANIMA_TEL} title={MANIMA_PHONE} className="ct-btn flex flex-col items-center gap-1.5 rounded-2xl border border-stone-200 bg-white px-1 py-2.5 hover:border-emerald-200 hover:bg-emerald-50" style={{ animationDelay: "1.62s" }} data-testid="manima-call">
                <span className="ct-ring relative flex h-10 w-10 items-center justify-center rounded-full bg-gradient-to-br from-emerald-400 to-emerald-600 text-white shadow-md" aria-hidden>
                  <svg className="ct-phone" width="19" height="19" viewBox="0 0 24 24" fill="currentColor"><path d="M6.6 10.8a15.1 15.1 0 0 0 6.6 6.6l2.2-2.2a1 1 0 0 1 1-.25 11.4 11.4 0 0 0 3.6.57 1 1 0 0 1 1 1V20a1 1 0 0 1-1 1A17 17 0 0 1 3 4a1 1 0 0 1 1-1h3.5a1 1 0 0 1 1 1c0 1.25.2 2.45.57 3.57a1 1 0 0 1-.25 1z" /></svg>
                </span>
                Call
              </a>
              <a href={MANIMA_INSTA} target="_blank" rel="noopener noreferrer" title="Instagram @manima_stack" className="ct-btn flex flex-col items-center gap-1.5 rounded-2xl border border-stone-200 bg-white px-1 py-2.5 hover:border-pink-200 hover:bg-pink-50" style={{ animationDelay: "1.74s" }} data-testid="manima-insta">
                <span className="ct-icon flex h-10 w-10 items-center justify-center rounded-full bg-[radial-gradient(circle_at_30%_107%,#fdf497_0%,#fd5949_45%,#d6249f_60%,#285aeb_90%)] text-white shadow-md" style={{ animationDelay: "2.8s" }} aria-hidden>
                  <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><rect x="3.5" y="3.5" width="17" height="17" rx="5" /><circle cx="12" cy="12" r="4" /><circle cx="17.2" cy="6.8" r="1" fill="currentColor" stroke="none" /></svg>
                </span>
                Instagram
              </a>
            </div>
            <p className="mt-1.5 text-[12px] text-ink-500">{MANIMA_SITE} · {MANIMA_PHONE}</p>
          </div>
          <button onClick={finish} disabled={leaving} className="btn-primary mt-4 w-full">{mode === "logout" ? (leaving ? "Logging out…" : "Done & log out") : "Done"}</button>
        </div>
      ) : (
        <div className="fb-sheet relative max-h-[92dvh] w-full max-w-md overflow-y-auto rounded-t-[28px] bg-white px-5 pb-6 pt-3 shadow-2xl sm:m-4 sm:rounded-[28px]">
          <button type="button" onClick={() => later("close")} disabled={leaving} aria-label="Close" title="Close (Esc)" className="absolute right-3 top-3 z-10 flex h-9 w-9 cursor-pointer items-center justify-center rounded-full bg-white/90 text-xl leading-none text-ink-500 transition hover:bg-stone-100 hover:text-ink-900 active:scale-90" data-testid="fb-close">×</button>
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
          <button onClick={() => later("later")} disabled={leaving} data-testid="fb-later" className="mt-2 w-full py-2 text-sm font-semibold text-ink-500 hover:text-ink-900">
            {mode === "logout" ? (leaving ? "Logging out…" : "Maybe later — just log out") : "Maybe later"}
          </button>
        </div>
      )}
    </div>
  );
}

/**
 * Optional link to Manima's Google review page, made to stand out: a turning Google-colour border,
 * stars that pop in, and a big button with a soft shine and pulse. Opens Google in a new tab;
 * nothing is sent or prefilled, and it is the same for every rating.
 */
export function GoogleReviewInvite({ url, onOpen }: { url: string; onOpen?: () => void }) {
  return (
    <div className="gr-rise relative mt-5 overflow-hidden rounded-3xl p-[3px]" data-testid="google-review">
      <div aria-hidden className="gr-ring absolute -top-[150%] left-[-50%] h-[400%] w-[200%] bg-[conic-gradient(#4285f4_0_25%,#ea4335_0_50%,#fbbc05_0_75%,#34a853_0_100%)]" />
      <div className="relative rounded-[21px] bg-gradient-to-b from-[#f3f7ff] to-white px-4 pb-3.5 pt-4 text-center">
        <div className="flex justify-center gap-1 text-[30px] leading-none text-[#fbbc05]" aria-hidden>
          {[0, 1, 2, 3, 4].map((i) => (
            <span key={i} className="gr-star" style={{ animationDelay: `${0.9 + i * 0.12}s` }}>★</span>
          ))}
        </div>
        <p className="mt-2 font-display text-lg font-extrabold leading-snug text-ink-900">Liked the app? Tell others on Google</p>
        <p className="mt-1.5 text-[13px] leading-relaxed text-ink-700">
          A short review of {MANIMA_NAME} helps other temples and teams find this app. This is optional — your honest opinion is welcome.
        </p>
        <p className="mt-3 flex items-center justify-center gap-1.5 text-xs font-bold text-[#1a56db]" aria-hidden>
          <svg className="gr-bob" width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round"><path d="M12 4v15M6 13l6 6 6-6" /></svg>
          Tap here
        </p>
        <a
          href={url}
          target="_blank"
          rel="noopener noreferrer"
          onClick={onOpen}
          className="gr-btn mt-1.5 flex min-h-[54px] items-center justify-center gap-2.5 rounded-2xl bg-[#1a56db] px-4 text-base font-bold text-white transition hover:bg-[#1646b8] focus:outline-none focus-visible:ring-4 focus-visible:ring-blue-200 active:scale-[0.98]"
          data-testid="google-review-link"
        >
          <span className="flex h-[30px] w-[30px] shrink-0 items-center justify-center rounded-full bg-white" aria-hidden>
            <svg width="18" height="18" viewBox="0 0 48 48"><path fill="#EA4335" d="M24 9.5c3.5 0 6.6 1.2 9 3.5l6.7-6.7C35.6 2.4 30.2 0 24 0 14.6 0 6.6 5.4 2.7 13.3l7.8 6C12.4 13.6 17.7 9.5 24 9.5z" /><path fill="#4285F4" d="M46.1 24.6c0-1.6-.1-3.1-.4-4.6H24v9h12.4c-.5 2.9-2.2 5.3-4.6 7l7.4 5.7c4.3-4 6.9-9.9 6.9-17.1z" /><path fill="#FBBC05" d="M10.5 28.7c-.5-1.4-.8-3-.8-4.7s.3-3.2.8-4.7l-7.8-6C1 16.6 0 20.2 0 24s1 7.4 2.7 10.7l7.8-6z" /><path fill="#34A853" d="M24 48c6.5 0 11.9-2.1 15.9-5.8l-7.4-5.7c-2.1 1.4-4.8 2.3-8.5 2.3-6.3 0-11.6-4.1-13.5-9.8l-7.8 6C6.6 42.6 14.6 48 24 48z" /></svg>
          </span>
          Review us on Google
          <span aria-hidden>↗</span>
          <span className="sr-only">(opens in a new tab)</span>
        </a>
        <p className="mt-2 text-[11.5px] text-ink-500">Opens Google · takes about 30 seconds · optional</p>
      </div>
    </div>
  );
}
