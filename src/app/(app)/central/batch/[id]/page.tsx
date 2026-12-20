import Link from "next/link";
import { notFound } from "next/navigation";
import { eq, inArray } from "drizzle-orm";
import { db, schema } from "@/db";
import { requireApproved } from "@/lib/session";
import { refC } from "@/lib/central";
import { fmtDateTime, inr, num } from "@/lib/format";
import { Badge, Card, PageHeader } from "@/components/ui";

const STATUS = { on_the_way: ["On the way", "amber"], received: ["Received", "green"], partly_received: ["Received with differences", "red"] } as const;

/** One Central Store batch (CS-xxxxx): which Dham, which books, who sent it, and whether the Dham confirmed it. */
export default async function CentralBatchPage({ params }: { params: Promise<{ id: string }> }) {
  const u = await requireApproved("admin", "manager", "devotee");
  const id = Number((await params).id);
  if (!Number.isInteger(id) || id <= 0) notFound();
  const [s] = await db.select().from(schema.centralShipment).where(eq(schema.centralShipment.id, id));
  // Central Store people see every batch; a Dham's Sector Sevak sees the batches sent to their Dham.
  if (!s || !(u.isCentral || (u.role === "manager" && u.dhamId === s.dhamId))) notFound();
  const [lines, [dham]] = await Promise.all([
    db.select({ l: schema.centralShipmentLine, title: schema.book.title, language: schema.book.language, price: schema.book.pricePaise })
      .from(schema.centralShipmentLine).innerJoin(schema.book, eq(schema.book.id, schema.centralShipmentLine.bookId))
      .where(eq(schema.centralShipmentLine.shipmentId, id)),
    db.select({ name: schema.dham.name }).from(schema.dham).where(eq(schema.dham.id, s.dhamId)),
  ]);
  const ids = [s.sentBy, s.receivedBy].filter((x): x is string => !!x);
  const people = await db.select({ id: schema.user.id, name: schema.user.name }).from(schema.user).where(inArray(schema.user.id, ids));
  const who = (x: string | null) => people.find((p) => p.id === x)?.name ?? "—";
  const st = STATUS[s.status];
  const sent = lines.reduce((a, x) => a + x.l.qtySent, 0);
  const got = lines.reduce((a, x) => a + x.l.qtyReceived, 0);
  const value = lines.reduce((a, x) => a + x.l.qtySent * x.price, 0);
  const onWay = s.status === "on_the_way";
  return (
    <>
      <PageHeader title={`Batch ${refC(id)} → ${dham?.name ?? "Dham"}`}
        crumbs={[{ label: "Home", href: "/dashboard" }, u.isCentral ? { label: "Central Store", href: "/central" } : { label: "Books from Central", href: "/central/request" }, { label: refC(id) }]}
        doHere={onWay
          ? "“On the way” means the Central Store has sent these books, but the Dham's Sector Sevak has not yet confirmed they arrived. Until then they are counted in neither store."
          : "These books were sent from the Central Store and the Dham confirmed them."} />
      <div className="grid gap-4 lg:grid-cols-2">
        <Card title={<span className="flex flex-wrap items-center gap-2">{refC(id)} <Badge tone={st[1]}>{st[0]}</Badge></span>} subtitle={`${num(sent)} copies · worth ${inr(value)}`}>
          <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1.5 text-sm">
            <dt className="text-ink-500">To</dt><dd className="font-semibold">🛕 {dham?.name}</dd>
            <dt className="text-ink-500">Sent by</dt><dd>{who(s.sentBy)} · {fmtDateTime(s.sentAt)}</dd>
            <dt className="text-ink-500">Received</dt><dd>{s.receivedAt ? `${who(s.receivedBy)} · ${fmtDateTime(s.receivedAt)}` : "Not yet — waiting for the Dham's Sector Sevak to confirm"}</dd>
            {s.note && <><dt className="text-ink-500">Note</dt><dd>{s.note}</dd></>}
            {s.receiveNote && <><dt className="text-ink-500">Dham&apos;s note</dt><dd>{s.receiveNote}</dd></>}
          </dl>
          {onWay && u.role === "manager" && u.dhamId === s.dhamId && (
            <Link href="/central/request" className="btn-primary btn-sm mt-3 inline-flex">Confirm these books arrived →</Link>
          )}
        </Card>
        <Card title="Books in this batch" subtitle={onWay ? undefined : `${num(got)} of ${num(sent)} received`}>
          <table className="data-table w-full text-sm">
            <thead><tr><th>Book</th><th className="text-right">Sent</th>{!onWay && <><th className="text-right">Received</th><th className="text-right">Short / damaged</th></>}</tr></thead>
            <tbody>
              {lines.map((x) => (
                <tr key={x.l.id}>
                  <td>{x.title} ({x.language})</td>
                  <td className="text-right tabular-nums">{num(x.l.qtySent)}</td>
                  {!onWay && <><td className="text-right tabular-nums">{num(x.l.qtyReceived)}</td><td className="text-right tabular-nums">{x.l.qtyShort || x.l.qtyDamaged ? `${num(x.l.qtyShort)} / ${num(x.l.qtyDamaged)}` : "—"}</td></>}
                </tr>
              ))}
            </tbody>
          </table>
        </Card>
      </div>
    </>
  );
}
