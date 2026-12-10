"use client";

import { EditPanel } from "@/components/edit-panel";
import { useState } from "react";
import { declineCentralRequest, receiveFromCentral, requestFromCentral, sendFromCentral } from "@/app/actions/central";
import { ActionForm, SubmitButton } from "@/components/client";
import { Field } from "@/components/ui";

type B = { id: number; title: string; inCentral?: number; qty?: number };
const key = () => (typeof crypto !== "undefined" && "randomUUID" in crypto ? crypto.randomUUID() : String(Date.now()));

function QtyList({ books, prefix, s, max }: { books: B[]; prefix: string; s: { fieldErrors?: Record<string, string> }; max?: boolean }) {
  return (
    <ul className="scroll-panel scroll-panel-sm divide-y divide-stone-100 rounded-xl ring-1 ring-stone-200">
      {books.map((b) => (
        <li key={b.id} className="flex items-center gap-3 px-3 py-2">
          <div className="min-w-0 flex-1"><p className="[overflow-wrap:anywhere] text-sm font-semibold">{b.title}</p>{max && <p className="text-xs text-ink-500">{b.inCentral ?? 0} in Central</p>}</div>
          <input name={`${prefix}${b.id}`} inputMode="numeric" placeholder="0" defaultValue={b.qty || ""} aria-label={`Copies of ${b.title}`} data-testid={`${prefix}${b.id}`}
            className={`field-input w-20 text-center ${s.fieldErrors?.[`${prefix}${b.id}`] ? "border-red-500" : ""}`} />
        </li>
      ))}
    </ul>
  );
}

export function SendForm({ dhams, books, requestId, dhamId }: { dhams: { id: number; name: string }[]; books: B[]; requestId?: number; dhamId?: number }) {
  const [k, setK] = useState(key);
  return (
    <ActionForm action={async (st, fd) => { const r = await sendFromCentral(st, fd); if (r.status === "success") setK(key()); return r; }} className="space-y-3">
      {(s) => (
        <>
          <input type="hidden" name="clientKey" value={k} />
          {requestId && <input type="hidden" name="requestId" value={requestId} />}
          {dhamId ? <input type="hidden" name="dhamId" value={dhamId} /> : (
            <Field label="Send to Dham" htmlFor="dhamId" error={s.fieldErrors?.dhamId}>
              <select id="dhamId" name="dhamId" className="field-input" defaultValue=""><option value="" disabled>Choose…</option>{dhams.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}</select>
            </Field>
          )}
          <QtyList books={books} prefix="send_" s={s} max />
          <input name="note" className="field-input" placeholder="Note (optional)" aria-label="Note" />
          <SubmitButton pending="Sending…">Send to Dham</SubmitButton>
        </>
      )}
    </ActionForm>
  );
}

export function DeclineForm({ id }: { id: number }) {
  return (
    <EditPanel label="Decline" title="Decline this request" tone="danger" className="">
      <ActionForm action={declineCentralRequest} className="flex flex-wrap gap-2">
        <input type="hidden" name="id" value={id} />
        <input name="reason" className="field-input" placeholder="Reason" aria-label="Reason" />
        <SubmitButton size="sm" variant="danger" pending="…">Decline</SubmitButton>
      </ActionForm>
    </EditPanel>
  );
}

export function RequestForm({ books }: { books: B[] }) {
  return (
    <ActionForm action={requestFromCentral} className="space-y-3">
      {(s) => (<><QtyList books={books} prefix="qty_" s={s} max /><input name="note" className="field-input" placeholder="Note (optional)" aria-label="Note" /><SubmitButton pending="Sending…">Request from Central</SubmitButton></>)}
    </ActionForm>
  );
}

export function ReceiveCentralForm({ id, lines }: { id: number; lines: { bookId: number; title: string; sent: number }[] }) {
  return (
    <ActionForm action={receiveFromCentral} className="space-y-3">
      {(s) => (
        <>
          <input type="hidden" name="id" value={id} />
          <table className="data-table"><thead><tr><th>Book</th><th className="text-right">Sent</th><th className="text-right">Received</th><th className="text-right">Damaged</th></tr></thead>
            <tbody>{lines.map((l) => (
              <tr key={l.bookId}><td>{l.title}</td><td className="text-right">{l.sent}</td>
                <td className="text-right"><input name={`recv_${l.bookId}`} defaultValue={l.sent} inputMode="numeric" aria-label={`Received ${l.title}`} className={`field-input ml-auto w-16 text-center ${s.fieldErrors?.[`recv_${l.bookId}`] ? "border-red-500" : ""}`} /></td>
                <td className="text-right"><input name={`dmg_${l.bookId}`} defaultValue="0" inputMode="numeric" aria-label={`Damaged ${l.title}`} className="field-input ml-auto w-16 text-center" /></td></tr>
            ))}</tbody></table>
          <Field label="Note (needed if short or damaged)" htmlFor={`note-${id}`} error={s.fieldErrors?.note}><input id={`note-${id}`} name="note" className="field-input" /></Field>
          <SubmitButton variant="success" pending="Saving…">✓ Confirm received</SubmitButton>
        </>
      )}
    </ActionForm>
  );
}
