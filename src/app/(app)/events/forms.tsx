"use client";

import { useMemo, useState } from "react";
import * as A from "@/app/actions/events";
import type { ActionState } from "@/lib/action";
import { toast } from "@/components/toast";
import { ActionForm, SubmitButton } from "@/components/client";
import { EditPanel } from "@/components/edit-panel";
import { Field } from "@/components/ui";
import { matches, NoMatch, SearchBox } from "@/components/search";

/**
 * Most of these forms sit in rows that move or vanish once saved (a devotee leaves "Not on any stall").
 * So a success is shown here at once, before the refreshed page removes the form.
 */
const sure = (action: (s: ActionState, fd: FormData) => Promise<ActionState>) => async (st: ActionState, fd: FormData) => {
  const r = await action(st, fd);
  if (r?.status !== "success" || !r.message) return r;
  toast({ tone: "success", title: r.message, detail: r.detail, next: r.next });
  return { ...r, message: undefined };
};
const addStall = sure(A.addStall), assignToStall = sure(A.assignToStall), removeFromStall = sure(A.removeFromStall), setEventFinished = sure(A.setEventFinished),
  setInCharge = sure(A.setInCharge), setStallClosed = sure(A.setStallClosed), updateEvent = sure(A.updateEvent), updateStall = sure(A.updateStall);
const createEvent = A.createEvent;

type Ev = { id: number; name: string; place: string | null; startDate: string; endDate: string; sharedStalls: boolean };
type StallOpt = { id: number; name: string };

function EventFields({ s, e, today }: { s: { fieldErrors?: Record<string, string> }; e?: Ev; today: string }) {
  return (
    <>
      <Field label="Event name" htmlFor="ev-name" error={s.fieldErrors?.name}>
        <input id="ev-name" name="name" className="field-input" defaultValue={e?.name} placeholder="e.g. Gita Jayanti Mela" data-testid="event-name" />
      </Field>
      <Field label="Place" htmlFor="ev-place" optional error={s.fieldErrors?.place}>
        <input id="ev-place" name="place" className="field-input" defaultValue={e?.place ?? ""} placeholder="e.g. NTR Stadium" />
      </Field>
      <div className="grid grid-cols-2 gap-3">
        <Field label="First day" htmlFor="ev-start" error={s.fieldErrors?.startDate}>
          <input id="ev-start" name="startDate" type="date" className="field-input" defaultValue={e?.startDate ?? today} />
        </Field>
        <Field label="Last day" htmlFor="ev-end" error={s.fieldErrors?.endDate}>
          <input id="ev-end" name="endDate" type="date" className="field-input" defaultValue={e?.endDate ?? today} />
        </Field>
      </div>
      <StallKind shared={e?.sharedStalls ?? false} />
    </>
  );
}

/** Separate stalls (as before) or shared stalls (one pool of Dham books, Move books, one event total). */
function StallKind({ shared }: { shared: boolean }) {
  const [v, setV] = useState(shared ? "shared" : "separate");
  const opts = [
    { v: "separate", title: "Separate stalls", text: "Each stall keeps its own books and totals." },
    { v: "shared", title: "Event shared stalls", text: "All stalls of this event share the books: move books between stalls and see one total for the event." },
  ];
  return (
    <fieldset>
      <legend className="mb-1 text-sm font-semibold">How do the stalls work?</legend>
      <div className="grid gap-2 sm:grid-cols-2">
        {opts.map((o) => (
          <label key={o.v} className={`tap flex cursor-pointer items-start gap-2 rounded-xl border px-3 py-2.5 text-sm ${v === o.v ? "sel-chip" : "border-stone-300 bg-white"}`}>
            <input type="radio" name="stallKind" value={o.v} checked={v === o.v} onChange={() => setV(o.v)} className="mt-1" data-testid={`stall-kind-${o.v}`} />
            <span><b className="block">{o.title}</b><span className="text-xs text-ink-600">{o.text}</span></span>
          </label>
        ))}
      </div>
    </fieldset>
  );
}

