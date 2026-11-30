"use client";

import { setDhamSwitch } from "@/app/actions/dham-settings";
import { ActionForm, SubmitButton } from "@/components/client";

export function SwitchForm({ dhamId, k, on }: { dhamId: number; k: string; on: boolean }) {
  return (
    <ActionForm action={setDhamSwitch} className="shrink-0">
      <input type="hidden" name="dhamId" value={dhamId} />
      <input type="hidden" name="key" value={k} />
      <input type="hidden" name="value" value={on ? "off" : "on"} />
      <SubmitButton size="sm" variant="secondary" pending="…">{on ? "Turn OFF" : "Turn ON"}</SubmitButton>
    </ActionForm>
  );
}
