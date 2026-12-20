import Link from "next/link";
import { and, asc, eq } from "drizzle-orm";
import { db, schema } from "@/db";
import { Paged } from "@/components/paged";
import { requireCentral } from "@/lib/session";
import { activeDhams } from "@/lib/lookups";
import { centralBooks, refC, refR, requests, shipments } from "@/lib/central";
import { fmtDateTime, num } from "@/lib/format";
import { Badge, Card, EmptyState, PageHeader, StatCard } from "@/components/ui";
import { DeclineForm, SendForm } from "./forms";

const SHIP = { on_the_way: ["On the way", "amber"], received: ["Received", "green"], partly_received: ["Received with differences", "red"] } as const;

export default async function CentralPage() {
  const u = await requireCentral();
  const [books, dhams, reqs, ships, sevaks] = await Promise.all([
    centralBooks(), activeDhams(), requests(), shipments(),
    // Chakra Sevak: who works the Central Store, to open each one's entry history.
    u.role === "admin"
      ? db.select({ id: schema.user.id, name: schema.user.name }).from(schema.user)
          .where(and(eq(schema.user.isCentralStoreSevak, true), eq(schema.user.isActive, true))).orderBy(asc(schema.user.name))
      : Promise.resolve([]),
  ]);
  const open = reqs.filter((x) => x.r.status === "requested" || x.r.status === "partly_sent");
  const total = books.reduce((a, b) => a + b.inCentral, 0);
  const dl = dhams.map((d) => ({ id: d.id, name: d.name }));
  return (
    <>
      <PageHeader title="Central Store" crumbs={[{ label: "Home", href: "/dashboard" }, { label: "Central Store" }]}
        doHere="Books for all Dhams. Send what Dhams ask for, or send on your own." next="Books are “on the way” until the Dham's Sector Sevak confirms. No approval needed." />
      <div className="mb-4 grid grid-cols-2 gap-3 sm:grid-cols-3">
        <StatCard label="Copies in Central" value={num(total)} href={u.role === "admin" ? "/stock#central" : undefined} hint={u.role === "admin" ? "Tap: book by book" : undefined} />
        <StatCard label="Requests waiting" value={num(open.length)} tone={open.length ? "amber" : undefined} href="#requests" hint="Tap: send or decline" />
        <StatCard label="Batches on the way" value={num(ships.filter((x) => x.s.status === "on_the_way").length)} tone="amber" href="/availability/on-the-way" hint="Tap: books, Dham, date, who confirms" />
      </div>
      <div className="grid gap-4 lg:grid-cols-2">
        <Card id="requests" title={`Requests from Dhams (${open.length})`} className="lg:col-span-2">
          {open.length === 0 ? <p className="text-sm text-ink-500">No open requests.</p> : (
            <Paged as="ul" className="space-y-4" testId="central-requests" pageSize={5} label="requests">
              {open.map((x) => (
                <li key={x.r.id} className="rounded-xl p-3 ring-1 ring-stone-200">
                  <p className="mb-2 font-semibold">{refR(x.r.id)} · 🛕 {x.dham} <span className="text-sm font-normal text-ink-500">by {x.by}{x.r.note ? ` · “${x.r.note}”` : ""}</span></p>
                  <SendForm dhams={dl} dhamId={x.r.dhamId} requestId={x.r.id}
                    books={x.lines.map((l) => ({ id: Number(l.book_id), title: `${l.title} (asked ${l.qty_requested}, sent ${l.sent})`, inCentral: books.find((b) => b.id === Number(l.book_id))?.inCentral ?? 0, qty: Math.max(l.qty_requested - l.sent, 0) }))} />
                  <div className="mt-2"><DeclineForm id={x.r.id} /></div>
                </li>
              ))}
            </Paged>
          )}
        </Card>
        <Card title="Send without a request">
          {books.length === 0 ? <EmptyState icon="📦" title="Central has no books." /> : <SendForm dhams={dl} books={books} />}
        </Card>
        <Card title="Central activity" subtitle="Everything sent and received">
          {ships.length === 0 ? <p className="text-sm text-ink-500">Nothing sent yet.</p> : (
            <Paged as="ul" className="space-y-2 text-sm" testId="central-activity" pageSize={10} label="entries">
              {ships.map((x) => (
                <li key={x.s.id} className="rounded-lg bg-stone-50 px-3 py-2">
                  <p><b>{refC(x.s.id)}</b> → {x.dham} <Badge tone={SHIP[x.s.status][1]}>{SHIP[x.s.status][0]}</Badge></p>
                  <p className="text-xs text-ink-500">{x.lines.map((l) => `${l.l.qtySent} × ${l.title}`).join(", ")} · by {x.by} · {fmtDateTime(x.s.sentAt)}</p>
                </li>
              ))}
            </Paged>
          )}
        </Card>
      </div>
      <Card title="Entry history" subtitle="Every book entry made at the Central Store: who entered it, what and when" className="mt-4" id="entry-history">
        <div className="flex flex-wrap gap-2">
          {u.role === "admin" ? (
            <>
              <Link className="btn-secondary btn-sm" href="/stock/history?dham=central">📒 All Central Store entries</Link>
              {sevaks.map((s) => (
                <Link key={s.id} className="btn-secondary btn-sm" href={`/stock/history?by=${encodeURIComponent(s.id)}`}>👤 {s.name}&apos;s entries</Link>
              ))}
              <Link className="btn-secondary btn-sm" href="/activity?dham=central">🕘 Central activity (sent, declined, returns)</Link>
            </>
          ) : (
            <>
              <Link className="btn-secondary btn-sm" href={`/stock/history?by=${encodeURIComponent(u.id)}`}>📒 My entries</Link>
              <Link className="btn-secondary btn-sm" href="/stock/history">All Central Store entries</Link>
            </>
          )}
        </div>
        {u.role === "admin" && sevaks.length === 0 && <p className="mt-2 text-xs text-ink-500">No one has the Central Store Sevak permission yet.</p>}
      </Card>
      <p className="mt-4 text-xs text-ink-500">Receive new books into Central with Receive Books.</p>
    </>
  );
}
