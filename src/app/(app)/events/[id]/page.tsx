import Link from "next/link";
import { notFound } from "next/navigation";
import { requireUser } from "@/lib/session";
import { canManageEventsOf, canViewEvent, eventBoard, eventPhase, eventStallsOn, eventTotals, loadEvent, OFF_MESSAGE, openDayTotals, PHASE, type MemberRow } from "@/lib/events";
import { fmtDate, fmtDateTime, inr, num, todayIST } from "@/lib/format";
import { Badge, Card, EmptyState, PageHeader, StatCard } from "@/components/ui";
import { SearchPaged } from "@/components/search";
import { TabLinks, withQuery } from "@/components/tabs";
import { ChipLinks } from "@/components/chips";
import { AddGuestPanel, GuestActions } from "../stall-forms";
import { AddPeoplePanel, AddStallPanel, AssignOne, EditEventPanel, EditStallPanel, FinishEventPanel, MemberActions, ReopenStallButton } from "../forms";

type SP = { tab?: string; show?: string };

const phoneLink = (p: string | null) => (p ? <a href={`tel:${p}`} className="text-brand-700 hover:underline">{p}</a> : null);

export default async function EventPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<SP> }) {
  const u = await requireUser("devotee", "manager", "admin");
  const e = await loadEvent(Number((await params).id));
  if (!e || !(await canViewEvent(u, e))) notFound();
  const sp = await searchParams;
  const crumbs = [{ label: "Home", href: "/dashboard" }, { label: u.role === "devotee" ? "My Event Stall" : "Event Stalls", href: "/events" }, { label: e.name }];
  if (!(await eventStallsOn(e.dhamId)))
    return (
      <>
        <PageHeader title={e.name} crumbs={crumbs} />
        <EmptyState icon="🔒" title={OFF_MESSAGE}>The event and its teams are kept. They show again when it is turned on.</EmptyState>
      </>
    );

  const today = todayIST();
  const phase = eventPhase(e, today);
  const manage = canManageEventsOf(u, e.dhamId) && !u.readOnly;
  const editable = manage && e.status !== "finished";
  const [b, dayTotals, total] = await Promise.all([eventBoard(e), openDayTotals(e.id), e.sharedStalls ? eventTotals(e.id, today) : Promise.resolve(null)]);
  const open = b.stalls.filter((s) => !s.isClosed);
  const closed = b.stalls.filter((s) => s.isClosed);
  const stallOpts = open.map((s) => ({ id: s.id, name: s.name }));
  const stallName = new Map(b.stalls.map((s) => [s.id, s.name]));
  const inChargeSet = open.filter((s) => s.inChargeId).length;
  const base = `/events/${e.id}`;
  const tab = sp.tab === "people" && u.role !== "devotee" ? "people" : "board";
  const show = sp.show === "on" || sp.show === "off" ? sp.show : "all";

  return (
    <>
      <PageHeader
        title={e.name}
        crumbs={crumbs}
        doHere="Add stalls, put devotees on them and tap a devotee's Change to make them in-charge, move them or take them off."
        next="Each devotee is on at most one stall of this event. Every change is kept in the history (People tab)."
        actions={manage ? <>{editable && <EditEventPanel e={e} today={today} />}<FinishEventPanel eventId={e.id} finished={e.status === "finished"} /></> : undefined}
      />
      <p className="-mt-2 mb-4 flex flex-wrap items-center gap-2 text-sm text-ink-600">
        <Badge tone={PHASE[phase].tone}>{PHASE[phase].label}</Badge>
        <span>{e.startDate === e.endDate ? fmtDate(e.startDate) : `${fmtDate(e.startDate)} – ${fmtDate(e.endDate)}`}</span>
        {e.place && <span>· 📍 {e.place}</span>}
        <Badge tone={e.sharedStalls ? "purple" : "gray"}>{e.sharedStalls ? "Event shared stalls · one pool of books" : "Separate stalls"}</Badge>
      </p>

      {total && (
        <section className="mb-4" data-testid="event-total">
          <p className="mb-2 text-sm font-semibold text-ink-700">📊 {e.name} total · all stalls, all days</p>
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            <StatCard label="Books sold" value={num(total.sold)} icon="🛍️" tone="green" href={`${base}#stalls`} hint="Tap: see each stall" />
            <StatCard label="Money" value={inr(total.money)} icon="💰" tone="amber" href={`${base}#stalls`} hint="cash + UPI, every stall" />
            <StatCard label="On the stalls now" value={num(total.onStalls)} icon="📦" tone="blue" href={`${base}#stalls`} hint="unsold, kept aside from the Dham store" />
            <StatCard label="Today" value={`${num(total.soldToday)} · ${inr(total.moneyToday)}`} icon="📅" href={`${base}#stalls`} hint="books sold · money today" />
          </div>
        </section>
      )}

      <div className="mb-4 grid grid-cols-2 gap-3 lg:grid-cols-4">
        <StatCard label="Stalls" value={num(open.length)} icon="🏕️" href={`${base}#stalls`} hint={closed.length ? `${num(closed.length)} closed` : "Tap: see the stalls"} />
        <StatCard label="Devotees on stalls" value={num(b.current.length)} icon="👥" tone="green" href={withQuery(base, { tab: "people", show: "on" })} active={tab === "people" && show === "on"} hint="Tap: who is where" />
        <StatCard label="Not on any stall" value={num(b.notAssigned.length)} icon="🙋" tone={b.notAssigned.length ? "amber" : "gray"} href={withQuery(base, { tab: "people", show: "off" })} active={tab === "people" && show === "off"} hint={`of ${num(b.people.length)} who can be on a stall`} />
        <StatCard label="In-charge chosen" value={`${num(inChargeSet)} / ${num(open.length)}`} icon="👑" tone={inChargeSet < open.length ? "amber" : "gray"} href={`${base}#stalls`} hint={inChargeSet < open.length ? "Some stalls have no in-charge" : "Every stall has one"} />
      </div>

      {u.role !== "devotee" && (
        <TabLinks label="Event sections" items={[
          { href: base, label: "🏕️ Stalls & teams", active: tab === "board", count: open.length },
          { href: withQuery(base, { tab: "people" }), label: "👥 People", active: tab === "people", count: b.people.length },
        ]} />
      )}

      {tab === "board" ? (
        <div className="grid gap-4 lg:grid-cols-3">
          {manage && (
            <Card title={`🙋 Not on any stall (${b.notAssigned.length})`} subtitle={editable && open.length ? "Pick a stall and tap Put on." : undefined} className="lg:self-start" id="not-assigned">
              {b.notAssigned.length === 0 ? (
                <p className="text-sm text-ink-500">Everyone is on a stall. 🙏</p>
              ) : (
                <SearchPaged as="ul" className="divide-y divide-stone-100" pageSize={8} label="devotees" what="devotee" placeholder="Search name or mobile"
                  keys={b.notAssigned.map((p) => `${p.name} ${p.phone ?? ""}`)} testId="not-assigned">
                  {b.notAssigned.map((p) => (
                    <li key={p.id} className="space-y-1.5 py-2.5" data-testid="not-assigned-row">
                      <p className="text-sm font-semibold [overflow-wrap:anywhere]">{p.name} {p.role === "manager" && <Badge tone="purple">{p.isCoSevak ? "Co-Sevak" : "Sector Sevak"}</Badge>}</p>
                      {p.phone && <p className="text-xs text-ink-500">{phoneLink(p.phone)}</p>}
                      {editable && <AssignOne eventId={e.id} userId={p.id} stalls={stallOpts} />}
                    </li>
                  ))}
                </SearchPaged>
              )}
              {editable && open.length === 0 && <p className="mt-2 text-sm text-ink-500">Add a stall first.</p>}
            </Card>
          )}
          <div className={`space-y-4 ${manage ? "lg:col-span-2" : "lg:col-span-3"}`} id="stalls">
            {editable && (
              <Card title="Stalls">
                <AddStallPanel eventId={e.id} first={open.length === 0}
                  summary={`${num(open.length)} ${open.length === 1 ? "stall" : "stalls"} · ${num(b.current.length)} devotees on them`} />
              </Card>
            )}
            {open.length === 0 && !editable && <EmptyState icon="🏕️" title="No stalls yet." />}
            <div className="grid gap-4 md:grid-cols-2">
              {open.map((s) => {
                const team = b.teams.get(s.id) ?? [];
                const ic = team.find((m) => m.user_id === s.inChargeId);
                const others = [...b.notAssigned.map((p) => ({ id: p.id, name: p.name, phone: p.phone })),
                  ...b.current.filter((m) => m.stall_id !== s.id).map((m) => ({ id: m.user_id, name: m.name, phone: m.phone, now: stallName.get(m.stall_id) }))];
                return (
                  <Card key={s.id} title={`🏕️ ${s.name}`} subtitle={s.placeNote ? `📍 ${s.placeNote}` : undefined}
                    actions={editable ? <EditStallPanel eventId={e.id} stall={s} /> : undefined}>
                    <div data-testid={`stall-${s.id}`}>
                      <p className="mb-2 text-sm">
                        {ic ? <>👑 In-charge: <b>{ic.name}</b> {phoneLink(ic.phone)}</> : <Badge tone="amber">No in-charge yet</Badge>}
                      </p>
                      {(() => {
                        const t = dayTotals.get(s.id);
                        return (
                          <div className="mb-2 flex flex-wrap items-center justify-between gap-2 rounded-xl bg-stone-50 px-3 py-2 text-sm">
                            <span className="text-ink-600" data-testid={`stall-today-${s.id}`}>
                              {t ? <>📚 {num(t.given)} given · {num(t.sold)} sold · {num(t.left)} left · {inr(t.money)}{t.day < today ? <Badge tone="amber">Not closed since {fmtDate(t.day)}</Badge> : null}</> : "No books on the stall now"}
                            </span>
                            <Link href={`${base}/stall/${s.id}`} className="btn-primary btn-sm" data-testid={`open-stall-${s.id}`}>{t ? "Open stall →" : "Books & selling →"}</Link>
                          </div>
                        );
                      })()}
                      {team.length + (b.guestTeams.get(s.id)?.length ?? 0) === 0 ? (
                        <p className="text-sm text-ink-500">No devotees on this stall yet.</p>
                      ) : (
                        <ul className="divide-y divide-stone-100 rounded-xl ring-1 ring-stone-200">
                          {team.map((m) => (
                            <li key={m.id} className="flex flex-wrap items-center gap-2 px-3 py-2" data-testid="team-row">
                              <span className="min-w-0 flex-1">
                                <span className="block text-sm font-semibold [overflow-wrap:anywhere]">{m.user_id === s.inChargeId && "👑 "}{m.name}</span>
                                {m.phone && <span className="block text-xs text-ink-500">{phoneLink(m.phone)}</span>}
                              </span>
                              {editable && <MemberActions eventId={e.id} stall={{ id: s.id, name: s.name }} member={{ id: m.id, userId: m.user_id, name: m.name }} isInCharge={m.user_id === s.inChargeId} stalls={stallOpts} />}
                            </li>
                          ))}
                          {(b.guestTeams.get(s.id) ?? []).map((g) => (
                            <li key={`g${g.id}`} className="flex flex-wrap items-center gap-2 px-3 py-2" data-testid="guest-row">
                              <span className="min-w-0 flex-1">
                                <span className="block text-sm font-semibold [overflow-wrap:anywhere]">{g.name} <Badge tone="gray">Helper · not registered</Badge></span>
                                {g.phone && <span className="block text-xs text-ink-500">{phoneLink(g.phone)}</span>}
                              </span>
                              {editable && <GuestActions eventId={e.id} guest={{ id: g.id, name: g.name }} stalls={stallOpts} current={s.id} />}
                            </li>
                          ))}
                        </ul>
                      )}
                      <p className="mt-2 text-xs text-ink-500">{num(team.length)} {team.length === 1 ? "devotee" : "devotees"}{b.guestTeams.get(s.id)?.length ? ` · ${num(b.guestTeams.get(s.id)!.length)} helpers` : ""}</p>
                      {editable && <div className="mt-2 flex flex-wrap gap-x-4 gap-y-2"><AddPeoplePanel eventId={e.id} stall={{ id: s.id, name: s.name }} people={others} /><AddGuestPanel eventId={e.id} stallId={s.id} stallName={s.name} /></div>}
                    </div>
                  </Card>
                );
              })}
            </div>
            {closed.length > 0 && manage && (
              <Card title={`Closed stalls (${closed.length})`}>
                <ul className="divide-y divide-stone-100">
                  {closed.map((s) => (
                    <li key={s.id} className="flex flex-wrap items-center justify-between gap-2 py-2 text-sm">
                      <span className="[overflow-wrap:anywhere]">{s.name}{s.placeNote ? ` · ${s.placeNote}` : ""}</span>
                      {editable && <ReopenStallButton eventId={e.id} stallId={s.id} />}
                    </li>
                  ))}
                </ul>
              </Card>
            )}
          </div>
        </div>
      ) : (
        <PeopleTab eventId={e.id} base={base} show={show} board={b} stallName={stallName} inCharge={new Map(b.stalls.map((s) => [s.id, s.inChargeId]))} editable={editable} stallOpts={stallOpts} />
      )}
    </>
  );
}

