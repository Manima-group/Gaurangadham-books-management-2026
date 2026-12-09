"use client";

import { setQrApproval } from "@/app/actions/registration";
import { ActionForm, SubmitButton } from "@/components/client";

/**
 * How QR sign-ups get access. Everyone sees the current mode; only a Chakra Sevak gets the switch.
 * OFF (default): approved at once with Contacts + Book Distribution. ON: wait for Sector Sevak approval.
 */
export function QrModeCard({ on, canSwitch }: { on: boolean; canSwitch: boolean }) {
  return (
    <div className="mb-4 flex flex-col gap-3 rounded-2xl border border-stone-200/70 bg-white p-4 shadow-sm sm:flex-row sm:items-center" data-testid="qr-mode">
      <div className="min-w-0 flex-1">
        <p className="font-display font-bold text-ink-900">
          Sector Sevak approval for QR sign-ups{" "}
          <span className={`ml-1 rounded-full px-2 py-0.5 text-xs font-semibold ring-1 ring-inset ${on ? "bg-amber-50 text-amber-800 ring-amber-200" : "bg-stone-100 text-ink-600 ring-stone-200"}`} data-testid="qr-mode-state">
            {on ? "ON" : "OFF"}
          </span>
        </p>
        <p className="mt-1 text-sm text-ink-500">
          {on
            ? "New devotees wait in Registration Requests. The Sector Sevak approves them and turns on Book Distribution."
            : "New devotees get Contacts and Book Distribution at once — no waiting. They can sell once books are sent to them."}
        </p>
      </div>
      {canSwitch && (
        <div className="shrink-0" data-testid="qr-mode-switch">
        <ActionForm action={setQrApproval} className="">
          <input type="hidden" name="value" value={on ? "off" : "on"} />
          <SubmitButton size="sm" variant={on ? "secondary" : "primary"} pending="…">
            {on ? "Turn OFF" : "Turn ON"}
          </SubmitButton>
        </ActionForm>
        </div>
      )}
    </div>
  );
}
