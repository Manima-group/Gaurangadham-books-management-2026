"use client";

import Link from "next/link";
import { useRef, useState, useTransition } from "react";
import { toast } from "@/components/toast";
import { importTempleSends, previewTempleImport, recheckTempleImport, type SendImportResult, type SendPreview } from "@/app/actions/temple-import";
import type { RawRow } from "@/lib/temple-import";

const rs = (p: number) => "₹" + (p / 100).toLocaleString("en-IN", { maximumFractionDigits: 2 });
const n = (x: number) => x.toLocaleString("en-IN");
const day = (d: string) => (/^\d{4}-\d\d-\d\d$/.test(d) ? `${d.slice(8)}-${d.slice(5, 7)}-${d.slice(0, 4)}` : d);

type Col = { header: string; required: boolean; help: string };

/** Import past Temple Store sends: sample → fill → upload → preview → confirm. Nothing is saved before Confirm. */
export function TempleImport({ columns }: { columns: readonly Col[] }) {
  const [preview, setPreview] = useState<Extract<SendPreview, { ok: true }> | null>(null);
  const [done, setDone] = useState<Extract<SendImportResult, { ok: true }> | null>(null);
  const [pending, start] = useTransition();
  const fileRef = useRef<HTMLInputElement>(null);
  const err = (m: string) => toast({ tone: "error", title: m });
  const reset = () => { setPreview(null); setDone(null); if (fileRef.current) fileRef.current.value = ""; };

  function check(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const fd = new FormData(e.currentTarget);
    setDone(null); setPreview(null);
    start(async () => {
      try { const r = await previewTempleImport(fd); if (r.ok) setPreview(r); else err(r.error); }
      catch { err("The file could not be sent. Check your internet connection and try again."); }
    });
  }
  /** A pick in the preview (date, Dham or book) changes the rows; the server checks them again. Nothing is saved. */
  function edit(change: (r: RawRow) => RawRow | null) {
    if (!preview) return;
    const raw = preview.raw.map((r) => change(r) ?? r);
    const fd = new FormData();
    fd.set("rows", JSON.stringify(raw));
    fd.set("file", preview.file);
    setPreview({ ...preview, raw });
    start(async () => {
      try { const r = await recheckTempleImport(fd); if (r.ok) setPreview(r); else err(r.error); }
      catch { err("Could not check again. Check your internet connection and try again."); }
    });
  }

  function confirm() {
    if (!preview) return;
    const fd = new FormData();
    fd.set("rows", JSON.stringify(preview.raw));
    fd.set("file", preview.file);
    start(async () => {
      try {
        const r = await importTempleSends(fd);
        if (r.ok) {
          setDone(r); setPreview(null); if (fileRef.current) fileRef.current.value = "";
          toast({ tone: "success", title: r.sends ? `${r.sends} ${r.sends === 1 ? "send" : "sends"} imported ✓` : "Nothing new to import", detail: r.skipped ? `${r.skipped} were already imported before.` : undefined });
        } else { err(r.error); if (r.rows) setPreview({ ...preview, rows: r.rows }); }
      } catch { err("The import could not be sent. Nothing was changed — please try again."); }
    });
  }

  const bad = preview?.rows.filter((r) => r.errors.length).length ?? 0;
  const sheets = preview ? [...new Set(preview.rows.filter((r) => r.sheet).map((r) => r.sheet!))] : [];
  const fresh = preview ? preview.groups.filter((g) => !preview.already.includes(g.key)) : [];
  const copies = fresh.reduce((a, g) => a + g.copies, 0);
  const value = fresh.reduce((a, g) => a + g.value, 0);

  return (
    <div className="space-y-4" data-testid="temple-import">
      <div className="grid gap-3 md:grid-cols-[1fr_auto] md:items-start">
        <div>
          <p className="mb-2 text-sm font-semibold text-ink-900">Columns in your Excel file</p>
          <ul className="flex flex-wrap gap-1.5" aria-label="Columns">
            {columns.map((c) => <li key={c.header} title={c.help} className={`rounded-full px-2.5 py-1 text-xs font-semibold ring-1 ${c.required ? "bg-brand-50 text-brand-800 ring-brand-200" : "bg-stone-50 text-ink-600 ring-stone-200"}`}>{c.header}{c.required ? " *" : ""}</li>)}
          </ul>
          <p className="mt-2 text-xs text-ink-500"><b className="text-brand-700">*</b> required. Rows with the same Date, Dham and Place become one send. Prices come from the app&apos;s book list (marathon prices).</p>
          <p className="mt-2 text-xs text-ink-600" data-testid="store-sheet-help"><b>Or upload the Temple Store&apos;s own sheet</b> as it is: a title row with the date and Dham (e.g. “GEETA MARTHON 17.12.26 / MOULALI …”), then DESCRIPTION and TOTAL BOOKS. Each sheet in the file is one send. You check the date, Dham and every book before anything is saved.</p>
        </div>
        <a href="/api/temple/sends-template" download="temple-store-sends-sample.xlsx" className="btn-secondary btn-sm whitespace-nowrap justify-self-start" data-testid="sends-sample">⬇ Download sample Excel</a>
      </div>
      <details className="rounded-xl border border-stone-200 bg-stone-50/60 [&_summary::-webkit-details-marker]:hidden">
        <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between rounded-xl px-3 text-sm font-semibold text-ink-700 transition hover:bg-stone-100">What to type in each column <span aria-hidden>▾</span></summary>
        <div className="overflow-x-auto border-t border-stone-200 p-3">
          <table className="data-table min-w-[520px] text-sm">
            <thead><tr><th>Column</th><th>Required</th><th>What to type</th></tr></thead>
            <tbody>{columns.map((c) => <tr key={c.header}><td className="font-semibold">{c.header}</td><td>{c.required ? "Yes" : "No"}</td><td>{c.help}</td></tr>)}</tbody>
          </table>
        </div>
      </details>

      <form onSubmit={check} className="flex flex-wrap items-end gap-2">
        <label className="min-w-0 flex-1 text-sm font-semibold text-ink-700">
          Your Excel file (.xlsx)
          <input ref={fileRef} type="file" name="file" accept=".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" required
            className="mt-1 block w-full rounded-xl border border-stone-300 bg-white text-sm file:mr-3 file:min-h-11 file:border-0 file:bg-stone-100 file:px-4 file:font-semibold file:text-ink-800 hover:file:bg-stone-200" data-testid="sends-file" />
        </label>
        <button className="btn-primary btn-sm" disabled={pending} data-testid="sends-check">{pending && !preview ? "Checking…" : "Check file"}</button>
      </form>

      {done && (
        <div role="status" className="rounded-xl bg-emerald-50 p-3 text-sm text-emerald-900 ring-1 ring-emerald-200" data-testid="sends-done">
          <p className="font-semibold">✅ {done.sends} {done.sends === 1 ? "send" : "sends"} imported ({n(done.copies)} books){done.skipped ? ` · ${done.skipped} already imported before, skipped` : ""}.</p>
          <p className="mt-1">Each Dham&apos;s Sector Sevak now accepts them. Books they typed in earlier are matched, not added twice.</p>
          <p className="mt-2 flex flex-wrap gap-2">
            <Link href="/temple/dhams?status=on_the_way" className="btn-secondary btn-sm">🚚 See the sends</Link>
            <Link href="/temple/tally" className="btn-secondary btn-sm">⚖️ Tally with Dhams</Link>
            <button type="button" onClick={reset} className="btn-secondary btn-sm">Import another file</button>
          </p>
        </div>
      )}

      {preview && (
        <div className="space-y-3" data-testid="sends-preview">
          <div className="flex flex-wrap gap-2 text-sm">
            <span className="rounded-full bg-emerald-50 px-2.5 py-1 font-semibold text-emerald-800 ring-1 ring-emerald-200" data-testid="sends-count">🚚 {fresh.length} {fresh.length === 1 ? "send" : "sends"} · {n(copies)} books · {rs(value)}</span>
            {preview.already.length > 0 && <span className="rounded-full bg-stone-100 px-2.5 py-1 font-semibold text-ink-700 ring-1 ring-stone-200">↺ {preview.already.length} already imported (skipped)</span>}
            {bad > 0 && <span className="rounded-full bg-red-50 px-2.5 py-1 font-semibold text-red-800 ring-1 ring-red-200" data-testid="sends-bad">⛔ {bad} {bad === 1 ? "row" : "rows"} with problems</span>}
          </div>
          {sheets.map((name) => {
            const rows = preview.rows.filter((r) => r.sheet === name);
            const raw0 = preview.raw.find((r) => r.sheet === name);
            const first = rows[0];
            const copies = rows.reduce((a, r) => a + (r.qty || 0), 0);
            const value = rows.reduce((a, r) => a + (r.qty || 0) * (r.bookId ? r.pricePaise : 0), 0);
            const total = rows.find((r) => r.total)?.total;
            const dhamOk = rows.every((r) => r.dhamId);
            const dateOk = /^\d{4}-\d\d-\d\d$/.test(first?.date ?? "") && !rows.some((r) => r.errors.some((e) => e.startsWith("Date")));
            return (
              <section key={name} className="rounded-xl border border-stone-200 bg-white p-3" data-testid={`sheet-${name}`}>
                <p className="text-sm font-semibold text-ink-900">📄 {name}{raw0?.place ? <span className="font-normal text-ink-600"> · {raw0.place}</span> : null}</p>
                <div className="mt-2 grid gap-3 sm:grid-cols-2">
                  <label className="text-sm font-semibold text-ink-700">Date the books left the Temple Store
                    <input type="date" value={dateOk ? first.date : ""} max={new Date(Date.now() + 5.5 * 3600e3).toISOString().slice(0, 10)} disabled={pending}
                      onChange={(e) => e.target.value && edit((r) => (r.sheet === name ? { ...r, date: e.target.value } : null))}
                      className={`field-input mt-1 ${dateOk ? "" : "ring-2 ring-red-300"}`} data-testid="sheet-date" />
                    {!dateOk && <span className="mt-1 block text-xs font-semibold text-red-700">⚠ Pick the date{first?.date ? ` (sheet says “${first.date}”)` : ""}</span>}
                  </label>
                  <label className="text-sm font-semibold text-ink-700">Dham
                    <select value={dhamOk ? String(first.dhamId) : ""} disabled={pending}
                      onChange={(e) => { const d = preview.dhams.find((x) => String(x.id) === e.target.value); if (d) edit((r) => (r.sheet === name ? { ...r, dham: d.name } : null)); }}
                      className={`field-input mt-1 ${dhamOk ? "" : "ring-2 ring-red-300"}`} data-testid="sheet-dham">
                      <option value="">Choose the Dham…</option>
                      {preview.dhams.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
                    </select>
                    {!dhamOk && <span className="mt-1 block text-xs font-semibold text-red-700">⚠ The title doesn&apos;t name a Dham the app knows. Pick it.</span>}
                  </label>
                </div>
                <div className="mt-3 overflow-x-auto">
                  <table className="data-table min-w-[640px] text-sm">
                    <thead><tr><th>In the sheet</th><th>Book in the app</th><th>Code</th><th className="text-right">Copies</th><th className="text-right">Price</th></tr></thead>
                    <tbody>{rows.map((r) => {
                      const b = preview.books.find((x) => x.id === r.bookId);
                      const bookErr = r.errors.find((e) => e.startsWith("Choose the book") || e.startsWith("No book"));
                      return (
                        <tr key={r.row} className={bookErr ? "bg-red-50/60" : ""} data-testid={`line-${r.row}`}>
                          <td className="font-semibold">{r.from}</td>
                          <td>
                            <select value={r.bookId ?? ""} disabled={pending} aria-label={`Book for ${r.from}`}
                              onChange={(e) => { const x = preview.books.find((y) => String(y.id) === e.target.value); if (x) edit((q) => (q.sheet === name && q.row === r.row ? { ...q, code: x.sku } : null)); }}
                              className={`field-input py-1.5 text-sm ${bookErr ? "ring-2 ring-red-300" : ""}`} data-testid="line-book">
                              <option value="">Choose the book…</option>
                              {preview.books.map((x) => <option key={x.id} value={x.id}>{x.title} ({x.language})</option>)}
                            </select>
                          </td>
                          <td className="whitespace-nowrap text-xs text-ink-600">{b?.sku ?? "—"}</td>
                          <td className="text-right tabular-nums font-semibold">{n(r.qty)}</td>
                          <td className="text-right tabular-nums">{r.bookId ? rs(r.pricePaise) : "—"}{b && r.pricePaise !== b.pricePaise ? <span className="block text-[11px] text-amber-700">sheet price (list {rs(b.pricePaise)})</span> : null}</td>
                        </tr>
                      );
                    })}</tbody>
                    <tfoot><tr className="font-semibold"><td colSpan={3}>Total{total == null ? null : total !== copies ? <span className="ml-2 text-xs font-semibold text-amber-700" data-testid="sheet-total-diff">⚠ the sheet&apos;s TOTAL says {n(total)}</span> : <span className="ml-2 text-xs font-normal text-emerald-700" data-testid="sheet-total-ok">✓ same as the sheet&apos;s TOTAL</span>}</td><td className="text-right tabular-nums" data-testid="sheet-copies">{n(copies)}</td><td className="text-right tabular-nums">{rs(value)}</td></tr></tfoot>
                  </table>
                </div>
              </section>
            );
          })}
          {preview.groups.length > 0 && (
            <div className="scroll-panel rounded-xl border border-stone-200">
              <table className="data-table min-w-[620px] text-sm">
                <thead className="sticky top-0"><tr><th>Date</th><th>Dham</th><th>Place</th><th className="text-right">Books</th><th className="text-right">Copies</th><th className="text-right">Value</th><th>Rows</th></tr></thead>
                <tbody>{preview.groups.map((g) => (
                  <tr key={g.key} className={preview.already.includes(g.key) ? "text-ink-400" : ""}>
                    <td className="whitespace-nowrap">{day(g.date)}</td><td className="font-semibold">{g.dham}</td><td>{g.place || "—"}</td>
                    <td className="text-right tabular-nums">{g.lines.length}</td><td className="text-right tabular-nums font-semibold">{n(g.copies)}</td><td className="text-right tabular-nums">{rs(g.value)}</td>
                    <td className="text-xs text-ink-500">{preview.already.includes(g.key) ? "Already imported" : g.rows.join(", ")}</td>
                  </tr>
                ))}</tbody>
              </table>
            </div>
          )}
          {preview.rows.some((r) => r.errors.length && !r.sheet) && (
            <div className="scroll-panel rounded-xl border border-red-200">
              <table className="data-table min-w-[620px] text-sm">
                <thead className="sticky top-0"><tr><th>Row</th><th>Date</th><th>Dham</th><th>Book</th><th className="text-right">Copies</th><th>Problem</th></tr></thead>
                <tbody>{preview.rows.filter((r) => r.errors.length && !r.sheet).map((r) => (
                  <tr key={r.row} className="bg-red-50/60">
                    <td className="tabular-nums text-ink-500">{r.row}</td><td>{day(r.date) || "—"}</td><td>{r.dham || "—"}</td><td>{r.book || "—"}</td><td className="text-right tabular-nums">{r.qty || "—"}</td>
                    <td>{r.errors.map((e) => <span key={e} className="block text-xs font-semibold text-red-700">⚠ {e}</span>)}</td>
                  </tr>
                ))}</tbody>
              </table>
            </div>
          )}
          {bad > 0 ? (
            <p className="rounded-xl bg-amber-50 px-3 py-2.5 text-sm text-amber-900 ring-1 ring-amber-200">{sheets.length ? <>Pick what is marked in red above (date, Dham or book). </> : null}{preview.rows.some((r) => r.errors.length && !r.sheet) ? <>Fix the rows with problems in your Excel file, save it, and press <b>Check file</b> again. </> : null}Nothing has been saved.</p>
          ) : (
            <div className="flex flex-wrap gap-2">
              <button type="button" onClick={confirm} disabled={pending || fresh.length === 0} className="btn-success" data-testid="sends-confirm">
                {pending ? "Importing…" : fresh.length ? `✅ Confirm import (${fresh.length} ${fresh.length === 1 ? "send" : "sends"})` : "Nothing new to import"}
              </button>
              <button type="button" onClick={reset} disabled={pending} className="btn-secondary">Cancel</button>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
