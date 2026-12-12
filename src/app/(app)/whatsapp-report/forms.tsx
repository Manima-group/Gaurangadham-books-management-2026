"use client";

import { useMemo, useState, useTransition } from "react";
import {
  addWhatsappRecipient, markRepliesSeen, removeWhatsappRecipient, saveAutoReply, saveWhatsappSettings, sendWhatsappTest, setReplyMute,
  setWhatsappRecipient, updateWhatsappRecipient,
} from "@/app/actions/whatsapp-report";
import type { ActionState } from "@/lib/action";
import { ActionForm, SubmitButton } from "@/components/client";
import { toast } from "@/components/toast";
import { Field } from "@/components/ui";
import { Paged } from "@/components/paged";

type Dham = { id: number; name: string };
export type Pickable = { id: string; name: string; role: string; dham: string | null; dhamId: number | null; phone: string };
export type Row = Pickable & { on: boolean; report: "dham" | "all"; reportDhamId: number | null; lastSentAt: string | null; lastResult: string | null; personActive: boolean;
  lastStatus: "sent" | "delivered" | "read" | "failed" | null; lastStatusAt: string | null };
type Act = (s: ActionState, fd: FormData) => Promise<ActionState>;

/** Runs a server action from a click (no form), shows its result as a toast, and reports pending. */
function useRun() {
  const [pending, start] = useTransition();
  const run = (action: Act, values: Record<string, string>, after?: (ok: boolean) => void) =>
    start(async () => {
      const fd = new FormData();
      for (const [k, v] of Object.entries(values)) fd.set(k, v);
      let res: ActionState;
      try {
        res = await action({ status: "idle" } as ActionState, fd);
      } catch {
        res = { status: "error", message: "Something went wrong. Please try again." } as ActionState;
      }
      if (res.message) toast({ tone: res.status === "success" ? "success" : "error", title: res.message, detail: res.detail });
      after?.(res.status === "success");
    });
  return { run, pending };
}

const initials = (n: string) => n.replace(/[^\p{L}\s]/gu, " ").split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]!.toUpperCase()).join("") || "?";

function Avatar({ name, muted }: { name: string; muted?: boolean }) {
  return (
    <span aria-hidden className={`grid h-9 w-9 shrink-0 place-items-center rounded-full text-xs font-bold ${muted ? "bg-stone-100 text-ink-500" : "bg-brand-50 text-brand-700 ring-1 ring-brand-100"}`}>
      {initials(name)}
    </span>
  );
}

/** Two-way choice shown as joined buttons; the chosen one uses the app's selected look. */
function Segmented<T extends string>({ value, options, onChange, label, size = "md", disabled }: {
  value: T; options: { v: T; label: string }[]; onChange: (v: T) => void; label: string; size?: "sm" | "md"; disabled?: boolean;
}) {
  return (
    <div role="radiogroup" aria-label={label} className="inline-flex rounded-full bg-stone-100 p-1 ring-1 ring-stone-200">
      {options.map((o) => (
        <button key={o.v} type="button" role="radio" aria-checked={value === o.v} disabled={disabled} onClick={() => value !== o.v && onChange(o.v)}
          className={`rounded-full font-semibold transition disabled:opacity-60 ${size === "sm" ? "min-h-8 px-3 text-xs" : "min-h-9 px-4 text-sm"} ${
            value === o.v ? "sel-chip" : "text-ink-700 hover:bg-white"}`}>
          {o.label}
        </button>
      ))}
    </div>
  );
}

