"use client";

import { setSankalp } from "@/app/actions/sankalp";
import { ActionForm, SubmitButton } from "@/components/client";
import { Field } from "@/components/ui";

export function SankalpForm({ campaignId, locked, dhams, own }: { campaignId: number; locked: boolean; dhams: { id: number; name: string }[]; own: { id: number; big: number | null; small: number | null } | null }) {
  return (
    <ActionForm action={setSankalp} resetOnSuccess={false} className="space-y-3">
      {(s) => (
        <>
          <input type="hidden" name="campaignId" value={campaignId} />
          {own ? <input type="hidden" name="dhamId" value={own.id} /> : (
            <Field label="Dham" htmlFor="dhamId"><select id="dhamId" name="dhamId" className="field-input" defaultValue="">
              <option value="" disabled>Choose…</option>{dhams.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}</select></Field>
          )}
          <div className="grid grid-cols-2 gap-3">
            <Field label="📕 Big books" htmlFor="bigTarget" error={s.fieldErrors?.bigTarget}><input id="bigTarget" name="bigTarget" inputMode="numeric" defaultValue={own?.big ?? ""} className="field-input" /></Field>
            <Field label="📗 Small books" htmlFor="smallTarget" error={s.fieldErrors?.smallTarget}><input id="smallTarget" name="smallTarget" inputMode="numeric" defaultValue={own?.small ?? ""} className="field-input" /></Field>
          </div>
          {locked && <Field label="Reason for change" htmlFor="reason" error={s.fieldErrors?.reason}><input id="reason" name="reason" className="field-input" /></Field>}
          <SubmitButton pending="Saving…">Save Sankalp</SubmitButton>
        </>
      )}
    </ActionForm>
  );
}
