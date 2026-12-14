"use client";

import { useState } from "react";
import { receiveBooks } from "@/app/actions/stock";
import { ActionForm, SubmitButton } from "@/components/client";
import { Field } from "@/components/ui";

type Book = { id: number; title: string; language: string };

export function ReceiveForm({ books, dhams, today, isAdmin, dhamName }: { books: Book[]; dhams: { id: number; name: string }[]; today: string; isAdmin: boolean; dhamName?: string | null }) {
  const [review, setReview] = useState(false);
  const [v, setV] = useState({ bookId: "", qty: "", destination: "central", source: "" });
  const book = books.find((b) => String(b.id) === v.bookId);
  const place = isAdmin ? (v.destination === "central" ? "the Central Store" : dhams.find((d) => String(d.id) === v.destination)?.name) : dhamName;
  return (
    <ActionForm action={async (s, fd) => { const r = await receiveBooks(s, fd); setReview(false); if (r.status === "success") setV({ bookId: "", qty: "", destination: v.destination, source: v.source }); return r; }}>
      {(s) => (
        <>
          <div className={review ? "hidden" : "space-y-4"}>
            <Field label="1. Which book arrived?" htmlFor="bookId" error={s.fieldErrors?.bookId}>
              <select id="bookId" name="bookId" className="field-input" value={v.bookId} onChange={(e) => setV({ ...v, bookId: e.target.value })}>
                <option value="">Choose a book…</option>
                {books.map((b) => <option key={b.id} value={b.id}>{b.title} ({b.language})</option>)}
              </select>
            </Field>
            <Field label="2. How many copies arrived?" htmlFor="qty" error={s.fieldErrors?.qty} help="Count the copies in the boxes before entering.">
              <input id="qty" name="qty" inputMode="numeric" pattern="[0-9]*" className="field-input text-lg font-bold" value={v.qty} onChange={(e) => setV({ ...v, qty: e.target.value.replace(/\D/g, "") })} />
            </Field>
            {isAdmin && (
              <Field label="Where did they arrive?" htmlFor="destination" help="Choose Central Store if the books came to the main office. Choose a Dham if they were delivered straight to it.">
                <select id="destination" name="destination" className="field-input" value={v.destination} onChange={(e) => setV({ ...v, destination: e.target.value, source: (e.target.value === "central" && v.source === "dham_own") || (e.target.value !== "central" && v.source === "external_central") ? "" : v.source })}>
                  <option value="central">Central Store</option>
                  {dhams.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
                </select>
              </Field>
            )}
            <fieldset>
              <legend className="mb-1.5 text-sm font-semibold text-ink-900">Where did these books come from?</legend>
              <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
                {[
                  ["temple_store", "🛕 Temple Store"],
                  ["external_central", "📦 External"],
                  ["dham_own", "🏠 Dham's own books"],
                ].filter(([val]) => (val !== "external_central" || (isAdmin && v.destination === "central")) && (val !== "dham_own" || !isAdmin || v.destination !== "central")).map(([val, l]) => (
                  <label key={val} data-testid={`source-${val}`} className={`flex min-h-12 cursor-pointer items-center justify-center rounded-xl border text-sm font-semibold ${v.source === val ? "border-brand-500 bg-brand-50 text-brand-800 ring-2 ring-brand-200" : "border-stone-300 bg-white"}`}>
                    <input type="radio" name="source" value={val} checked={v.source === val} onChange={() => setV({ ...v, source: val })} className="sr-only" />
                    {l}
                  </label>
                ))}
              </div>
              {s.fieldErrors?.source && <p className="mt-1 text-sm font-medium text-red-700">{s.fieldErrors.source}</p>}
              {v.source === "dham_own"
                ? <p className="mt-1 rounded-lg bg-amber-50 px-2.5 py-1.5 text-xs text-amber-900 ring-1 ring-amber-200" data-testid="own-note">The Dham&apos;s own books (for example last year&apos;s stock). They count in all book totals and sales, but their money stays with the Dham and is not owed to the temple. They are given out and sold first.</p>
                : <p className="mt-1 text-xs text-ink-500">Saved with these copies so every report can show their origin. Devotees never see it.</p>}
            </fieldset>
            <Field label="3. Date received" htmlFor="date" error={s.fieldErrors?.date}>
              <input id="date" type="date" name="date" defaultValue={today} max={today} className="field-input" />
            </Field>
            <Field label="4. Reference" htmlFor="reference" optional help="For example the invoice or delivery challan number.">
              <input id="reference" name="reference" className="field-input" />
            </Field>
            <Field label="Note" htmlFor="note" optional>
              <input id="note" name="note" className="field-input" placeholder="e.g. 2 boxes, delivered by BBT van" />
            </Field>
            <button type="button" className="btn-primary w-full sm:w-auto" disabled={!v.bookId || !(Number(v.qty) > 0) || !v.source} onClick={() => setReview(true)}>
              Review →
            </button>
          </div>
          {review && (
            <div className="space-y-4">
              <div className="rounded-2xl border border-brand-200 bg-brand-50/60 p-4">
                <p className="text-sm text-ink-500">5. Please confirm</p>
                <p className="mt-1 text-lg font-semibold">
                  Receive <span className="text-brand-800">{Number(v.qty).toLocaleString("en-IN")} copies</span> of {book?.title} ({book?.language}) at {place}?
                  <span className="mt-1 block text-sm font-normal text-ink-700">Source: {v.source === "temple_store" ? "Temple Store" : v.source === "dham_own" ? `${place}'s own books (money stays with the Dham)` : "External"}</span>
                </p>
              </div>
              <div className="flex flex-col-reverse gap-2 sm:flex-row">
                <button type="button" className="btn-secondary" onClick={() => setReview(false)}>← Change</button>
                <SubmitButton pending="Saving…">Confirm Receipt</SubmitButton>
              </div>
            </div>
          )}
        </>
      )}
    </ActionForm>
  );
}
