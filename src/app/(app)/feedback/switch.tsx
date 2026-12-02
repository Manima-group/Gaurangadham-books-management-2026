"use client";

import { setFeedbackEnabled } from "@/app/actions/feedback";
import { ActionForm, SubmitButton } from "@/components/client";

export function FeedbackSwitch({ on }: { on: boolean }) {
  return (
    <ActionForm action={setFeedbackEnabled} className="shrink-0">
      <input type="hidden" name="value" value={on ? "off" : "on"} />
      <SubmitButton size="sm" variant={on ? "secondary" : "primary"} pending="…">{on ? "Turn OFF" : "Turn ON"}</SubmitButton>
    </ActionForm>
  );
}
