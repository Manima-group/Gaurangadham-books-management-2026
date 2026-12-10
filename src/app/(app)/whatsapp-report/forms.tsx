"use client";

import { useMemo, useState } from "react";
import {
  addWhatsappRecipient, removeWhatsappRecipient, saveWhatsappSettings, sendWhatsappTest, setWhatsappRecipient, updateWhatsappRecipient,
} from "@/app/actions/whatsapp-report";
import { ActionForm, SubmitButton } from "@/components/client";
import { DeleteButton } from "@/components/delete";
import { Field } from "@/components/ui";

type Dham = { id: number; name: string };
export type Pickable = { id: string; name: string; role: string; dham: string | null; dhamId: number | null; phone: string };

const REPORTS = [
  { v: "dham", label: "One Dham (dham_daily_sales)" },
  { v: "all", label: "All Dhams (all_dhams_daily_sales)" },
];

/** Add any person from the people list, choosing their report (template) and, for one Dham, which Dham. */
export function AddRecipientForm({ people, dhams }: { people: Pickable[]; dhams: Dham[] }) {
  const [q, setQ] = useState("");
  const [userId, setUserId] = useState("");
  const [report, setReport] = useState("dham");
  const [dhamId, setDhamId] = useState("");
  const shown = useMemo(() => {
    const t = q.trim().toLowerCase();
    return t ? people.filter((p) => `${p.name} ${p.phone} ${p.dham ?? ""} ${p.role}`.toLowerCase().includes(t)) : people;
  }, [q, people]);
  const pick = (id: string) => {
    setUserId(id);
    const p = people.find((x) => x.id === id);
    if (p?.dhamId) setDhamId(String(p.dhamId));
  };
  return (
    <ActionForm action={addWhatsappRecipient}>
      {(st) => (
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Find a person" htmlFor="waFind" help={`${shown.length} of ${people.length} people with a phone number`}>
            <input id="waFind" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Name, phone or Dham" className="field-input" data-testid="wa-find" />
          </Field>
          <Field label="Person" htmlFor="waUser" error={st.fieldErrors?.userId}>
            <select id="waUser" name="userId" value={userId} onChange={(e) => pick(e.target.value)} className="field-input" data-testid="wa-user">
              <option value="">Choose…</option>
              {shown.map((p) => <option key={p.id} value={p.id}>{p.name} · {p.role}{p.dham ? ` · ${p.dham}` : ""} · {p.phone}</option>)}
            </select>
          </Field>
          <Field label="Report (template)" htmlFor="waReport">
            <select id="waReport" name="report" value={report} onChange={(e) => setReport(e.target.value)} className="field-input" data-testid="wa-report">
              {REPORTS.map((r) => <option key={r.v} value={r.v}>{r.label}</option>)}
            </select>
          </Field>
          {report === "dham" && (
            <Field label="Which Dham" htmlFor="waDham">
              <select id="waDham" name="dhamId" value={dhamId} onChange={(e) => setDhamId(e.target.value)} className="field-input" data-testid="wa-dham">
                <option value="">Choose…</option>
                {dhams.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
              </select>
            </Field>
          )}
          <div className="sm:col-span-2"><SubmitButton pending="Adding…">Add to WhatsApp report</SubmitButton></div>
        </div>
      )}
    </ActionForm>
  );
}

/** Change a person's report and Dham in the list. */
export function ChoiceForm({ userId, report, dhamId, dhams }: { userId: string; report: "dham" | "all"; dhamId: number | null; dhams: Dham[] }) {
  const [r, setR] = useState<string>(report);
  return (
    <ActionForm action={updateWhatsappRecipient} className="flex flex-wrap items-center gap-2" resetOnSuccess={false}>
      <input type="hidden" name="userId" value={userId} />
      <select name="report" value={r} onChange={(e) => setR(e.target.value)} className="field-input w-auto py-1.5 text-sm" aria-label="Report">
        <option value="dham">One Dham</option>
        <option value="all">All Dhams</option>
      </select>
      {r === "dham" && (
        <select name="dhamId" defaultValue={dhamId ?? ""} className="field-input w-auto py-1.5 text-sm" aria-label="Dham">
          <option value="">Choose Dham…</option>
          {dhams.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
        </select>
      )}
      <SubmitButton size="sm" variant="secondary" pending="…">Save</SubmitButton>
    </ActionForm>
  );
}

export function RemoveRecipient({ userId, name }: { userId: string; name: string }) {
  return <DeleteButton action={removeWhatsappRecipient} id={userId} label="Remove" confirm={`Remove ${name} from the WhatsApp report?`} />;
}

type S = { isEnabled: boolean; appName: string; sendTime: string; reportDay: string; dhamTemplate: string; allTemplate: string; templateLang: string };

export function SettingsForm({ s }: { s: S }) {
  return (
    <ActionForm action={saveWhatsappSettings} resetOnSuccess={false}>
      {(st) => (
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Daily sending" htmlFor="isEnabled">
            <select id="isEnabled" name="isEnabled" defaultValue={s.isEnabled ? "on" : "off"} className="field-input">
              <option value="on">ON: send every day</option>
              <option value="off">OFF: don&apos;t send</option>
            </select>
          </Field>
          <Field label="Send time (IST)" htmlFor="sendTime" error={st.fieldErrors?.sendTime} help="It goes out within about 15 minutes after this time.">
            <input id="sendTime" name="sendTime" type="time" defaultValue={s.sendTime} className="field-input" data-testid="wa-time" />
          </Field>
          <Field label="Report covers" htmlFor="reportDay">
            <select id="reportDay" name="reportDay" defaultValue={s.reportDay} className="field-input">
              <option value="yesterday">The previous day (best for a morning send)</option>
              <option value="today">The same day (best for a late-evening send)</option>
            </select>
          </Field>
          <Field label="App name in the message" htmlFor="appName" error={st.fieldErrors?.appName} help="First line: “Report from …”. The WhatsApp number is shared with other apps.">
            <input id="appName" name="appName" defaultValue={s.appName} className="field-input" />
          </Field>
          <Field label="Template language code" htmlFor="templateLang" error={st.fieldErrors?.templateLang} help="As chosen in WhatsApp Manager: en = English, en_US = English (US).">
            <input id="templateLang" name="templateLang" defaultValue={s.templateLang} className="field-input" />
          </Field>
          <Field label="One Dham template name" htmlFor="dhamTemplate" error={st.fieldErrors?.dhamTemplate}>
            <input id="dhamTemplate" name="dhamTemplate" defaultValue={s.dhamTemplate} className="field-input" />
          </Field>
          <Field label="All Dhams template name" htmlFor="allTemplate" error={st.fieldErrors?.allTemplate}>
            <input id="allTemplate" name="allTemplate" defaultValue={s.allTemplate} className="field-input" />
          </Field>
          <div className="sm:col-span-2"><SubmitButton pending="Saving…">Save settings</SubmitButton></div>
        </div>
      )}
    </ActionForm>
  );
}

export function RecipientForm({ userId, on }: { userId: string; on: boolean }) {
  return (
    <ActionForm action={setWhatsappRecipient} className="inline">
      <input type="hidden" name="userId" value={userId} />
      <input type="hidden" name="value" value={on ? "off" : "on"} />
      <SubmitButton size="sm" variant={on ? "secondary" : "primary"} pending="…">{on ? "Turn OFF" : "Turn ON"}</SubmitButton>
    </ActionForm>
  );
}

export function TestForm({ userId }: { userId: string }) {
  return (
    <ActionForm action={sendWhatsappTest} className="inline" resetOnSuccess={false}>
      <input type="hidden" name="userId" value={userId} />
      <SubmitButton size="sm" variant="success" pending="Sending…">Send test now</SubmitButton>
    </ActionForm>
  );
}
