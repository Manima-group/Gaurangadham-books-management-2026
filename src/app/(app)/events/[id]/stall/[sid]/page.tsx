import { notFound } from "next/navigation";
import { and, eq, inArray, isNull, ne } from "drizzle-orm";
import { db, schema } from "@/db";
import { requireUser } from "@/lib/session";
import {
  canManageEventsOf, canViewEvent, dayBooks, dayMoneyState, dayRef, daySales, eventPhase, eventStallsOn, isOnStall, loadEvent, OFF_MESSAGE, openDayOf, stallDays,
} from "@/lib/events";
import { availableFor } from "@/lib/transfers";
import { H, pendingReportedQty } from "@/lib/stock";
import { fmtDate, fmtDateTime, inr, num, todayIST } from "@/lib/format";
import { Alert, Badge, Card, EmptyState, PageHeader, StatCard } from "@/components/ui";
import { EditPanel } from "@/components/edit-panel";
import { Paged } from "@/components/paged";
import { AckForm, CloseDayForm, GiveBooksForm, MoveBooksForm, StallSellForm, UndoSaleForm } from "../../../stall-forms";

const MODE = { cash: "Cash", upi: "UPI", split: "Cash + UPI" } as const;

export default async function StallPage({ params }: { params: Promise<{ id: string; sid: string }> }) {
  const u = await requireUser("devotee", "manager", "admin");
  const { id, sid } = await params;
  const e = await loadEvent(Number(id));
  if (!e || !(await canViewEvent(u, e))) notFound();
  const [s] = await db.select().from(schema.eventStall).where(and(eq(schema.eventStall.id, Number(sid)), eq(schema.eventStall.eventId, e.id)));
  if (!s) notFound();
  const crumbs = [{ label: "Home", href: "/dashboard" }, { label: u.role === "devotee" ? "My Event Stall" : "Event Stalls", href: "/events" }, { label: e.name, href: `/events/${e.id}` }, { label: s.name }];
  if (!(await eventStallsOn(e.dhamId)))
    return (<><PageHeader title={s.name} crumbs={crumbs} /><EmptyState icon="🔒" title={OFF_MESSAGE} /></>);

  const today = todayIST();
  const manager = canManageEventsOf(u, e.dhamId) && !u.readOnly;
  const member = u.dhamId === e.dhamId && (await isOnStall(s.id, u.id));
  const inCharge = s.inChargeId === u.id;
  const live = e.status !== "finished" && !s.isClosed;
  const running = eventPhase(e, today) === "running";
  const day = await openDayOf(s.id);
  const [books, sales, days, team, guests] = await Promise.all([
    day ? dayBooks(day.id, e.dhamId) : Promise.resolve([]),
    day ? daySales(day.id) : Promise.resolve([]),
    stallDays(s.id),
    db.select({ id: schema.user.id, name: schema.user.name, phone: schema.user.phone }).from(schema.eventStallMember)
      .innerJoin(schema.user, eq(schema.user.id, schema.eventStallMember.userId))
      .where(and(eq(schema.eventStallMember.stallId, s.id), isNull(schema.eventStallMember.removedAt))).orderBy(schema.user.name),
    db.select().from(schema.eventStallGuest).where(and(eq(schema.eventStallGuest.stallId, s.id), isNull(schema.eventStallGuest.removedAt))).orderBy(schema.eventStallGuest.name),
  ]);
  const canSell = live && !!day && (member || manager) && !u.readOnly;
  const canClose = live && !!day && (inCharge || manager) && !u.readOnly;
  const given = books.reduce((a, b) => a + b.given, 0), sold = books.reduce((a, b) => a + b.sold, 0);
  const money = sales.reduce((a, x) => a + x.total_paise, 0);

  // Free copies for the give / bring forms.
  const bookRows = await db.select({ id: schema.book.id, title: schema.book.title, language: schema.book.language }).from(schema.book).orderBy(schema.book.title, schema.book.language);
  const freeList = (m: Map<number, number>) => bookRows.map((b) => ({ ...b, free: Math.max(m.get(b.id) ?? 0, 0) })).filter((b) => b.free > 0);
  const dhamFree = manager && live && running ? freeList(await availableFor(H.dham(e.dhamId))) : [];
  let myFree: ReturnType<typeof freeList> = [];
  if (member && live && running && u.canDistribute) {
    const [av, pend] = await Promise.all([availableFor(H.devotee(u.id)), pendingReportedQty(u.id)]);
    for (const [b, q] of pend) av.set(b, (av.get(b) ?? 0) - q);
    myFree = freeList(av);
  }
  const recipients = [...team.map((t) => ({ id: t.id, name: t.name })), ...(team.some((t) => t.id === u.id) ? [] : [{ id: u.id, name: u.name }])];
  // Days I brought books to and haven't confirmed getting them back.
  const ackDue = days.length
    ? await db.selectDistinct({ dayId: schema.eventStallCloseLine.dayId }).from(schema.eventStallCloseLine)
        .where(and(inArray(schema.eventStallCloseLine.dayId, days.filter((d) => d.status === "closed").map((d) => d.id).concat(-1)), eq(schema.eventStallCloseLine.holder, H.devotee(u.id))))
    : [];
  const acked = new Set((await db.select({ d: schema.eventStallAck.dayId }).from(schema.eventStallAck).where(eq(schema.eventStallAck.userId, u.id))).map((x) => x.d));
  const toAck = ackDue.map((x) => x.dayId).filter((d) => !acked.has(d));
  const ic = team.find((t) => t.id === s.inChargeId);
  // Shared stalls: unsold Dham-store copies can move to another open stall of the event.
  const canMove = e.sharedStalls && live && running && !!day && (manager || inCharge) && !u.readOnly;
  const otherStalls = canMove
    ? await db.select({ id: schema.eventStall.id, name: schema.eventStall.name }).from(schema.eventStall)
        .where(and(eq(schema.eventStall.eventId, e.id), eq(schema.eventStall.isClosed, false), ne(schema.eventStall.id, s.id))).orderBy(schema.eventStall.name)
    : [];
  const movable = books.map((b) => ({ id: b.bookId, title: b.title, language: b.language, movable: Math.max(Math.min(b.fromDham, b.left), 0) })).filter((b) => b.movable > 0);

  return (
    <>
      <PageHeader title={`🏕️ ${s.name}`} crumbs={crumbs}
        doHere="Give books to the stall, record each sale with Quick Sell, and at day end count what is left and close the stall for today."
        next="Books stay on the Dham's (or the devotee's) books, kept aside for the stall. Closing posts the sold copies and frees the rest." />
      <p className="-mt-2 mb-4 flex flex-wrap items-center gap-2 text-sm text-ink-600">
        {day ? <Badge tone="green">Open · {fmtDate(day.day)}</Badge> : <Badge tone="gray">No books on the stall now</Badge>}
        <span>{e.name}</span>{e.sharedStalls && <Badge tone="purple">Event shared stalls</Badge>}{s.placeNote && <span>· 📍 {s.placeNote}</span>}
        <span>· 👑 {ic ? ic.name : "no in-charge yet"}</span>
      </p>

      {toAck.map((d) => (
        <div key={d} className="mb-4"><Alert tone="amber" title={`Your books from ${dayRef(d)} are back with you`}>Please check and confirm. <AckForm dayId={d} /></Alert></div>
      ))}
      {day && day.day < today && <div className="mb-4"><Alert tone="amber" title={`This stall day (${fmtDate(day.day)}) is not closed yet.`}>Please count and close it so the books are free again.</Alert></div>}

      <div className="mb-4 grid grid-cols-2 gap-3 lg:grid-cols-4">
        <StatCard label="Books given" value={num(given)} icon="📚" hint={day ? "today, from store + devotees" : "nothing yet"} />
        <StatCard label="Sold" value={num(sold)} icon="🛍️" tone="green" />
        <StatCard label="Left on the stall" value={num(given - sold)} icon="📦" tone="blue" />
        <StatCard label="Money today" value={inr(money)} icon="💰" tone="amber" hint={`${num(sales.filter((x) => !x.reversal_of).length)} sales`} />
      </div>

      <div className="grid gap-4 lg:grid-cols-5">
        <div className="min-w-0 space-y-4 lg:col-span-3">
          {canSell && books.some((b) => b.left > 0) && (
            <Card title="🛍️ Quick Sell" id="sell">
              <StallSellForm eventId={e.id} stallId={s.id} me={u.id} recipients={recipients}
                books={books.filter((b) => b.left > 0).map((b) => ({ id: b.bookId, title: b.title, language: b.language, price: b.price, left: b.left }))} />
            </Card>
          )}
          <Card title="📚 Books on the stall" actions={
            <div className="flex flex-wrap gap-3">
              {dhamFree.length > 0 && <EditPanel label="＋ Give books from the Dham store" title="Give books from the Dham store" className="" testId="give-books"><GiveBooksForm eventId={e.id} stallId={s.id} books={dhamFree} /></EditPanel>}
              {canMove && otherStalls.length > 0 && movable.length > 0 && <EditPanel label="⇄ Move books to another stall" title="Move books to another stall" className="" testId="move-books"><MoveBooksForm eventId={e.id} stallId={s.id} books={movable} stalls={otherStalls} /></EditPanel>}
              {myFree.length > 0 && <EditPanel label="＋ Bring my books" title="Bring my own books" className="" testId="bring-books"><GiveBooksForm eventId={e.id} stallId={s.id} books={myFree} mine /></EditPanel>}
            </div>
          }>
            {!running && live && !day && <p className="mb-2 text-sm text-ink-500">Books can be given only on the event's days ({fmtDate(e.startDate)} – {fmtDate(e.endDate)}).</p>}
            {books.length === 0 ? (
              <p className="text-sm text-ink-500">No books on the stall now.{manager && running && live ? " Give books from the Dham store to start." : ""}</p>
            ) : (
              <div className="overflow-x-auto">
                <table className="data-table" data-testid="stall-books">
                  <thead><tr><th>Book</th><th className="text-right">From Dham</th><th className="text-right">From devotees</th><th className="text-right">Sold</th><th className="text-right">Left</th></tr></thead>
                  <tbody>
                    {books.map((b) => (
                      <tr key={b.bookId}>
                        <td><span className="font-semibold">{b.title}</span> <span className="text-xs text-ink-500">{b.language} · {inr(b.price)}</span></td>
                        <td className="text-right tabular-nums">{num(b.fromDham)}</td>
                        <td className="text-right tabular-nums">{num(b.fromDevotees)}</td>
                        <td className="text-right tabular-nums">{num(b.sold)}</td>
                        <td className="text-right font-semibold tabular-nums">{num(b.left)}</td>
                      </tr>
                    ))}
                    <tr className="font-semibold"><td>Total</td><td className="text-right">{num(books.reduce((a, b) => a + b.fromDham, 0))}</td><td className="text-right">{num(books.reduce((a, b) => a + b.fromDevotees, 0))}</td><td className="text-right">{num(sold)}</td><td className="text-right">{num(given - sold)}</td></tr>
                  </tbody>
                </table>
              </div>
            )}
          </Card>
          {day && (
            <Card title={`Sales today (${sales.filter((x) => !x.reversal_of && !x.reversed_by).length})`}>
              {sales.length === 0 ? <p className="text-sm text-ink-500">No sales yet.</p> : (
                <Paged as="ul" className="divide-y divide-stone-100" pageSize={10} label="sales">
                  {sales.map((x) => (
                    <li key={x.id} className="flex flex-wrap items-start gap-2 py-2.5 text-sm" data-testid="sale-row">
                      <div className="min-w-0 flex-1">
                        <p className={`font-semibold ${x.reversed_by ? "text-ink-400 line-through" : ""}`}>{x.reversal_of ? "↩️ Undo · " : ""}{inr(x.total_paise)} · {MODE[x.mode]}</p>
                        <p className="text-xs text-ink-500 [overflow-wrap:anywhere]">{x.books} · sold by {x.operator}{x.recipient_id !== x.operator_id ? ` · money with ${x.recipient}` : ""} · {fmtDateTime(x.created_at)}{x.note ? ` · “${x.note}”` : ""}</p>
                      </div>
                      {canSell && !x.reversal_of && !x.reversed_by && (x.operator_id === u.id || inCharge || manager) && <UndoSaleForm eventId={e.id} stallId={s.id} saleId={x.id} />}
                    </li>
                  ))}
                </Paged>
              )}
            </Card>
          )}
          {canClose && books.length > 0 && (
            <Card title="🔒 End of day">
              <EditPanel label="Close today — count the books left" title="Close the stall for today" tone="danger" className="" testId="close-day">
                <CloseDayForm eventId={e.id} stallId={s.id} books={books.map((b) => ({ id: b.bookId, title: b.title, language: b.language, given: b.given, sold: b.sold, left: b.left }))} />
              </EditPanel>
            </Card>
          )}
        </div>
        <div className="min-w-0 space-y-4 lg:col-span-2">
          <Card title={`👥 Team (${team.length + guests.length})`}>
            {team.length + guests.length === 0 ? <p className="text-sm text-ink-500">Nobody on this stall yet.</p> : (
              <ul className="divide-y divide-stone-100">
                {team.map((t) => (
                  <li key={t.id} className="py-2 text-sm"><b>{t.id === s.inChargeId ? "👑 " : ""}{t.name}</b>{t.phone && <> · <a href={`tel:${t.phone}`} className="text-brand-700">{t.phone}</a></>}</li>
                ))}
                {guests.map((g) => (
                  <li key={`g${g.id}`} className="py-2 text-sm"><b>{g.name}</b> <Badge tone="gray">Helper · not registered</Badge>{g.phone && <> · <a href={`tel:${g.phone}`} className="text-brand-700">{g.phone}</a></>}</li>
                ))}
              </ul>
            )}
          </Card>
          <Card title="🗓️ Days">
            {days.length === 0 ? <p className="text-sm text-ink-500">No stall days yet.</p> : (
              <ul className="divide-y divide-stone-100" data-testid="stall-days">
                {days.map((d) => (
                  <li key={d.id} className="py-2 text-sm">
                    <p className="font-semibold">{fmtDate(d.day)} <Badge tone={d.status === "open" ? "green" : "gray"}>{d.status === "open" ? "Open" : "Closed"}</Badge>{" "}
                      {(() => { const ms = dayMoneyState(d); return Number(d.money) > 0 ? <Badge tone={ms.tone}>{ms.settled ? "✓ Settled" : `${ms.label}: ${inr(ms.left)}`}</Badge> : null; })()}{" "}
                      <span className="text-xs font-normal text-ink-500">{dayRef(d.id)}</span></p>
                    <p className="text-xs text-ink-500">{num(d.given)} given · {num(d.sold)} sold · {inr(Number(d.money))}{d.missing ? ` · ${num(d.missing)} missing` : ""}{d.closed_by ? ` · closed by ${d.closed_by}` : ""}{d.in_charge ? ` · in-charge ${d.in_charge}` : ""}</p>
                    {d.note && <p className="text-xs text-ink-500">“{d.note}”</p>}
                  </li>
                ))}
              </ul>
            )}
          </Card>
        </div>
      </div>
    </>
  );
}
