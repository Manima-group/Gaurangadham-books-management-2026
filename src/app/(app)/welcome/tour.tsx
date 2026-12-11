"use client";

import Link from "next/link";
import { Fragment, useState } from "react";
import { finishOnboarding } from "@/app/actions/auth";
import { PendingButton } from "@/components/client";

export type TourStep = {
  icon: string;
  title: string;
  body: string;
  /** Where to tap, shown like breadcrumbs: ["☰ Menu", "Books", "📦 Book Stock", "📥 Receive Books"]. */
  path?: string[];
  /** The page itself, for "Open this page". */
  href?: string;
  /** The taps on that page, in the button's own words. */
  how?: string[];
};

export function Tour({ steps, roleTitle }: { steps: TourStep[]; roleTitle: string }) {
  const [i, setI] = useState(0);
  const s = steps[i];
  const last = i === steps.length - 1;
  return (
    <div className="rounded-2xl border border-stone-200 bg-white p-6 shadow-sm">
      <div className="mb-4 flex items-center justify-between text-sm text-ink-500">
        <span>
          Step {i + 1} of {steps.length}
        </span>
        <span>{roleTitle}</span>
      </div>
      <div className="mb-5 h-2 rounded-full bg-stone-100" aria-hidden>
        <div className="h-2 rounded-full bg-brand-500 transition-all" style={{ width: `${((i + 1) / steps.length) * 100}%` }} />
      </div>
      <div className="min-h-44 text-center" aria-live="polite">
        <div className="text-5xl" aria-hidden>{s.icon}</div>
        <h2 className="mt-3 text-xl font-bold">{s.title}</h2>
        <p className="mx-auto mt-2 max-w-md text-ink-700">{s.body}</p>
      </div>
      {s.path && (
        <div className="mt-5 rounded-xl border border-brand-200 bg-brand-50/60 p-3 text-left" data-testid="tour-path">
          <p className="text-[11px] font-bold uppercase tracking-wider text-brand-800">Where to tap</p>
          <ol className="mt-1.5 flex flex-wrap items-center gap-x-1.5 gap-y-1.5 text-sm" aria-label="Where to tap">
            {s.path.map((p, k) => (
              <Fragment key={k}>
                {k > 0 && <li aria-hidden className="text-ink-400">›</li>}
                <li className={`rounded-lg px-2 py-0.5 ring-1 ${k === s.path!.length - 1 ? "bg-brand-600 font-semibold text-white ring-brand-600" : "bg-white font-medium text-ink-800 ring-stone-200"}`}>{p}</li>
              </Fragment>
            ))}
          </ol>
          {s.how && (
            <ul className="mt-3 space-y-1 text-sm text-ink-700">
              {s.how.map((h, k) => (
                <li key={k} className="flex gap-2"><span aria-hidden className="text-brand-600">•</span><span>{h}</span></li>
              ))}
            </ul>
          )}
          {s.href && (
            <Link href={s.href} className="mt-3 inline-block text-sm font-semibold text-brand-700 hover:underline">Open this page now →</Link>
          )}
        </div>
      )}
      <div className="mt-6 flex flex-col-reverse gap-2 sm:flex-row sm:justify-between">
        {i > 0 ? (
          <button type="button" className="btn-secondary" onClick={() => setI(i - 1)}>
            ← Back
          </button>
        ) : (
          <span aria-hidden className="hidden sm:block" />
        )}
        {last ? (
          <form action={finishOnboarding}>
            <PendingButton pending="Opening the app…" className="btn-primary w-full">Start using the app →</PendingButton>
          </form>
        ) : (
          <button type="button" className="btn-primary" onClick={() => setI(i + 1)}>
            Next →
          </button>
        )}
      </div>
      {!last && (
        <form action={finishOnboarding} className="mt-3 text-center">
          <PendingButton className="tap text-sm text-ink-500 underline hover:text-ink-900">Skip the tour</PendingButton>
        </form>
      )}
    </div>
  );
}
