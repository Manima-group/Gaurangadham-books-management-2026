"use client";

import { useMemo, useState } from "react";
import * as D from "@/app/actions/event-days";
import * as A from "@/app/actions/events";
import type { ActionState } from "@/lib/action";
import { ActionForm, SubmitButton } from "@/components/client";
import { EditPanel } from "@/components/edit-panel";
import { Field } from "@/components/ui";
import { MobileInput } from "@/components/inputs";
import { matches, NoMatch, SearchBox } from "@/components/search";
import { toast } from "@/components/toast";

const rupees = (p: number) => new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR", maximumFractionDigits: 2, minimumFractionDigits: p % 100 ? 2 : 0 }).format(p / 100);
const newKey = () => (typeof crypto !== "undefined" && "randomUUID" in crypto ? crypto.randomUUID() : `${Date.now()}-${Math.random()}`);
/** Show a success at once: the form's row may be gone after the page refreshes. */
const sure = (action: (s: ActionState, fd: FormData) => Promise<ActionState>) => async (st: ActionState, fd: FormData) => {
  const r = await action(st, fd);
  if (r?.status !== "success" || !r.message) return r;
  toast({ tone: "success", title: r.message, detail: r.detail, next: r.next });
  return { ...r, message: undefined };
};
const addGuest = sure(A.addGuest), moveGuest = sure(A.moveGuest), undoStallSale = sure(D.undoStallSale), ackStallBooks = sure(D.ackStallBooks),
  giveBooks = sure(D.giveBooks), sellAtStall = sure(D.sellAtStall), closeStallDay = sure(D.closeStallDay);

type Ids = { eventId: number; stallId: number };
const Hidden = ({ eventId, stallId }: Ids) => (<><input type="hidden" name="eventId" value={eventId} /><input type="hidden" name="stallId" value={stallId} /></>);

/* ---------------- Helpers (not registered) ---------------- */

export function AddGuestPanel({ eventId, stallId, stallName }: Ids & { stallName: string }) {
  return (
    <EditPanel label="＋ Add a helper (not registered)" title={`Add a helper to “${stallName}”`} className="" testId={`add-guest-${stallId}`}>
      <ActionForm action={addGuest} className="space-y-3">
        {(s) => (
          <>
            <Hidden eventId={eventId} stallId={stallId} />
            <Field label="Name" htmlFor={`g-name-${stallId}`} error={s.fieldErrors?.name}>
              <input id={`g-name-${stallId}`} name="name" className="field-input" placeholder="e.g. Ramesh" data-testid="guest-name" />
            </Field>
            <Field label="Mobile number" htmlFor={`g-phone-${stallId}`} optional error={s.fieldErrors?.phone}>
              <MobileInput id={`g-phone-${stallId}`} name="phone" placeholder="10-digit mobile" data-testid="guest-phone" />
            </Field>
            <p className="text-xs text-ink-500">Helpers who are not registered can't use the app: they can't record sales, hold stall money or be in-charge.</p>
            <SubmitButton size="sm" pending="Adding…">Add helper</SubmitButton>
          </>
        )}
      </ActionForm>
    </EditPanel>
  );
}

