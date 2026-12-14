import Link from "next/link";
import { requireUser } from "@/lib/session";
import { enabledDhams, eventPhase, eventsFor, OFF_MESSAGE, PHASE, stallHistory } from "@/lib/events";
import { fmtDate, num, todayIST } from "@/lib/format";
import { Badge, Card, EmptyState, PageHeader } from "@/components/ui";
import { Paged } from "@/components/paged";
import { CreateEventForm } from "./forms";

const dates = (a: string, b: string) => (a === b ? fmtDate(a) : `${fmtDate(a)} – ${fmtDate(b)}`);

export default async function EventsPage() {
  const u = await requireUser("devotee", "manager", "admin");
  const crumbs = [{ label: "Home", href: "/dashboard" }, { label: "Event Stalls" }];
  if (!u.eventStalls)
    return (
      <>
        <PageHeader title="Event Stalls" crumbs={crumbs} />
        <EmptyState icon="🔒" title={OFF_MESSAGE}>{u.role === "admin" ? "Turn it on for a Dham in Dham Settings." : "Your Chakra Sevak can turn it on in Dham Settings."}</EmptyState>
      </>
    );
  const today = todayIST();
  if (u.role === "devotee") return <DevoteeView userId={u.id} />;

  const [list, dhams] = await Promise.all([eventsFor(u), u.role === "admin" ? enabledDhams() : Promise.resolve(undefined)]);
  const canCreate = !u.readOnly;
  return (
    <>
      <PageHeader title="Event Stalls" crumbs={crumbs}
        doHere="Create an event (a festival or a big site), add as many stalls as you need, and put devotees on each stall with one in-charge."
        next="Open an event to see who is on which stall and who is not on any stall yet." />
      <div className="grid gap-4 lg:grid-cols-5">
        {canCreate && (
          <Card title="New event" className="lg:col-span-2 lg:self-start">
            <CreateEventForm today={today} dhams={dhams} />
          </Card>
        )}
        <Card title={`Events (${list.length})`} className={canCreate ? "lg:col-span-3" : "lg:col-span-5"}>
          {list.length === 0 ? (
            <EmptyState icon="🏕️" title="No events yet.">Create one, then add its stalls.</EmptyState>
          ) : (
            <Paged as="ul" className="divide-y divide-stone-100" pageSize={10} label="events">
              {list.map((e) => {
                const ph = PHASE[eventPhase({ status: e.status, startDate: e.start_date, endDate: e.end_date }, today)];
                return (
                  <li key={e.id} className="card-link relative py-3">
                    <Link href={`/events/${e.id}`} className="flex flex-wrap items-center gap-2 after:absolute after:inset-0" data-testid="event-row">
                      <span className="font-semibold text-ink-900 [overflow-wrap:anywhere]">{e.name}</span>
                      <Badge tone={ph.tone}>{ph.label}</Badge>
                    </Link>
                    <p className="text-sm text-ink-500">
                      {dates(e.start_date, e.end_date)}{e.place ? ` · ${e.place}` : ""}{u.role === "admin" ? ` · ${e.dham}` : ""} · {num(e.stalls)} {e.stalls === 1 ? "stall" : "stalls"} · {num(e.people)} on stalls
                    </p>
                  </li>
                );
              })}
            </Paged>
          )}
        </Card>
      </div>
    </>
  );
}

/** A devotee: the stalls they are on now, and where they were before. */
async function DevoteeView({ userId }: { userId: string }) {
  const rows = await stallHistory(userId);
  const now = rows.filter((r) => !r.removed_at && r.status !== "finished");
  const before = rows.filter((r) => !now.includes(r));
  return (
    <>
      <PageHeader title="My Event Stall" crumbs={[{ label: "Home", href: "/dashboard" }, { label: "My Event Stall" }]}
        doHere="See which stall you are on, who is in-charge and who else is in your team." />
      {rows.length === 0 ? (
        <EmptyState icon="🏕️" title="You are not on any event stall yet.">Your Sector Sevak puts devotees on stalls. You'll get a notification.</EmptyState>
      ) : (
        <div className="space-y-4">
          {now.map((r) => (
            <Card key={r.id} title={`🏕️ ${r.stall}`} subtitle={`${r.event} · ${dates(r.start_date, r.end_date)}`}>
              <p className="text-sm">{r.is_in_charge ? <Badge tone="amber">👑 You are the in-charge</Badge> : <>In-charge: <b>{r.in_charge ?? "not chosen yet"}</b></>}</p>
              {r.place_note && <p className="mt-1 text-sm text-ink-500">📍 {r.place_note}</p>}
              <div className="mt-3 flex flex-wrap gap-2">
                <Link href={`/events/${r.event_id}/stall/${r.stall_id}`} className="btn-primary btn-sm" data-testid="open-my-stall">Open my stall →</Link>
                <Link href={`/events/${r.event_id}`} className="btn-secondary btn-sm">See all stalls</Link>
              </div>
            </Card>
          ))}
          {before.length > 0 && (
            <Card title="Before">
              <ul className="divide-y divide-stone-100">
                {before.map((r) => (
                  <li key={r.id} className="py-2 text-sm">
                    <b>{r.stall}</b> · {r.event} · {dates(r.start_date, r.end_date)}
                  </li>
                ))}
              </ul>
            </Card>
          )}
          {now.length === 0 && <p className="text-sm text-ink-500">You are not on a stall right now.</p>}
        </div>
      )}
    </>
  );
}
