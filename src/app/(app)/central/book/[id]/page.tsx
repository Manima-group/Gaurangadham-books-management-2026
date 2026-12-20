import { notFound } from "next/navigation";
import { and, desc, eq, inArray, or } from "drizzle-orm";
import { db, schema } from "@/db";
import { requireCentral } from "@/lib/session";
import { centralByDham, centralSummary } from "@/lib/central-summary";
import { fmtDate, fmtDateTime, inr, num } from "@/lib/format";
import { MOVEMENT_LABEL } from "@/lib/terms";
import { Badge, Card, PageHeader } from "@/components/ui";

/** One book at the Central Store: how its copies add up, each delivery, where they went, and its history. */
export default async function CentralBookPage({ params }: { params: Promise<{ id: string }> }) {
  const u = await requireCentral();
  const id = Number((await params).id);
  if (!Number.isInteger(id) || id <= 0) notFound();
  const sm = schema.stockMovement;
  const [[book], { list }, sent, returned, moves, dhams] = await Promise.all([
    db.select().from(schema.book).where(eq(schema.book.id, id)),
    centralSummary(),
    centralByDham("sent"),
    centralByDham("returned"),
    db.select().from(sm).where(and(eq(sm.bookId, id), or(eq(sm.toHolder, "central"), eq(sm.fromHolder, "central")))).orderBy(desc(sm.movementDate), desc(sm.id)).limit(80),
    db.select({ id: schema.dham.id, name: schema.dham.name }).from(schema.dham),
  ]);
  if (!book) notFound();
  const b = list.find((x) => x.id === id) ?? { received: 0, sent: 0, returned: 0, other: 0, left: 0 };
  const userIds = [...new Set(moves.map((m) => m.createdBy))];
  const people = userIds.length ? await db.select({ id: schema.user.id, name: schema.user.name }).from(schema.user).where(inArray(schema.user.id, userIds)) : [];
  const who = new Map(people.map((p) => [p.id, p.name]));
  // Central batches: show the Dham they went to, not the batch's internal holder name.
  const shipIds = [...new Set(moves.flatMap((m) => [m.fromHolder, m.toHolder]).filter((h) => h.startsWith("transit:c")).map((h) => Number(h.slice(9))))];
  const ships = shipIds.length ? await db.select({ id: schema.centralShipment.id, dhamId: schema.centralShipment.dhamId }).from(schema.centralShipment).where(inArray(schema.centralShipment.id, shipIds)) : [];
  const shipDham = new Map(ships.map((x) => [x.id, x.dhamId]));
  const dhamName = new Map(dhams.map((d) => [d.id, d.name]));
  const name = `${book.title} (${book.language})`;
  const deliveries = moves.filter((m) => m.kind === "received" && m.fromHolder === "external" && m.toHolder === "central");
  const perDham = (rows: Awaited<ReturnType<typeof centralByDham>>) => rows.map((r) => ({ dham: r.dham, n: r.books.get(id) ?? 0 })).filter((r) => r.n);
  const sentTo = perDham(sent);
  const backFrom = perDham(returned);
  const other = (h: string) =>
    h === "external" ? "Supplier" : h.startsWith("dham:") ? dhamName.get(Number(h.slice(5))) ?? "Dham" : h.startsWith("transit:c") ? `${dhamName.get(shipDham.get(Number(h.slice(9))) ?? 0) ?? "Dham"} (batch CS-${h.slice(9).padStart(5, "0")})` : h.startsWith("transit:r") ? "End of drive return" : h;
  // Plain words for each line of this book's history at Central.
  const label = (m: (typeof moves)[number]) => {
    const into = m.toHolder === "central";
    const cp = into ? m.fromHolder : m.toHolder;
    if (m.kind === "correction") return `Undo of an earlier entry (${into ? "back into" : "out of"} Central)`;
    if (cp === "external") return "Received from supplier";
    if (cp.startsWith("dham:") || cp.startsWith("transit:c")) return into ? `Came back short from ${other(cp)}` : `Sent to ${other(cp)}`;
    if (cp.startsWith("transit:r")) return "Returned to Central (end of drive)";
    return `${MOVEMENT_LABEL[m.kind]} · ${into ? "from" : "to"} ${other(cp)}`;
  };
  const box = (label: string, v: number, cls = "") => (
    <div className="rounded-xl bg-stone-50 p-3 ring-1 ring-stone-200"><p className="text-xs text-ink-500">{label}</p><p className={`font-display text-xl font-extrabold tabular-nums ${cls}`}>{num(v)}</p></div>
  );
  return (
    <>
      <PageHeader title={name} crumbs={[{ label: "Home", href: "/dashboard" }, { label: "Central Store", href: "/central" }, { label: "Left in Central", href: "/central/stock" }, { label: name }]}
        doHere={`Price ${inr(book.pricePaise)} each. How this book's copies add up at the Central Store.`} />
      <div className="grid gap-4 lg:grid-cols-2">
        <Card title="In Central now" subtitle={`${num(b.left)} copies · worth ${inr(b.left * book.pricePaise)}`}>
          <div className="grid grid-cols-2 gap-2">
            {box("📥 Received", b.received)}{box("🚚 Sent to Dhams", b.sent)}{box("↩️ Returned", b.returned)}{box("📦 Left in Central", b.left, "text-emerald-700")}
          </div>
          <p className="mt-2 text-xs text-ink-500" data-testid="book-sum">{num(b.received)} − {num(b.sent)} + {num(b.returned)}{b.other ? ` ${b.other > 0 ? "+" : "−"} ${num(Math.abs(b.other))} other` : ""} = {num(b.left)}</p>
        </Card>
        <Card title={`Sent to Dhams (${num(b.sent)})`}>
          {sentTo.length === 0 ? <p className="text-sm text-ink-500">Not sent to any Dham yet.</p> : (
            <ul className="divide-y divide-stone-100">{sentTo.map((r) => <li key={r.dham} className="flex justify-between py-2"><span>🛕 {r.dham}</span><b className="tabular-nums">{num(r.n)}</b></li>)}</ul>
          )}
          {backFrom.length > 0 && <>
            <p className="mt-3 text-sm font-semibold">Returned to Central ({num(b.returned)})</p>
            <ul className="divide-y divide-stone-100">{backFrom.map((r) => <li key={r.dham} className="flex justify-between py-2"><span>↩️ {r.dham}</span><b className="tabular-nums">{num(r.n)}</b></li>)}</ul>
          </>}
        </Card>
        <Card id="received" title={`Deliveries received (${num(b.received)})`} subtitle="Each time this book came in, with its invoice and who entered it">
          {deliveries.length === 0 ? <p className="text-sm text-ink-500">No deliveries yet.</p> : (
            <ul className="divide-y divide-stone-100">
              {deliveries.map((m) => (
                <li key={m.id} className="py-2.5">
                  <div className="flex justify-between gap-3"><span className="text-sm font-semibold">{fmtDate(m.movementDate)} {m.reversedBy && <Badge>Undone</Badge>}</span><b className={`font-display text-lg tabular-nums ${m.reversedBy ? "text-ink-400 line-through" : ""}`}>{num(m.qty)}</b></div>
                  {m.reference && <p className="text-sm text-ink-700">{m.reference}</p>}
                  <p className="text-xs text-ink-500">Entered by {who.get(m.createdBy) ?? "—"}{m.createdBy === u.id ? " (you)" : ""} · {fmtDateTime(m.createdAt)}</p>
                </li>
              ))}
            </ul>
          )}
        </Card>
        <Card title="History of this book at Central">
          <ul className="divide-y divide-stone-100">
            {moves.map((m) => {
              const into = m.toHolder === "central";
              return (
                <li key={m.id} className="flex justify-between gap-3 py-2 text-sm">
                  <div>
                    <p className="font-medium">{label(m)}</p>
                    <p className="text-xs text-ink-500">{fmtDate(m.movementDate)}{m.reference && !m.reference.startsWith("central:") ? ` · ${m.reference}` : ""} · {who.get(m.createdBy) ?? "—"}{m.reversedBy ? " · undone" : ""}</p>
                  </div>
                  <b className={`tabular-nums ${into ? "text-emerald-700" : "text-red-700"}`}>{into ? "+" : "−"}{num(m.qty)}</b>
                </li>
              );
            })}
          </ul>
        </Card>
      </div>
    </>
  );
}
