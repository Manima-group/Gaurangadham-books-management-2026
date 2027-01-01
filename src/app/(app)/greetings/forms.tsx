"use client";

import { useState } from "react";
import { notifyGreeting, setGreetingOn } from "@/app/actions/greeting";
import { ActionForm, SubmitButton } from "@/components/client";
import { GreetingDialog, type GreetingView } from "@/components/greeting";

export function GreetingSwitch({ id, on }: { id: number; on: boolean }) {
  return (
    <ActionForm action={setGreetingOn} className="shrink-0">
      <input type="hidden" name="id" value={id} />
      <input type="hidden" name="value" value={on ? "off" : "on"} />
      <SubmitButton size="sm" variant={on ? "secondary" : "primary"} pending="…">{on ? "Turn OFF" : "Turn ON"}</SubmitButton>
    </ActionForm>
  );
}

/** Goes to everyone and can't be taken back, so it asks once more before sending. */
export function NotifyButton({ id }: { id: number }) {
  const [sure, setSure] = useState(false);
  if (!sure) return <button type="button" className="btn-secondary btn-sm" onClick={() => setSure(true)}>🔔 Send phone notification</button>;
  return (
    <ActionForm action={notifyGreeting} className="flex flex-wrap items-center gap-2">
      <input type="hidden" name="id" value={id} />
      <span className="text-sm font-semibold">Send to everyone now?</span>
      <SubmitButton size="sm" pending="Sending…">Yes, send</SubmitButton>
      <button type="button" className="btn-secondary btn-sm" onClick={() => setSure(false)}>Cancel</button>
    </ActionForm>
  );
}

export function PreviewButton({ g, firstName }: { g: GreetingView; firstName: string }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" className="btn-secondary btn-sm" onClick={() => setOpen(true)}>👁 Preview</button>
      {open && <GreetingDialog g={g} firstName={firstName} onClose={() => setOpen(false)} />}
    </>
  );
}
