"use client";

import { useMemo, useState } from "react";
import { ActionForm, SubmitButton } from "@/components/client";
import { EditPanel } from "@/components/edit-panel";
import { Field } from "@/components/ui";
import { acceptTempleSend, cancelTempleSend, deleteTemplePayment, recordTemplePayment, sendToDham } from "@/app/actions/temple-send";
import { receiveTempleReturn } from "@/app/actions/returns";

const rs = (p: number) => "₹" + (p / 100).toLocaleString("en-IN", { maximumFractionDigits: 2 });
const match = (q: string, s: string) => q.trim().split(/\s+/).every((w) => s.toLowerCase().includes(w.toLowerCase()));
const key = () => (typeof crypto !== "undefined" && "randomUUID" in crypto ? crypto.randomUUID() : String(Date.now()));

type Book = { id: number; title: string; language: string; price: number };

/** Temple Store Sevak: send books to a Dham on a date (marathon list prices). */
export function SendToDhamForm({ dhams, books, today }: { dhams: { id: number; name: string }[]; books: Book[]; today: string }) {
  const [k, setK] = useState(key);
  const [q, setQ] = useState("");
  const [qty, setQty] = useState<Record<number, string>>({});
  const total = Object.values(qty).reduce((a, v) => a + (Number(v) || 0), 0);
  const value = books.reduce((a, b) => a + (Number(qty[b.id]) || 0) * b.price, 0);
  const shown = useMemo(() => books.filter((b) => !q || match(q, `${b.title} ${b.language}`) || Number(qty[b.id]) > 0), [books, q, qty]);
  return (
    <ActionForm action={async (s, fd) => { const r = await sendToDham(s, fd); if (r.status === "success") { setQty({}); setK(key()); } return r; }}>
      {(s) => (
        <>
          <input type="hidden" name="clientKey" value={k} />
          <div className="grid gap-3 sm:grid-cols-3">
            <Field label="Send to Dham" htmlFor="send-dham" error={s.fieldErrors?.dhamId}>
              <select id="send-dham" name="dhamId" className="field-input" defaultValue=""><option value="" disabled>Choose…</option>{dhams.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}</select>
            </Field>
            <Field label="Date" htmlFor="send-date" error={s.fieldErrors?.date} help="The day the books left the Temple Store.">
              <input id="send-date" name="date" type="date" max={today} defaultValue={today} className="field-input" />
            </Field>
            <Field label="Place / occasion" htmlFor="send-place" optional>
              <input id="send-place" name="place" className="field-input" placeholder="e.g. Gita Jayanti marathon" />
            </Field>
          </div>
          <Field label="Which books?" htmlFor="send-search">
            <input id="send-search" className="field-input" placeholder="Search a book" value={q} onChange={(e) => setQ(e.target.value)} />
          </Field>
          <ul className="divide-y divide-stone-100 rounded-xl border border-stone-200" data-testid="send-books">
            {shown.map((b) => (
              <li key={b.id} className="flex items-center justify-between gap-3 px-3 py-2">
                <label htmlFor={`send_${b.id}`} className="min-w-0 flex-1 text-sm"><span className="font-semibold">{b.title}</span> <span className="text-ink-500">({b.language}) · {rs(b.price)}</span></label>
                <input id={`send_${b.id}`} name={`send_${b.id}`} inputMode="numeric" pattern="[0-9]*" className="field-input w-20 text-center font-bold" placeholder="0"
                  value={qty[b.id] ?? ""} onChange={(e) => setQty({ ...qty, [b.id]: e.target.value.replace(/\D/g, "") })} />
              </li>
            ))}
            {shown.length === 0 && <li className="px-3 py-3 text-sm text-ink-500">No book matches “{q}”.</li>}
          </ul>
          <input name="note" className="field-input" placeholder="Note (optional)" aria-label="Note" />
          <p className="rounded-xl bg-amber-50 px-3 py-2 text-sm text-amber-900 ring-1 ring-amber-200" data-testid="send-total">
            Sending <b>{total}</b> {total === 1 ? "book" : "books"} worth <b>{rs(value)}</b> (marathon prices). They join the Dham when its Sector Sevak accepts.
          </p>
          <SubmitButton pending="Sending…" className="w-full sm:w-auto">Send to Dham</SubmitButton>
        </>
      )}
    </ActionForm>
  );
}