/** Devotee lookup: every person who can be on a stall, where they are now and where they were in this event. */
function PeopleTab({ eventId, base, show, board, stallName, inCharge, editable, stallOpts }: {
  eventId: number; base: string; show: "all" | "on" | "off"; board: Awaited<ReturnType<typeof eventBoard>>;
  stallName: Map<number, string>; inCharge: Map<number, string | null>; editable: boolean; stallOpts: { id: number; name: string }[];
}) {
  const past = new Map<string, MemberRow[]>();
  for (const m of board.members) if (m.removed_at) past.set(m.user_id, [...(past.get(m.user_id) ?? []), m]);
  // People who were on a stall but can no longer be (e.g. Book Distribution turned off) still show with their history.
  const known = new Set(board.people.map((p) => p.id));
  const extra = [...new Map(board.members.filter((m) => !known.has(m.user_id)).map((m) => [m.user_id, { id: m.user_id, name: m.name, phone: m.phone, role: "devotee", isCoSevak: false }])).values()];
  const everyone = [...board.people, ...extra];
  const list = everyone.filter((p) => (show === "on" ? board.onStall.has(p.id) : show === "off" ? !board.onStall.has(p.id) : true));
  return (
    <Card title={show === "on" ? `On a stall (${list.length})` : show === "off" ? `Not on any stall (${list.length})` : `Everyone (${list.length})`}>
      <div className="mb-3">
        <ChipLinks label="Show" items={[
          { href: withQuery(base, { tab: "people" }), label: `All ${everyone.length}`, active: show === "all" },
          { href: withQuery(base, { tab: "people", show: "on" }), label: `On a stall ${board.onStall.size}`, active: show === "on" },
          { href: withQuery(base, { tab: "people", show: "off" }), label: `Not on any stall ${board.notAssigned.length}`, active: show === "off" },
        ]} />
      </div>
      {list.length === 0 ? (
        <EmptyState icon="👥" title={show === "off" ? "Everyone is on a stall." : "Nobody here yet."} />
      ) : (
        <SearchPaged as="ul" className="divide-y divide-stone-100" pageSize={15} label="people" what="devotee" placeholder="Search a devotee by name or mobile"
          keys={list.map((p) => `${p.name} ${p.phone ?? ""} ${stallName.get(board.onStall.get(p.id) ?? -1) ?? ""}`)} testId="people">
          {list.map((p) => {
            const now = board.onStall.get(p.id);
            const cur = board.current.find((m) => m.user_id === p.id);
            const hist = past.get(p.id) ?? [];
            return (
              <li key={p.id} className="py-3" data-testid="people-row">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-semibold [overflow-wrap:anywhere]">{p.name}</span>
                  {now ? <Badge tone="green">🏕️ {stallName.get(now)}</Badge> : <Badge tone="amber">Not on any stall</Badge>}
                  {now && inCharge.get(now) === p.id && <Badge tone="amber">👑 In-charge</Badge>}
                </div>
                <p className="text-xs text-ink-500">
                  {p.phone && <>{phoneLink(p.phone)} · </>}
                  {cur ? `on ${stallName.get(now!)} since ${fmtDateTime(cur.added_at)}${cur.added_by_name ? ` (by ${cur.added_by_name})` : ""}` : "not on a stall now"}
                </p>
                {hist.length > 0 && (
                  <ul className="mt-1 space-y-0.5 text-xs text-ink-500">
                    {hist.map((h) => (
                      <li key={h.id}>Earlier: {stallName.get(h.stall_id)} · {fmtDateTime(h.added_at)} → {fmtDateTime(h.removed_at)}</li>
                    ))}
                  </ul>
                )}
                {editable && !now && <div className="mt-1.5"><AssignOne eventId={eventId} userId={p.id} stalls={stallOpts} /></div>}
              </li>
            );
          })}
        </SearchPaged>
      )}
      {board.guestRows.length > 0 && show !== "off" && (
        <div className="mt-4 border-t border-stone-100 pt-3" data-testid="guests-list">
          <p className="mb-1 text-sm font-semibold">Helpers who are not registered ({board.guests.length} on stalls now)</p>
          <ul className="divide-y divide-stone-100 text-sm">
            {board.guestRows.map((g) => (
              <li key={g.id} className="py-2">
                <b>{g.name}</b>{g.phone && <> · {phoneLink(g.phone)}</>} · {stallName.get(g.stall_id)}
                <span className="block text-xs text-ink-500">{fmtDateTime(g.added_at)}{g.removed_at ? ` → ${fmtDateTime(g.removed_at)}` : " → now"}{g.added_by_name ? ` (added by ${g.added_by_name})` : ""}</span>
              </li>
            ))}
          </ul>
        </div>
      )}
      <p className="mt-3 text-xs text-ink-500">For a devotee's stalls in every event, open them from <Link href="/dham" className="text-brand-700 underline">Dhams & Devotees</Link>.</p>
    </Card>
  );
}
