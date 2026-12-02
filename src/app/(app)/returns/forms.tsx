"use client";

import { useEffect, useState } from "react";
import { receiveReturn, sendReturns } from "@/app/actions/returns";
import { ActionForm, SubmitButton } from "@/components/client";
import { Field } from "@/components/ui";

type Row = { bookId: number; title: string; language: string; free: number; central: number; temple: number; dCentral: number; dTemple: number };
const key = () => (typeof crypto !== "undefined" && "randomUUID" in crypto ? crypto.randomUUID() : String(Date.now()));

/** Shelf books split by source (oldest first). Numbers start filled in; the Sevak checks and sends. */
export function ReturnForm({ rows, dhamId }: { rows: Row[]; dhamId: number }) {
  const hasDamaged = rows.some((r) => r.dCentral || r.dTemple);
  // Made after hydration: a random value rendered on the server would never match the browser's.
  const [k, setK] = useState("");
  useEffect(() => setK(key()), []);
  return (
    <ActionForm action={async (st, fd) => { const r = await sendReturns(st, fd); if (r.status === "success") setK(key()); return r; }} className="space-y-3">
      {(s) => (
        <>
          <input type="hidden" name="clientKey" value={k} />
          <input type="hidden" name="dhamId" value={dhamId} />
          <div className="overflow-x-auto">
            <table className="data-table" data-testid="return-table">
              <thead><tr><th>Book</th><th className="text-right">On shelf</th><th className="text-right">→ Central</th><th className="text-right">→ Temple</th>
                {hasDamaged && <><th className="text-right text-amber-800">Damaged → Central</th><th className="text-right text-amber-800">Damaged → Temple</th></>}</tr></thead>
              <tbody>{rows.map((r) => (
                <tr key={r.bookId}>
                  <td>{r.title} <span className="text-ink-500">({r.language})</span></td>
                  <td className="text-right font-semibold">{r.free}{r.dCentral + r.dTemple > 0 && <span className="block text-[11px] font-semibold text-amber-700">+{r.dCentral + r.dTemple} damaged</span>}</td>
                  <td className="text-right">
                    <input name={`central_${r.bookId}`} defaultValue={r.central || ""} placeholder="0" inputMode="numeric" disabled={!r.central} aria-label={`To Central: ${r.title}`} data-testid={`central_${r.bookId}`}
                      className={`field-input ml-auto w-20 text-center ${s.fieldErrors?.[`central_${r.bookId}`] ? "border-red-500" : ""}`} />
                    {s.fieldErrors?.[`central_${r.bookId}`] && <p className="text-xs text-red-700">{s.fieldErrors[`central_${r.bookId}`]}</p>}
                  </td>
                  <td className="text-right">
                    <input name={`temple_${r.bookId}`} defaultValue={r.temple || ""} placeholder="0" inputMode="numeric" disabled={!r.temple} aria-label={`To Temple: ${r.title}`} data-testid={`temple_${r.bookId}`}
                      className={`field-input ml-auto w-20 text-center ${s.fieldErrors?.[`temple_${r.bookId}`] ? "border-red-500" : ""}`} />
                    {s.fieldErrors?.[`temple_${r.bookId}`] && <p className="text-xs text-red-700">{s.fieldErrors[`temple_${r.bookId}`]}</p>}
                  </td>
                  {hasDamaged && (["dcentral", "dtemple"] as const).map((f) => {
                    const v = f === "dcentral" ? r.dCentral : r.dTemple;
                    const name = `${f}_${r.bookId}`;
                    return (
                      <td key={f} className="text-right">
                        <input name={name} defaultValue={v || ""} placeholder="0" inputMode="numeric" disabled={!v} aria-label={`Damaged to ${f === "dcentral" ? "Central" : "Temple"}: ${r.title}`} data-testid={name}
                          className={`field-input ml-auto w-20 border-amber-300 bg-amber-50 text-center disabled:bg-transparent ${s.fieldErrors?.[name] ? "border-red-500" : ""}`} />
                        {s.fieldErrors?.[name] && <p className="text-xs text-red-700">{s.fieldErrors[name]}</p>}
                      </td>
                    );
                  })}
                </tr>
              ))}</tbody>
            </table>
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Slip / reference (optional)" htmlFor="reference"><input id="reference" name="reference" className="field-input" placeholder="e.g. Return slip 12" /></Field>
            <Field label="Note (optional)" htmlFor="note"><input id="note" name="note" className="field-input" /></Field>
          </div>
          <SubmitButton pending="Sending…">📦 Send these back</SubmitButton>
        </>
      )}
    </ActionForm>
  );
}

export function ReceiveReturnForm({ id, lines }: { id: number; lines: { bookId: number; title: string; sent: number; sentDamaged?: number }[] }) {
  return (
    <ActionForm action={receiveReturn} className="space-y-3">
      {(s) => (
        <>
          <input type="hidden" name="id" value={id} />
          <table className="data-table"><thead><tr><th>Book</th><th className="text-right">Sent</th><th className="text-right">Received</th><th className="text-right">Damaged</th></tr></thead>
            <tbody>{lines.map((l) => (
              <tr key={l.bookId}><td>{l.title}{l.sentDamaged ? <span className="block text-xs font-semibold text-amber-700">+{l.sentDamaged} sent as damaged (written off automatically)</span> : null}</td><td className="text-right">{l.sent}</td>
                <td className="text-right"><input name={`recv_${l.bookId}`} defaultValue={l.sent} inputMode="numeric" aria-label={`Received ${l.title}`} className={`field-input ml-auto w-16 text-center ${s.fieldErrors?.[`recv_${l.bookId}`] ? "border-red-500" : ""}`} /></td>
                <td className="text-right"><input name={`dmg_${l.bookId}`} defaultValue="0" inputMode="numeric" aria-label={`Damaged ${l.title}`} className="field-input ml-auto w-16 text-center" /></td></tr>
            ))}</tbody></table>
          <Field label="Note (needed if short or damaged)" htmlFor={`rnote-${id}`} error={s.fieldErrors?.note}><input id={`rnote-${id}`} name="note" className="field-input" /></Field>
          <SubmitButton variant="success" pending="Saving…">✓ Confirm received at Central</SubmitButton>
        </>
      )}
    </ActionForm>
  );
}