export function CreateEventForm({ today, dhams }: { today: string; dhams?: { id: number; name: string }[] }) {
  return (
    <ActionForm action={createEvent}>
      {(s) => (
        <>
          {dhams && (
            <Field label="Dham" htmlFor="ev-dham" error={s.fieldErrors?.dhamId}>
              <select id="ev-dham" name="dhamId" className="field-input" defaultValue={dhams.length === 1 ? dhams[0].id : ""}>
                {dhams.length > 1 && <option value="">— choose —</option>}
                {dhams.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
              </select>
            </Field>
          )}
          <EventFields s={s} today={today} />
          <SubmitButton pending="Creating…">Create event</SubmitButton>
        </>
      )}
    </ActionForm>
  );
}

export function EditEventPanel({ e, today }: { e: Ev; today: string }) {
  return (
    <EditPanel label="✏️ Edit event" title="Edit event" className="" testId="edit-event">
      <ActionForm action={updateEvent} className="space-y-3">
        {(s) => (
          <>
            <input type="hidden" name="eventId" value={e.id} />
            <EventFields s={s} e={e} today={today} />
            <SubmitButton size="sm" pending="Saving…">Save</SubmitButton>
          </>
        )}
      </ActionForm>
    </EditPanel>
  );
}

export function FinishEventPanel({ eventId, finished }: { eventId: number; finished: boolean }) {
  if (finished)
    return (
      <ActionForm action={setEventFinished} className="">
        <input type="hidden" name="eventId" value={eventId} />
        <input type="hidden" name="finish" value="0" />
        <SubmitButton size="sm" variant="secondary" pending="Opening…">Open event again</SubmitButton>
      </ActionForm>
    );
  return (
    <EditPanel label="Finish event" title="Finish this event?" tone="danger" className="" testId="finish-event">
      <ActionForm action={setEventFinished} className="space-y-3">
        <input type="hidden" name="eventId" value={eventId} />
        <input type="hidden" name="finish" value="1" />
        <p className="text-sm text-ink-600">Everyone is taken off the stalls. Who was on which stall stays in the history. You can open it again later.</p>
        <SubmitButton size="sm" variant="danger" pending="Finishing…">Yes, finish event</SubmitButton>
      </ActionForm>
    </EditPanel>
  );
}

/**
 * Add a stall. With no stall yet the form shows open; it stays open (same form, so its message still shows)
 * until the page is opened again, then it sits behind "＋ Add stall".
 */
export function AddStallPanel({ eventId, first, summary }: { eventId: number; first?: boolean; summary?: string }) {
  const [inline] = useState(!!first);
  const form = (
    <ActionForm action={addStall} className="space-y-3">
      {(s) => (
        <>
          <input type="hidden" name="eventId" value={eventId} />
          <Field label="Stall name" htmlFor="st-name" error={s.fieldErrors?.name}>
            <input id="st-name" name="name" className="field-input" placeholder="e.g. Gate 1 stall" data-testid="stall-name" />
          </Field>
          <Field label="Where exactly" htmlFor="st-place" optional error={s.fieldErrors?.placeNote}>
            <input id="st-place" name="placeNote" className="field-input" placeholder="e.g. Near the main gate, left side" />
          </Field>
          <SubmitButton size="sm" pending="Adding…">Add stall</SubmitButton>
        </>
      )}
    </ActionForm>
  );
  if (inline) return form;
  return (
    <div className="flex flex-wrap items-center justify-between gap-2">
      {summary && <p className="text-sm text-ink-500">{summary}</p>}
      <EditPanel label="＋ Add stall" title="Add a stall" className="" testId="add-stall">{form}</EditPanel>
    </div>
  );
}

export function EditStallPanel({ eventId, stall }: { eventId: number; stall: { id: number; name: string; placeNote: string | null } }) {
  return (
    <EditPanel label="Edit" title={`Edit “${stall.name}”`} inline className="" testId={`edit-stall-${stall.id}`}>
      <ActionForm action={updateStall} className="space-y-3">
        {(s) => (
          <>
            <input type="hidden" name="eventId" value={eventId} />
            <input type="hidden" name="stallId" value={stall.id} />
            <Field label="Stall name" htmlFor={`sn-${stall.id}`} error={s.fieldErrors?.name}>
              <input id={`sn-${stall.id}`} name="name" className="field-input" defaultValue={stall.name} />
            </Field>
            <Field label="Where exactly" htmlFor={`sp-${stall.id}`} optional>
              <input id={`sp-${stall.id}`} name="placeNote" className="field-input" defaultValue={stall.placeNote ?? ""} />
            </Field>
            <SubmitButton size="sm" pending="Saving…">Save</SubmitButton>
          </>
        )}
      </ActionForm>
      <div className="mt-4 border-t border-stone-100 pt-3">
        <ActionForm action={setStallClosed} className="space-y-2">
          <input type="hidden" name="eventId" value={eventId} />
          <input type="hidden" name="stallId" value={stall.id} />
          <input type="hidden" name="close" value="1" />
          <p className="text-xs text-ink-500">Closing the stall for good takes its team off it; they show in “Not on any stall”.</p>
          <SubmitButton size="sm" variant="danger" noCancel pending="Closing…">Close this stall</SubmitButton>
        </ActionForm>
      </div>
    </EditPanel>
  );
}

export function ReopenStallButton({ eventId, stallId }: { eventId: number; stallId: number }) {
  return (
    <ActionForm action={setStallClosed} className="">
      <input type="hidden" name="eventId" value={eventId} />
      <input type="hidden" name="stallId" value={stallId} />
      <input type="hidden" name="close" value="0" />
      <SubmitButton size="sm" variant="secondary" pending="…">Open again</SubmitButton>
    </ActionForm>
  );
}

/** One person: pick a stall and put them on it (used for "Not on any stall" rows and for Move). */
export function AssignOne({ eventId, userId, stalls, current, label = "Put on" }: { eventId: number; userId: string; stalls: StallOpt[]; current?: number; label?: string }) {
  const options = stalls.filter((s) => s.id !== current);
  if (!options.length) return null;
  return (
    <ActionForm action={assignToStall} className="flex flex-wrap items-center gap-2">
      <input type="hidden" name="eventId" value={eventId} />
      <input type="hidden" name="userId" value={userId} />
      <select name="stallId" aria-label="Stall" className="field-input !min-h-9 w-auto max-w-full py-1 text-sm" defaultValue={options.length === 1 ? options[0].id : ""} data-testid={`pick-stall-${userId}`}>
        {options.length > 1 && <option value="">Choose stall…</option>}
        {options.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
      </select>
      <SubmitButton size="sm" variant={current ? "secondary" : "primary"} pending="…">{label}</SubmitButton>
    </ActionForm>
  );
}

type Pick = { id: string; name: string; phone: string | null; now?: string };

/** Put several people on one stall at once. Not-assigned people first; people on another stall are moved. */
export function AddPeoplePanel({ eventId, stall, people }: { eventId: number; stall: StallOpt; people: Pick[] }) {
  const [q, setQ] = useState("");
  const [n, setN] = useState(0);
  const shown = useMemo(() => new Set(people.filter((p) => matches(`${p.name} ${p.phone ?? ""} ${p.now ?? ""}`, q)).map((p) => p.id)), [people, q]);
  if (!people.length) return null;
  return (
    <EditPanel label="＋ Add devotees" title={`Add devotees to “${stall.name}”`} className="" testId={`add-people-${stall.id}`}>
      <ActionForm action={async (st, fd) => { const r = await assignToStall(st, fd); if (r.status === "success") setN(0); return r; }} className="space-y-3">
        <input type="hidden" name="eventId" value={eventId} />
        <input type="hidden" name="stallId" value={stall.id} />
        <SearchBox value={q} onChange={setQ} placeholder="Type a name or mobile number" />
        {shown.size === 0 && <NoMatch q={q.trim()} what="devotee" onClear={() => setQ("")} />}
        {/* Every row stays in the form (search only hides rows), so ticked people are always sent. */}
        <ul className="scroll-panel divide-y divide-stone-100 rounded-xl ring-1 ring-stone-200" onChange={(e) => setN((e.currentTarget as HTMLElement).querySelectorAll("input:checked").length)}>
          {people.map((p) => (
            <li key={p.id} hidden={!shown.has(p.id)}>
              <label className="flex cursor-pointer items-center gap-3 px-3 py-2.5 hover:bg-stone-50">
                <input type="checkbox" name="userId" value={p.id} className="h-5 w-5 shrink-0" data-testid={`tick-${p.id}`} />
                <span className="min-w-0 flex-1">
                  <span className="block text-sm font-semibold [overflow-wrap:anywhere]">{p.name}</span>
                  <span className="block text-xs text-ink-500">{[p.phone, p.now ? `now on ${p.now} (will move)` : "not on any stall"].filter(Boolean).join(" · ")}</span>
                </span>
              </label>
            </li>
          ))}
        </ul>
        <SubmitButton size="sm" pending="Adding…">{n ? `Add ${n} to ${stall.name}` : `Add to ${stall.name}`}</SubmitButton>
      </ActionForm>
    </EditPanel>
  );
}

export function MemberActions({ eventId, stall, member, isInCharge, stalls }: {
  eventId: number; stall: StallOpt; member: { id: number; userId: string; name: string }; isInCharge: boolean; stalls: StallOpt[];
}) {
  return (
    <EditPanel label="Change" title={member.name} inline className="" testId={`member-${member.userId}`}>
      <div className="space-y-4">
        <ActionForm action={setInCharge} className="">
          <input type="hidden" name="eventId" value={eventId} />
          <input type="hidden" name="stallId" value={stall.id} />
          <input type="hidden" name="userId" value={isInCharge ? "" : member.userId} />
          <SubmitButton size="sm" variant={isInCharge ? "secondary" : "primary"} noCancel pending="Saving…">{isInCharge ? "Remove as in-charge" : `👑 Make in-charge of ${stall.name}`}</SubmitButton>
        </ActionForm>
        {stalls.length > 1 && (
          <div>
            <p className="mb-1 text-xs font-semibold text-ink-600">Move to another stall</p>
            <AssignOne eventId={eventId} userId={member.userId} stalls={stalls} current={stall.id} label="Move" />
          </div>
        )}
        <ActionForm action={removeFromStall} className="">
          <input type="hidden" name="eventId" value={eventId} />
          <input type="hidden" name="memberId" value={member.id} />
          <SubmitButton size="sm" variant="danger" pending="Removing…">Take off this stall</SubmitButton>
        </ActionForm>
      </div>
    </EditPanel>
  );
}
