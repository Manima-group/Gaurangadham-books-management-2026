"use client";

import { setCoSevakLimit, setNewDevoteeDefault, setQrApproval } from "@/app/actions/registration";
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

/**
 * Access every new devotee gets once approved (QR join, approval, or added by a Sevak).
 * Everyone sees the setting; only a Chakra Sevak can change it. People who already joined are not changed.
 */
export function NewDevoteeAccessCard({ dhamSales, availability, canSwitch }: { dhamSales: boolean; availability: boolean; canSwitch: boolean }) {
  const rows = [
    { which: "dham_sales", on: dhamSales, title: "Dham Sales View", help: "Read-only totals of their own Dham. No devotee names." },
    { which: "availability", on: availability, title: "Book Availability", help: "Who holds which book in all Dhams, with mobile numbers. Works only with Book Distribution on." },
  ];
  return (
    <div className="mb-4 rounded-2xl border border-stone-200/70 bg-white p-4 shadow-sm" data-testid="new-devotee-access">
      <p className="font-display font-bold text-ink-900">New devotees get after approval</p>
      <p className="mt-1 text-sm text-ink-500">
        Given automatically to every new devotee once approved. The Sector Sevak can still turn Dham Sales View off for one person; people who already joined are not changed.
      </p>
      <ul className="mt-3 divide-y divide-stone-100">
        {rows.map((r) => (
          <li key={r.which} className="flex flex-col gap-2 py-2.5 sm:flex-row sm:items-center" data-testid={`nda-${r.which}`}>
            <div className="min-w-0 flex-1">
              <p className="font-semibold text-ink-900">
                {r.title}{" "}
                <span className={`ml-1 rounded-full px-2 py-0.5 text-xs font-semibold ring-1 ring-inset ${r.on ? "bg-emerald-50 text-emerald-800 ring-emerald-200" : "bg-stone-100 text-ink-600 ring-stone-200"}`} data-testid={`nda-${r.which}-state`}>
                  {r.on ? "ON" : "OFF"}
                </span>
              </p>
              <p className="text-sm text-ink-500">{r.help}</p>
            </div>
            {canSwitch && (
              <ActionForm action={setNewDevoteeDefault} className="shrink-0">
                <input type="hidden" name="which" value={r.which} />
                <input type="hidden" name="value" value={r.on ? "off" : "on"} />
                <SubmitButton size="sm" variant={r.on ? "secondary" : "primary"} pending="…">{r.on ? "Turn OFF" : "Turn ON"}</SubmitButton>
              </ActionForm>
            )}
          </li>
        ))}
      </ul>
    </div>
  );
}

/** Co-Sevak limit. Chakra Sevak: one row per Dham to change. Sector Sevak: own Dham, read-only. */
export function CoSevakLimitCard({ rows, canSwitch }: { rows: { dhamId: number; name: string; limit: number; have: number }[]; canSwitch: boolean }) {
  const own = !canSwitch ? rows[0] : undefined;
  return (
    <div className="mb-4 rounded-2xl border border-stone-200/70 bg-white p-4 shadow-sm" data-testid="cosevak-limit">
      <p className="font-display font-bold text-ink-900">
        Co-Sevaks per Dham
        {own && (
          <span className="ml-2 rounded-full bg-purple-50 px-2 py-0.5 text-xs font-semibold text-purple-800 ring-1 ring-inset ring-purple-200" data-testid="cosevak-limit-state">
            {own.have} of {own.limit}
          </span>
        )}
      </p>
      <p className="mt-1 text-sm text-ink-500">
        {canSwitch
          ? "Most Co-Sevaks each Dham's Sector Sevak can make. You (Chakra Sevak) can still add more."
          : own && own.have >= own.limit
            ? "Your Dham has reached its limit. Move a Co-Sevak back to Devotee first, or ask the Chakra Sevak."
            : "You can make a devotee a Co-Sevak up to this limit."}
      </p>
      {canSwitch && (
        <ul className="mt-3 divide-y divide-stone-100">
          {rows.map((r) => (
            <li key={r.dhamId} className="flex flex-wrap items-center gap-2 py-2" data-testid={`cosevak-limit-${r.dhamId}`}>
              <span className="min-w-0 flex-1 font-semibold text-ink-900">
                {r.name} <span className="text-sm font-normal text-ink-500">· has {r.have}</span>
              </span>
              <ActionForm action={setCoSevakLimit} className="flex items-center gap-2" resetOnSuccess={false}>
                <input type="hidden" name="dhamId" value={r.dhamId} />
                <label htmlFor={`col-${r.dhamId}`} className="sr-only">Co-Sevak limit for {r.name}</label>
                <select id={`col-${r.dhamId}`} name="limit" defaultValue={r.limit} className="field-input w-20 py-2">
                  {Array.from({ length: 11 }, (_, i) => <option key={i} value={i}>{i}</option>)}
                </select>
                <SubmitButton size="sm" variant="secondary" pending="…">Save</SubmitButton>
              </ActionForm>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
