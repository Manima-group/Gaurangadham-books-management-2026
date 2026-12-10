"use client";

import { saveWhatsappSettings, sendWhatsappTest, setWhatsappRecipient } from "@/app/actions/whatsapp-report";
import { ActionForm, SubmitButton } from "@/components/client";
import { Field } from "@/components/ui";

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
          <Field label="Sector Sevak template name" htmlFor="dhamTemplate" error={st.fieldErrors?.dhamTemplate}>
            <input id="dhamTemplate" name="dhamTemplate" defaultValue={s.dhamTemplate} className="field-input" />
          </Field>
          <Field label="Chakra Sevak template name" htmlFor="allTemplate" error={st.fieldErrors?.allTemplate}>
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