export function CancelSend({ id }: { id: number }) {
  return (
    <EditPanel label="Cancel" tone="danger" inline testId={`cancel-send-${id}`}>
      <ActionForm action={cancelTempleSend}>
        <input type="hidden" name="id" value={id} />
        <p className="text-sm text-ink-700">The Dham hasn't accepted it yet, so nothing changes in its stock.</p>
        <SubmitButton size="sm" variant="danger" pending="…">Yes, cancel it</SubmitButton>
      </ActionForm>
    </EditPanel>
  );
}

/** Dham Sector Sevak: count what arrived and accept. */
export function AcceptSendForm({ id, lines }: { id: number; lines: { bookId: number; title: string; language: string; sent: number; earlier?: number }[] }) {
  const [got, setGot] = useState<Record<number, string>>({});
  const diff = lines.some((l) => got[l.bookId] !== undefined && got[l.bookId] !== "" && Number(got[l.bookId]) !== l.sent);
  return (
    <ActionForm action={acceptTempleSend} className="space-y-3">
      {(s) => (
        <>
          <input type="hidden" name="id" value={id} />
          <div className="overflow-x-auto">
            <table className="data-table" data-testid={`accept-lines-${id}`}>
              <thead><tr><th>Book</th><th className="text-right">Sent</th><th className="text-right">Arrived</th></tr></thead>
              <tbody>{lines.map((l) => {
                const arrived = got[l.bookId] !== undefined && got[l.bookId] !== "" ? Number(got[l.bookId]) : l.sent;
                const m = Math.min(l.earlier ?? 0, arrived);
                return (
                <tr key={l.bookId}>
                  <td className="font-medium">{l.title} <span className="text-ink-500">({l.language})</span>
                    {m > 0 && <span className="block text-xs font-normal text-sky-800" data-testid={`earlier-${id}-${l.bookId}`}>{m} already in your Dham from your earlier entry · {arrived - m} will be added</span>}
                  </td>
                  <td className="text-right tabular-nums">{l.sent}</td>
                  <td className="text-right">
                    <input name={`recv_${l.bookId}`} placeholder={String(l.sent)} inputMode="numeric" aria-label={`Arrived: ${l.title}`}
                      value={got[l.bookId] ?? ""} onChange={(e) => setGot({ ...got, [l.bookId]: e.target.value.replace(/\D/g, "") })}
                      className={`field-input ml-auto w-20 text-center font-bold ${s.fieldErrors?.[`recv_${l.bookId}`] ? "border-red-500" : ""}`} />
                    {s.fieldErrors?.[`recv_${l.bookId}`] && <p className="text-xs text-red-700">{s.fieldErrors[`recv_${l.bookId}`]}</p>}
                  </td>
                </tr>
              ); })}</tbody>
            </table>
          </div>
          <p className="text-xs text-ink-500">Leave a box empty if all copies arrived.{lines.some((l) => l.earlier) ? " Temple Store books you typed in yourself earlier are matched first, so they are not counted twice." : ""}</p>
          <Field label={diff ? "What was different? (needed)" : "Note (optional)"} htmlFor={`accept-note-${id}`} error={s.fieldErrors?.note}>
            <input id={`accept-note-${id}`} name="note" className="field-input" />
          </Field>
          <SubmitButton pending="Saving…" variant="success">✓ Accept into our Dham</SubmitButton>
        </>
      )}
    </ActionForm>
  );
}

