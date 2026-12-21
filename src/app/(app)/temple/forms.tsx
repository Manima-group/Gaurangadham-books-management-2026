"use client";

import { useMemo, useState } from "react";
import { ActionForm, SubmitButton } from "@/components/client";
import { EditPanel } from "@/components/edit-panel";
import { Field } from "@/components/ui";
import { cancelTempleVisit, confirmTempleVisit, reopenTempleVisit, settleTempleVisit, setTempleSetting, startTempleVisit } from "@/app/actions/temple";

const rs = (p: number) => "₹" + (p / 100).toLocaleString("en-IN", { maximumFractionDigits: 2 });
const match = (q: string, s: string) => q.trim().split(/\s+/).every((w) => s.toLowerCase().includes(w.toLowerCase()));

type Book = { id: number; title: string; language: string; price: number };

/** Step 1: books taken from the Temple Store. */
export function TakeForm({ books, people, sameDay }: { books: Book[]; people?: { id: string; name: string }[]; sameDay: boolean }) {
  const [q, setQ] = useState("");
  const [qty, setQty] = useState<Record<number, string>>({});
  const total = Object.values(qty).reduce((a, v) => a + (Number(v) || 0), 0);
  const value = books.reduce((a, b) => a + (Number(qty[b.id]) || 0) * b.price, 0);
  const shown = useMemo(() => books.filter((b) => !q || match(q, `${b.title} ${b.language}`) || Number(qty[b.id]) > 0), [books, q, qty]);
  return (
    <ActionForm action={async (s, fd) => { const r = await startTempleVisit(s, fd); if (r.status === "success") setQty({}); return r; }}>
      {(s) => (
        <>
          {people && people.length > 0 && (
            <Field label="For whom?" htmlFor="devoteeId" help="Leave as yourself, or record it for a person of your Dham.">
              <select id="devoteeId" name="devoteeId" className="field-input" defaultValue="">
                <option value="">Myself</option>
                {people.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
              </select>
            </Field>
          )}
          <Field label="Which books did you take from the Temple Store?" htmlFor="temple-search">
            <input id="temple-search" className="field-input" placeholder="Search a book" value={q} onChange={(e) => setQ(e.target.value)} />
          </Field>
          <ul className="divide-y divide-stone-100 rounded-xl border border-stone-200" data-testid="take-books">
            {shown.map((b) => (
              <li key={b.id} className="flex items-center justify-between gap-3 px-3 py-2">
                <label htmlFor={`qty_${b.id}`} className="min-w-0 flex-1 text-sm">
                  <span className="font-semibold">{b.title}</span> <span className="text-ink-500">({b.language}) · {rs(b.price)}</span>
                </label>
                <input id={`qty_${b.id}`} name={`qty_${b.id}`} inputMode="numeric" pattern="[0-9]*" className="field-input w-20 text-center font-bold" placeholder="0"
                  value={qty[b.id] ?? ""} onChange={(e) => setQty({ ...qty, [b.id]: e.target.value.replace(/\D/g, "") })} />
                {s.fieldErrors?.[`qty_${b.id}`] && <span className="text-xs text-red-700">{s.fieldErrors[`qty_${b.id}`]}</span>}
              </li>
            ))}
            {shown.length === 0 && <li className="px-3 py-3 text-sm text-ink-500">No book matches “{q}”.</li>}
          </ul>
          <p className="rounded-xl bg-amber-50 px-3 py-2 text-sm text-amber-900 ring-1 ring-amber-200" data-testid="take-total">
            Taking <b>{total}</b> {total === 1 ? "book" : "books"} worth <b>{rs(value)}</b>. These books stay apart from your own books.{sameDay ? " Settle them today." : ""}
          </p>
          <SubmitButton pending="Saving…" className="w-full sm:w-auto">Start Temple sale</SubmitButton>
        </>
      )}
    </ActionForm>
  );
}

type Line = { id: number; title: string; language: string; takenQty: number; pricePaise: number };

/** Step 3: give back what is left, settle the money. Sold and the amount due are worked out as you type. */
export function SettleForm({ visitId, lines }: { visitId: number; lines: Line[] }) {
  const [ret, setRet] = useState<Record<number, string>>({});
  const [cash, setCash] = useState("");
  const [upi, setUpi] = useState("");
  const sold = (l: Line) => Math.max(l.takenQty - (Number(ret[l.id]) || 0), 0);
  const due = lines.reduce((a, l) => a + sold(l) * l.pricePaise, 0);
  const soldAll = lines.reduce((a, l) => a + sold(l), 0);
  const paid = Math.round(((Number(cash) || 0) + (Number(upi) || 0)) * 100);
  return (
    <ActionForm action={settleTempleVisit}>
      {(s) => (
        <>
          <input type="hidden" name="visitId" value={visitId} />
          <div className="overflow-x-auto">
            <table className="data-table" data-testid="settle-lines">
              <thead><tr><th>Book</th><th className="text-right">Taken</th><th className="text-right">Given back</th><th className="text-right">Sold</th></tr></thead>
              <tbody>
                {lines.map((l) => (
                  <tr key={l.id}>
                    <td className="font-medium">{l.title} <span className="text-ink-500">({l.language})</span></td>
                    <td className="text-right tabular-nums">{l.takenQty}</td>
                    <td className="text-right">
                      <input name={`ret_${l.id}`} aria-label={`Given back: ${l.title}`} inputMode="numeric" pattern="[0-9]*" className="field-input ml-auto w-20 text-center font-bold" placeholder="0"
                        value={ret[l.id] ?? ""} onChange={(e) => setRet({ ...ret, [l.id]: e.target.value.replace(/\D/g, "") })} />
                      {s.fieldErrors?.[`ret_${l.id}`] && <p className="text-xs text-red-700">{s.fieldErrors[`ret_${l.id}`]}</p>}
                    </td>
                    <td className="text-right font-semibold tabular-nums">{sold(l)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="rounded-xl bg-brand-50 px-3 py-2 text-sm ring-1 ring-brand-200" data-testid="settle-due">
            Sold at the temple: <b>{soldAll}</b> · Money to settle: <b>{rs(due)}</b>
          </p>
          <div className="grid gap-3 sm:grid-cols-3">
            <Field label="Cash (₹)" htmlFor="cash" error={s.fieldErrors?.cash}>
              <input id="cash" name="cash" inputMode="decimal" className="field-input" value={cash} onChange={(e) => setCash(e.target.value.replace(/[^\d.]/g, ""))} />
            </Field>
            <Field label="UPI (₹)" htmlFor="upi" error={s.fieldErrors?.upi}>
              <input id="upi" name="upi" inputMode="decimal" className="field-input" value={upi} onChange={(e) => setUpi(e.target.value.replace(/[^\d.]/g, ""))} />
            </Field>
            <Field label="UPI reference" htmlFor="upiRef" optional>
              <input id="upiRef" name="upiRef" className="field-input" />
            </Field>
          </div>
          <p className={`text-sm ${paid < due ? "text-red-700" : "text-emerald-800"}`} data-testid="settle-paid">
            {paid < due ? `Short by ${rs(due - paid)}` : paid > due ? `Paid ${rs(paid)} — ${rs(paid - due)} extra is recorded as a donation` : due ? "Amount matches ✓" : "Nothing sold — nothing to pay"}
          </p>
          <SubmitButton pending="Saving…" className="w-full sm:w-auto">Give back &amp; settle</SubmitButton>
        </>
      )}
    </ActionForm>
  );
}

export function CancelVisit({ visitId }: { visitId: number }) {
  return (
    <EditPanel label="Cancel this Temple sale" tone="danger" testId="cancel-visit">
      <ActionForm action={cancelTempleVisit}>
        <input type="hidden" name="visitId" value={visitId} />
        <p className="text-sm text-ink-700">Use this only if no book was sold. All books taken are counted as given back.</p>
        <SubmitButton variant="danger" pending="…">Yes, cancel it</SubmitButton>
      </ActionForm>
    </EditPanel>
  );
}

/** Temple Store Sevak / Chakra Sevak: confirm, or send back with a reason. */
export function ConfirmVisit({ visitId }: { visitId: number }) {
  return (
    <div className="flex flex-wrap items-start gap-2">
      <ActionForm action={confirmTempleVisit} className="">
        <input type="hidden" name="visitId" value={visitId} />
        <SubmitButton size="sm" variant="success" pending="…">✓ Books &amp; money received</SubmitButton>
      </ActionForm>
      <EditPanel label="Doesn't match" className="" inline testId={`reopen-${visitId}`}>
        <ActionForm action={reopenTempleVisit}>
          <input type="hidden" name="visitId" value={visitId} />
          <Field label="What doesn't match?" htmlFor={`why-${visitId}`}>
            <input id={`why-${visitId}`} name="why" className="field-input" placeholder="e.g. 2 Gitas missing, ₹100 short" />
          </Field>
          <SubmitButton size="sm" variant="secondary" pending="…">Send back</SubmitButton>
        </ActionForm>
      </EditPanel>
    </div>
  );
}

export function TempleSwitch({ which, on, label, help }: { which: "enabled" | "same_day"; on: boolean; label: string; help: string }) {
  return (
    <li className="flex flex-col gap-2 py-2.5 sm:flex-row sm:items-center" data-testid={`temple-switch-${which}`}>
      <div className="min-w-0 flex-1">
        <p className="font-semibold text-ink-900">{label}{" "}
          <span className={`ml-1 rounded-full px-2 py-0.5 text-xs font-semibold ring-1 ring-inset ${on ? "bg-emerald-50 text-emerald-800 ring-emerald-200" : "bg-stone-100 text-ink-600 ring-stone-200"}`}>{on ? "ON" : "OFF"}</span>
        </p>
        <p className="text-sm text-ink-500">{help}</p>
      </div>
      <ActionForm action={setTempleSetting} className="shrink-0">
        <input type="hidden" name="which" value={which} />
        <input type="hidden" name="value" value={on ? "off" : "on"} />
        <SubmitButton size="sm" variant={on ? "secondary" : "primary"} pending="…">{on ? "Turn OFF" : "Turn ON"}</SubmitButton>
      </ActionForm>
    </li>
  );
}