export function GuestActions({ eventId, guest, stalls, current }: { eventId: number; guest: { id: number; name: string }; stalls: { id: number; name: string }[]; current: number }) {
  const others = stalls.filter((s) => s.id !== current);
  return (
    <EditPanel label="Change" title={guest.name} inline className="" testId={`guest-${guest.id}`}>
      <div className="space-y-4">
        {others.length > 0 && (
          <ActionForm action={moveGuest} className="flex flex-wrap items-center gap-2">
            <input type="hidden" name="eventId" value={eventId} />
            <input type="hidden" name="guestId" value={guest.id} />
            <select name="to" aria-label="Move to stall" className="field-input !min-h-9 w-auto py-1 text-sm" defaultValue={others[0].id}>
              {others.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
            </select>
            <SubmitButton size="sm" variant="secondary" noCancel pending="…">Move</SubmitButton>
          </ActionForm>
        )}
        <ActionForm action={moveGuest} className="">
          <input type="hidden" name="eventId" value={eventId} />
          <input type="hidden" name="guestId" value={guest.id} />
          <input type="hidden" name="to" value="0" />
          <SubmitButton size="sm" variant="danger" pending="Removing…">Take off this stall</SubmitButton>
        </ActionForm>
      </div>
    </EditPanel>
  );
}

/* ---------------- Give books / bring my books ---------------- */

export function GiveBooksForm({ eventId, stallId, books, mine }: Ids & { books: { id: number; title: string; language: string; free: number }[]; mine?: boolean }) {
  const [key, setKey] = useState(newKey);
  const [q, setQ] = useState("");
  const shown = useMemo(() => new Set(books.filter((b) => matches(`${b.title} ${b.language}`, q)).map((b) => b.id)), [books, q]);
  if (!books.length) return <p className="text-sm text-ink-500">{mine ? "You have no free copies to bring." : "The Dham store has no free copies."}</p>;
  return (
    <ActionForm action={async (st, fd) => { const r = await giveBooks(st, fd); if (r.status === "success") setKey(newKey()); return r; }} className="space-y-3">
      {(s) => (
        <>
          <Hidden eventId={eventId} stallId={stallId} />
          <input type="hidden" name="clientKey" value={key} />
          <input type="hidden" name="source" value={mine ? "mine" : "dham"} />
          {books.length > 6 && <SearchBox value={q} onChange={setQ} placeholder="Search a book" />}
          {shown.size === 0 && <NoMatch q={q.trim()} what="book" onClear={() => setQ("")} />}
          {/* Rows hidden by the search stay in the form, so typed numbers are always sent. */}
          <ul className="scroll-panel divide-y divide-stone-100 rounded-xl ring-1 ring-stone-200">
            {books.map((b) => (
              <li key={b.id} hidden={!shown.has(b.id)} className="flex items-center gap-3 px-3 py-2">
                <div className="min-w-0 flex-1"><p className="[overflow-wrap:anywhere] text-sm font-semibold">{b.title}</p><p className="text-xs text-ink-500">{b.language} · {b.free} free</p></div>
                <input name={`give_${b.id}`} inputMode="numeric" aria-label={`Copies of ${b.title}`} className={`field-input w-20 text-center ${s.fieldErrors?.[`give_${b.id}`] ? "border-red-500" : ""}`} placeholder="0" data-testid={`give-${b.id}`} />
                {s.fieldErrors?.[`give_${b.id}`] && <span className="text-xs text-red-700">{s.fieldErrors[`give_${b.id}`]}</span>}
              </li>
            ))}
          </ul>
          <SubmitButton pending="Saving…">{mine ? "Bring to the stall" : "Give to the stall"}</SubmitButton>
        </>
      )}
    </ActionForm>
  );
}

/* ---------------- Move books (shared stalls) ---------------- */

export function MoveBooksForm({ eventId, stallId, books, stalls }: Ids & { books: { id: number; title: string; language: string; movable: number }[]; stalls: { id: number; name: string }[] }) {
  const [key, setKey] = useState(newKey);
  const [q, setQ] = useState("");
  const shown = useMemo(() => new Set(books.filter((b) => matches(`${b.title} ${b.language}`, q)).map((b) => b.id)), [books, q]);
  if (!books.length) return <p className="text-sm text-ink-500">No unsold Dham-store copies on this stall to move.</p>;
  return (
    <ActionForm action={async (st, fd) => { const r = await D.moveStallBooks(st, fd); if (r.status === "success") setKey(newKey()); return r; }} className="space-y-3">
      {(s) => (
        <>
          <Hidden eventId={eventId} stallId={stallId} />
          <input type="hidden" name="clientKey" value={key} />
          <Field label="Move to" htmlFor={`mv-to-${stallId}`} error={s.fieldErrors?.toStallId}>
            <select id={`mv-to-${stallId}`} name="toStallId" className="field-input" defaultValue={stalls.length === 1 ? stalls[0].id : ""} data-testid="move-to">
              {stalls.length > 1 && <option value="">— choose a stall —</option>}
              {stalls.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}
            </select>
          </Field>
          {books.length > 6 && <SearchBox value={q} onChange={setQ} placeholder="Search a book" />}
          {shown.size === 0 && <NoMatch q={q.trim()} what="book" onClear={() => setQ("")} />}
          <ul className="scroll-panel divide-y divide-stone-100 rounded-xl ring-1 ring-stone-200">
            {books.map((b) => (
              <li key={b.id} hidden={!shown.has(b.id)} className="flex items-center gap-3 px-3 py-2">
                <div className="min-w-0 flex-1"><p className="[overflow-wrap:anywhere] text-sm font-semibold">{b.title}</p><p className="text-xs text-ink-500">{b.language} · {b.movable} can move</p></div>
                <input name={`move_${b.id}`} inputMode="numeric" aria-label={`Copies of ${b.title} to move`} className={`field-input w-20 text-center ${s.fieldErrors?.[`move_${b.id}`] ? "border-red-500" : ""}`} placeholder="0" data-testid={`move-${b.id}`} />
                {s.fieldErrors?.[`move_${b.id}`] && <span className="text-xs text-red-700">{s.fieldErrors[`move_${b.id}`]}</span>}
              </li>
            ))}
          </ul>
          <SubmitButton pending="Moving…">Move books</SubmitButton>
        </>
      )}
    </ActionForm>
  );
}

/* ---------------- Quick Sell ---------------- */

export function StallSellForm({ eventId, stallId, books, recipients, me }: Ids & {
  books: { id: number; title: string; language: string; price: number; left: number }[]; recipients: { id: string; name: string }[]; me: string;
}) {
  const [key, setKey] = useState(newKey);
  const [q, setQ] = useState<Record<number, number>>({});
  const [find, setFind] = useState("");
  const [mode, setMode] = useState<"cash" | "upi" | "split">("cash");
  const total = useMemo(() => books.reduce((a, b) => a + (q[b.id] ?? 0) * b.price, 0), [q, books]);
  const shown = useMemo(() => new Set(books.filter((b) => matches(`${b.title} ${b.language}`, find)).map((b) => b.id)), [books, find]);
  const reset = () => { setKey(newKey()); setQ({}); setMode("cash"); };
  return (
    <ActionForm action={async (st, fd) => { const r = await sellAtStall(st, fd); if (r.status === "success") reset(); return r; }} className="space-y-3">
      {(s) => (
        <>
          <Hidden eventId={eventId} stallId={stallId} />
          <input type="hidden" name="clientKey" value={key} />
          {books.length > 6 && <SearchBox value={find} onChange={setFind} placeholder="Search a book" />}
          <ul className="divide-y divide-stone-100 rounded-xl ring-1 ring-stone-200">
            {books.map((b) => (
              <li key={b.id} hidden={!shown.has(b.id)} className="flex items-center gap-2 px-3 py-2">
                <div className="min-w-0 flex-1"><p className="[overflow-wrap:anywhere] text-sm font-semibold">{b.title}</p><p className="text-xs text-ink-500">{b.language} · {rupees(b.price)} · {b.left} left</p></div>
                <button type="button" aria-label={`One less ${b.title}`} className="h-11 w-11 shrink-0 cursor-pointer rounded-xl border border-stone-300 bg-white text-xl font-bold disabled:opacity-30" disabled={!(q[b.id] > 0)} onClick={() => setQ((x) => ({ ...x, [b.id]: Math.max((x[b.id] ?? 0) - 1, 0) }))}>−</button>
                <input name={`sell_${b.id}`} value={q[b.id] ?? ""} readOnly aria-label={`Copies of ${b.title}`} className={`field-input w-14 text-center ${s.fieldErrors?.[`sell_${b.id}`] ? "border-red-500" : ""}`} placeholder="0" data-testid={`sell-${b.id}`} />
                <button type="button" aria-label={`One more ${b.title}`} className="h-11 w-11 shrink-0 cursor-pointer rounded-xl border border-stone-300 bg-white text-xl font-bold disabled:opacity-30" disabled={(q[b.id] ?? 0) >= b.left} onClick={() => setQ((x) => ({ ...x, [b.id]: Math.min((x[b.id] ?? 0) + 1, b.left) }))} data-testid={`plus-${b.id}`}>+</button>
              </li>
            ))}
          </ul>
          <fieldset className="grid grid-cols-3 gap-2">
            <legend className="mb-1 text-sm font-semibold">Payment</legend>
            {([["cash", "💵 Cash"], ["upi", "📲 UPI"], ["split", "💵+📲 Both"]] as const).map(([m, l]) => (
              <label key={m} className={`tap flex cursor-pointer items-center justify-center rounded-xl border px-2 py-2.5 text-sm font-semibold ${mode === m ? "sel-chip" : "border-stone-300 bg-white"}`}>
                <input type="radio" name="mode" value={m} checked={mode === m} onChange={() => setMode(m)} className="sr-only" data-testid={`sell-mode-${m}`} />{l}
              </label>
            ))}
          </fieldset>
          {mode === "split" && (
            <div className="grid grid-cols-2 gap-2">
              <Field label="Cash (₹)" htmlFor="sell-cash" error={s.fieldErrors?.cash}><input id="sell-cash" name="cash" inputMode="decimal" className="field-input" data-testid="sell-cash" /></Field>
              <Field label="UPI (₹)" htmlFor="sell-upi"><input id="sell-upi" name="upi" inputMode="decimal" className="field-input" data-testid="sell-upi" /></Field>
            </div>
          )}
          {recipients.length > 1 && (
            <Field label="Who received the money?" htmlFor="recipientId" help="The person now holding this money hands it over later with Submit Money.">
              <select id="recipientId" name="recipientId" defaultValue={me} className="field-input" data-testid="sell-recipient">
                {recipients.map((r) => <option key={r.id} value={r.id}>{r.id === me ? "Me" : r.name}</option>)}
              </select>
            </Field>
          )}
          <div className="sticky bottom-20 z-10 flex items-center gap-3 rounded-2xl bg-navy-900 p-3 text-white shadow-xl lg:bottom-4">
            <p className="flex-1 text-lg font-bold tabular-nums" data-testid="sell-total">{rupees(total)}</p>
            <SubmitButton pending="Saving…" className="min-h-12">Record sale</SubmitButton>
          </div>
        </>
      )}
    </ActionForm>
  );
}

export function UndoSaleForm({ eventId, stallId, saleId }: Ids & { saleId: number }) {
  return (
    <EditPanel label="Undo" tone="danger" inline className="" testId={`undo-${saleId}`}>
      <ActionForm action={undoStallSale} className="space-y-2">
        {(s) => (
          <>
            <Hidden eventId={eventId} stallId={stallId} />
            <input type="hidden" name="saleId" value={saleId} />
            <Field label="Why?" htmlFor={`undo-r-${saleId}`} error={s.fieldErrors?.reason}><input id={`undo-r-${saleId}`} name="reason" className="field-input" placeholder="e.g. wrong book" data-testid={`undo-reason-${saleId}`} /></Field>
            <SubmitButton size="sm" variant="danger" pending="…">Undo sale</SubmitButton>
          </>
        )}
      </ActionForm>
    </EditPanel>
  );
}

/* ---------------- Close today ---------------- */

export function CloseDayForm({ eventId, stallId, books }: Ids & { books: { id: number; title: string; language: string; given: number; sold: number; left: number }[] }) {
  const [v, setV] = useState<Record<number, string>>(() => Object.fromEntries(books.map((b) => [b.id, String(b.left)])));
  const missing = books.reduce((a, b) => a + Math.max(b.left - (Number(v[b.id]) || 0), 0), 0);
  return (
    <ActionForm action={closeStallDay} resetOnSuccess={false} className="space-y-3">
      {(s) => (
        <>
          <Hidden eventId={eventId} stallId={stallId} />
          <p className="text-sm text-ink-600">Count the books left on the table. The numbers start at what should be left; change any that differ.</p>
          <ul className="divide-y divide-stone-100 rounded-xl ring-1 ring-stone-200">
            {books.map((b) => (
              <li key={b.id} className="flex flex-wrap items-center gap-3 px-3 py-2">
                <div className="min-w-0 flex-1">
                  <p className="[overflow-wrap:anywhere] text-sm font-semibold">{b.title}</p>
                  <p className="text-xs text-ink-500">{b.language} · given {b.given} · sold {b.sold} · should be left <b>{b.left}</b></p>
                  {s.fieldErrors?.[`left_${b.id}`] && <p className="text-xs text-red-700">{s.fieldErrors[`left_${b.id}`]}</p>}
                </div>
                <label className="flex items-center gap-2 text-xs text-ink-600">Counted
                  <input name={`left_${b.id}`} inputMode="numeric" value={v[b.id] ?? ""} onChange={(e) => setV((x) => ({ ...x, [b.id]: e.target.value }))}
                    aria-label={`Counted left of ${b.title}`} className={`field-input w-20 text-center ${s.fieldErrors?.[`left_${b.id}`] ? "border-red-500" : ""}`} data-testid={`count-${b.id}`} />
                </label>
              </li>
            ))}
          </ul>
          {missing > 0 && <p className="rounded-xl bg-amber-50 px-3 py-2 text-sm text-amber-800 ring-1 ring-amber-200" data-testid="missing-note">{missing} {missing === 1 ? "copy is" : "copies are"} missing. They will be recorded as missing (damaged / lost).</p>}
          <Field label="Note" htmlFor="close-note" optional={missing === 0} error={s.fieldErrors?.note} help={missing ? "Needed: what happened to the missing copies?" : undefined}>
            <input id="close-note" name="note" className="field-input" data-testid="close-note" />
          </Field>
          <SubmitButton variant="danger" pending="Closing…">Close today &amp; return books</SubmitButton>
        </>
      )}
    </ActionForm>
  );
}

export function AckForm({ dayId }: { dayId: number }) {
  const [problem, setProblem] = useState(false);
  return (
    <ActionForm action={ackStallBooks} className="space-y-2">
      {(s) => (
        <>
          <input type="hidden" name="dayId" value={dayId} />
          {problem && <Field label="What is wrong?" htmlFor={`ack-${dayId}`} error={s.fieldErrors?.note}><input id={`ack-${dayId}`} name="note" className="field-input" /></Field>}
          <div className="flex flex-wrap gap-2">
            {problem ? (
              <SubmitButton name="decision" value="problem" variant="danger" pending="Sending…">Send to Sector Sevak</SubmitButton>
            ) : (
              <>
                <SubmitButton name="decision" value="ok" variant="success" pending="…">✓ I got my books back</SubmitButton>
                <button type="button" className="btn-secondary" onClick={() => setProblem(true)}>Something is wrong</button>
              </>
            )}
          </div>
        </>
      )}
    </ActionForm>
  );
}