/** ON/OFF switch. */
function Switch({ on, onChange, label, disabled }: { on: boolean; onChange: (on: boolean) => void; label: string; disabled?: boolean }) {
  return (
    <button type="button" role="switch" aria-checked={on} aria-label={label} disabled={disabled} onClick={() => onChange(!on)}
      className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-brand-200 disabled:opacity-60 ${on ? "bg-emerald-500" : "bg-stone-300"}`}>
      <span className={`inline-block h-5 w-5 rounded-full bg-white shadow transition ${on ? "translate-x-[22px]" : "translate-x-0.5"}`} />
    </button>
  );
}

/** People shown at a time in the search results; "Show more" adds this many. */
const STEP = 6;

const REPORT_OPTS = [{ v: "dham" as const, label: "One Dham" }, { v: "all" as const, label: "All Dhams" }];

/**
 * Add a person: choose the report first (One Dham / All Dhams, and which Dham), then search and tap Add
 * on the person's row. One search box, results right under it.
 */
export function AddPeople({ people, dhams }: { people: Pickable[]; dhams: Dham[] }) {
  const [q, setQ] = useState("");
  const [report, setReport] = useState<"dham" | "all">("dham");
  const [dham, setDham] = useState<string>("own"); // "own" = each person's own Dham
  const [adding, setAdding] = useState<string | null>(null);
  const [limit, setLimit] = useState(STEP);
  const { run, pending } = useRun();
  const shown = useMemo(() => {
    const t = q.trim().toLowerCase();
    const list = t ? people.filter((p) => `${p.name} ${p.phone} ${p.dham ?? ""} ${p.role}`.toLowerCase().includes(t)) : people;
    return list;
  }, [q, people]);
  const visible = shown.slice(0, limit);
  const add = (p: Pickable) => {
    const dhamId = report === "all" ? "" : dham === "own" ? String(p.dhamId ?? "") : dham;
    if (report === "dham" && !dhamId) {
      toast({ tone: "error", title: `${p.name} has no Dham of their own.`, detail: "Choose a Dham above, or pick All Dhams." });
      return;
    }
    setAdding(p.id);
    run(addWhatsappRecipient, { userId: p.id, report, dhamId }, () => setAdding(null));
  };
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
        <span className="text-sm font-semibold text-ink-700">They get</span>
        <Segmented label="Report" value={report} options={REPORT_OPTS} onChange={setReport} />
        {report === "dham" && (
          <select value={dham} onChange={(e) => setDham(e.target.value)} aria-label="Which Dham" className="rounded-full border border-stone-300 bg-white font-medium text-ink-800 shadow-sm focus:border-brand-400 focus:outline-none focus:ring-4 focus:ring-brand-100 disabled:opacity-60 min-h-10 px-3.5 text-sm md:text-sm!" data-testid="wa-add-dham">
            <option value="own">Their own Dham</option>
            {dhams.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
          </select>
        )}
      </div>
      <div className="relative">
        <span aria-hidden className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-ink-400">🔍</span>
        <input value={q} onChange={(e) => { setQ(e.target.value); setLimit(STEP); }} placeholder="Search by name, phone or Dham" aria-label="Search people"
          className="field-input pl-10" data-testid="wa-find" autoComplete="off" />
      </div>
      <div className="rounded-xl ring-1 ring-stone-200" data-testid="wa-results">
        {shown.length === 0 ? (
          <p className="px-4 py-6 text-center text-sm text-ink-500">{people.length ? `No one matches “${q}”.` : "Everyone with a phone number is already in the list."}</p>
        ) : (
          <ul className="divide-y divide-stone-100">
            {visible.map((p) => (
              <li key={p.id} className="flex items-center gap-3 px-3 py-2.5 hover:bg-stone-50">
                <Avatar name={p.name} />
                <div className="min-w-0 flex-1">
                  <p className="break-words text-sm font-semibold text-ink-900">{p.name}</p>
                  <p className="break-words text-xs text-ink-500">{p.role}{p.dham ? ` · ${p.dham}` : ""} · {p.phone}</p>
                </div>
                <button type="button" onClick={() => add(p)} disabled={pending} className="btn-secondary btn-sm shrink-0" data-testid={`wa-add-${p.id}`}>
                  {adding === p.id && pending ? "Adding…" : "+ Add"}
                </button>
              </li>
            ))}
          </ul>
        )}
        {shown.length > visible.length && (
          <button type="button" onClick={() => setLimit((l) => l + STEP)} className="w-full border-t border-stone-100 py-2.5 text-sm font-semibold text-brand-700 hover:bg-stone-50" data-testid="wa-more">
            Show {Math.min(STEP, shown.length - visible.length)} more ({visible.length} of {shown.length} shown)
          </button>
        )}
      </div>
      <p className="text-xs text-ink-500">
        Showing {visible.length} of {q ? `${shown.length} match${shown.length === 1 ? "" : "es"}` : `${people.length} ${people.length === 1 ? "person" : "people"}`} with a phone number, not yet in the list.
      </p>
    </div>
  );
}

/** One person in the list: report and Dham save as soon as they change; ON/OFF switch; test; remove with a confirm. */
export function RecipientRow({ r, dhams, connected }: { r: Row; dhams: Dham[]; connected: boolean }) {
  const { run, pending } = useRun();
  const [confirming, setConfirming] = useState(false);
  const save = (report: "dham" | "all", dhamId: number | null) => {
    if (report === "dham" && !dhamId) { toast({ tone: "error", title: "Choose the Dham for this person." }); return; }
    run(updateWhatsappRecipient, { userId: r.id, report, dhamId: dhamId ? String(dhamId) : "" });
  };
  return (
    <li className={`grid gap-3 px-3 py-3 md:grid-cols-[minmax(0,1fr)_auto_auto] md:items-center ${r.on ? "" : "bg-stone-50/60"}`} data-testid="wa-row">
      <div className="flex min-w-0 items-center gap-3">
        <Avatar name={r.name} muted={!r.on} />
        <div className="min-w-0">
          <p className="break-words text-sm font-semibold text-ink-900">{r.name}{!r.personActive && <span className="ml-1 text-xs font-normal text-red-700">(inactive)</span>}</p>
          <p className="break-words text-xs text-ink-500">{r.role}{r.dham ? ` · ${r.dham}` : ""} · {r.phone}</p>
          {r.lastSentAt && (
            <p className="flex flex-wrap items-center gap-1.5 text-[11px] text-ink-500">
              Last sent {r.lastSentAt}
              {r.lastStatus && <StatusChip status={r.lastStatus} at={r.lastStatusAt} />}
            </p>
          )}
          {r.on && r.lastResult && r.lastResult !== "ok" && <p className="text-[11px] text-red-700">{r.lastResult}</p>}
        </div>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <Segmented size="sm" label={`Report for ${r.name}`} value={r.report} options={REPORT_OPTS} disabled={pending}
          onChange={(v) => save(v, v === "all" ? null : r.reportDhamId ?? r.dhamId)} />
        {r.report === "dham" && (
          <select value={r.reportDhamId ?? ""} disabled={pending} onChange={(e) => save("dham", Number(e.target.value) || null)} aria-label={`Dham for ${r.name}`}
            className={`rounded-full border border-stone-300 bg-white font-medium text-ink-800 shadow-sm focus:border-brand-400 focus:outline-none focus:ring-4 focus:ring-brand-100 disabled:opacity-60 min-h-8 px-3 text-xs md:text-xs! ${r.reportDhamId ? "" : "border-red-400"}`}>
            {!r.reportDhamId && <option value="">Choose Dham…</option>}
            {dhams.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
          </select>
        )}
      </div>
      <div className="flex items-center gap-2 md:justify-end">
        <Switch on={r.on} disabled={pending} label={`Daily report for ${r.name}`} onChange={(on) => run(setWhatsappRecipient, { userId: r.id, value: on ? "on" : "off" })} />
        <span className={`w-7 text-xs font-semibold ${r.on ? "text-emerald-700" : "text-ink-500"}`}>{r.on ? "ON" : "OFF"}</span>
        {r.on && connected && (
          <button type="button" disabled={pending} onClick={() => run(sendWhatsappTest, { userId: r.id })} className="btn-secondary btn-sm" title="Send the report to this person now">
            Send test
          </button>
        )}
        {confirming ? (
          <span className="flex items-center gap-1.5 rounded-full bg-red-50 py-1 pl-3 pr-1 ring-1 ring-red-200">
            <span className="text-xs font-semibold text-red-900">Remove?</span>
            <button type="button" disabled={pending} onClick={() => run(removeWhatsappRecipient, { id: r.id }, () => setConfirming(false))} className="rounded-full bg-red-600 px-3 py-1 text-xs font-semibold text-white hover:bg-red-700">Yes</button>
            <button type="button" onClick={() => setConfirming(false)} className="rounded-full px-2 py-1 text-xs font-semibold text-ink-700 hover:bg-white">No</button>
          </span>
        ) : (
          <button type="button" onClick={() => setConfirming(true)} aria-label={`Remove ${r.name}`} title="Remove from the list"
            className="grid h-9 w-9 place-items-center rounded-full text-ink-500 transition hover:bg-red-50 hover:text-red-700">🗑</button>
        )}
      </div>
    </li>
  );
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

const STATUS = {
  sent: { label: "✓ Sent", cls: "bg-stone-100 text-ink-700 ring-stone-200" },
  delivered: { label: "✓✓ Delivered", cls: "bg-sky-50 text-sky-800 ring-sky-200" },
  read: { label: "👁 Read", cls: "bg-emerald-50 text-emerald-800 ring-emerald-200" },
  failed: { label: "✕ Failed", cls: "bg-red-50 text-red-800 ring-red-200" },
} as const;

/** What Meta said happened to the last report (from the webhook). */
function StatusChip({ status, at }: { status: keyof typeof STATUS; at: string | null }) {
  const s = STATUS[status];
  return (
    <span className={`rounded-full px-1.5 py-0.5 font-semibold ring-1 ring-inset ${s.cls}`} title={at ? `Updated ${at}` : undefined} data-testid="wa-status">
      {s.label}
    </span>
  );
}

export type Reply = { id: number; phone: string; name: string; who: string | null; body: string; at: string; isNew: boolean; muted: boolean };

/** Replies people sent to the WhatsApp number. Read-only; Mute stops the auto-reply to that number. */
export function RepliesList({ replies, newCount }: { replies: Reply[]; newCount: number }) {
  const { run, pending } = useRun();
  if (!replies.length) {
    return <p className="py-6 text-center text-sm text-ink-500" data-testid="wa-replies-empty">No replies yet. When someone answers a report, it shows here.</p>;
  }
  return (
    <div data-testid="wa-replies">
      {newCount > 0 && (
        <div className="mb-2 flex justify-end">
          <button type="button" className="btn-secondary btn-sm" disabled={pending} onClick={() => run(async () => markRepliesSeen(), {})}>
            Mark all as seen
          </button>
        </div>
      )}
      <Paged as="ul" className="divide-y divide-stone-100" pageSize={10} label="replies" height="lg" testId="wa-reply-list">
        {replies.map((r) => (
          <li key={r.id} className={`flex gap-3 px-2 py-2.5 ${r.isNew ? "bg-amber-50/60" : ""}`} data-testid="wa-reply">
            <Avatar name={r.name} muted={r.muted} />
            <div className="min-w-0 flex-1">
              <p className="flex flex-wrap items-center gap-1.5 text-sm">
                <span className="font-semibold text-ink-900">{r.name}</span>
                {r.isNew && <span className="rounded-full bg-amber-100 px-1.5 text-[10px] font-bold text-amber-900">NEW</span>}
                {r.muted && <span className="rounded-full bg-stone-100 px-1.5 text-[10px] font-semibold text-ink-600">Muted</span>}
                <span className="text-xs text-ink-500">+{r.phone}{r.who ? ` · ${r.who}` : ""} · {r.at}</span>
              </p>
              <p className="mt-0.5 whitespace-pre-wrap break-words text-sm text-ink-800">{r.body}</p>
            </div>
            <button type="button" className="btn-secondary btn-sm h-fit shrink-0" disabled={pending} data-testid="wa-mute"
              onClick={() => run(setReplyMute, { phone: r.phone, mute: r.muted ? "off" : "on" })}>
              {r.muted ? "Unmute" : "Mute"}
            </button>
          </li>
        ))}
      </Paged>
    </div>
  );
}

/** Chakra Sevak: automatic answer to replies (at most once a day per number). */
export function AutoReplyForm({ on, text }: { on: boolean; text: string }) {
  return (
    <ActionForm action={saveAutoReply} resetOnSuccess={false}>
      {(st) => (
        <div className="grid gap-3">
          <Field label="Auto-reply" htmlFor="autoReplyOn" help="Sent at most once a day to each number, so it can never loop. Free (it is inside WhatsApp's 24-hour window).">
            <select id="autoReplyOn" name="autoReplyOn" defaultValue={on ? "on" : "off"} className="field-input">
              <option value="off">OFF: don&apos;t answer</option>
              <option value="on">ON: answer automatically</option>
            </select>
          </Field>
          <Field label="Reply text" htmlFor="autoReplyText" error={st.fieldErrors?.autoReplyText}>
            <textarea id="autoReplyText" name="autoReplyText" defaultValue={text} rows={3} maxLength={600} className="field-input" />
          </Field>
          <div><SubmitButton size="sm">Save auto-reply</SubmitButton></div>
        </div>
      )}
    </ActionForm>
  );
}