/** Temple Store Sevak: money received from a Dham. */
export function PaymentForm({ dhams, today, dhamId }: { dhams: { id: number; name: string }[]; today: string; dhamId?: number }) {
  return (
    <ActionForm action={recordTemplePayment}>
      {(s) => (
        <div className="grid gap-3 sm:grid-cols-3">
          <Field label="From Dham" htmlFor="pay-dham" error={s.fieldErrors?.dhamId}>
            <select id="pay-dham" name="dhamId" className="field-input" defaultValue={dhamId ?? ""}><option value="" disabled>Choose…</option>{dhams.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}</select>
          </Field>
          <Field label="Date" htmlFor="pay-date" error={s.fieldErrors?.date}><input id="pay-date" name="date" type="date" max={today} defaultValue={today} className="field-input" /></Field>
          <Field label="Note" htmlFor="pay-note" optional><input id="pay-note" name="note" className="field-input" /></Field>
          <Field label="Cash (₹)" htmlFor="pay-cash" error={s.fieldErrors?.cash}><input id="pay-cash" name="cash" inputMode="decimal" className="field-input" /></Field>
          <Field label="UPI (₹)" htmlFor="pay-upi" error={s.fieldErrors?.upi}><input id="pay-upi" name="upi" inputMode="decimal" className="field-input" /></Field>
          <Field label="UPI reference" htmlFor="pay-ref" optional><input id="pay-ref" name="upiRef" className="field-input" /></Field>
          <div className="sm:col-span-3"><SubmitButton pending="Saving…">Record payment</SubmitButton></div>
        </div>
      )}
    </ActionForm>
  );
}

export function DeletePayment({ id }: { id: number }) {
  return (
    <EditPanel label="Remove" tone="danger" inline testId={`del-pay-${id}`}>
      <ActionForm action={deleteTemplePayment}>
        <input type="hidden" name="id" value={id} />
        <p className="text-sm text-ink-700">Only if it was typed by mistake.</p>
        <SubmitButton size="sm" variant="danger" pending="…">Yes, remove</SubmitButton>
      </ActionForm>
    </EditPanel>
  );
}

/** Temple Store Sevak: count books a Dham gave back and confirm. */
export function ReturnConfirmForm({ id, lines }: { id: number; lines: { bookId: number; title: string; language: string; sent: number; damaged: number }[] }) {
  return (
    <ActionForm action={receiveTempleReturn} className="space-y-3">
      {(s) => (
        <>
          <input type="hidden" name="id" value={id} />
          <div className="overflow-x-auto">
            <table className="data-table" data-testid={`return-lines-${id}`}>
              <thead><tr><th>Book</th><th className="text-right">Sent back</th><th className="text-right">Arrived</th><th className="text-right">Damaged</th></tr></thead>
              <tbody>{lines.map((l) => (
                <tr key={l.bookId}>
                  <td className="font-medium">{l.title} <span className="text-ink-500">({l.language})</span>{l.damaged ? <span className="block text-xs text-red-700">+{l.damaged} sent back damaged</span> : null}</td>
                  <td className="text-right tabular-nums">{l.sent}</td>
                  <td className="text-right"><input name={`recv_${l.bookId}`} placeholder={String(l.sent)} inputMode="numeric" aria-label={`Arrived: ${l.title}`} className={`field-input ml-auto w-20 text-center font-bold ${s.fieldErrors?.[`recv_${l.bookId}`] ? "border-red-500" : ""}`} /></td>
                  <td className="text-right"><input name={`dmg_${l.bookId}`} placeholder="0" inputMode="numeric" aria-label={`Damaged: ${l.title}`} className="field-input ml-auto w-16 text-center" /></td>
                </tr>
              ))}</tbody>
            </table>
          </div>
          <p className="text-xs text-ink-500">Leave “Arrived” empty if all copies came back.</p>
          <Field label="Note (needed if short or damaged)" htmlFor={`ret-note-${id}`} error={s.fieldErrors?.note}><input id={`ret-note-${id}`} name="note" className="field-input" /></Field>
          <SubmitButton pending="Saving…" variant="success">✓ Confirm received</SubmitButton>
        </>
      )}
    </ActionForm>
  );
}
