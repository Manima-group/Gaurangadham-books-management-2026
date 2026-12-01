import Link from "next/link";
import { redirect } from "next/navigation";
import { desc, eq, inArray } from "drizzle-orm";
import { db, schema } from "@/db";
import { requireSignedIn } from "@/lib/session";
import { activeDhams } from "@/lib/lookups";
import { fmtDateTime, num } from "@/lib/format";
import { refRet, shelfForReturn, withDevotees } from "@/lib/returns";
import { Alert, Badge, Card, EmptyState, PageHeader, StatCard } from "@/components/ui";
import { ReceiveReturnForm, ReturnForm } from "./forms";

const ST = { on_the_way: ["On the way to Central", "amber"], received: ["Received at Central", "green"], partly_received: ["Received with differences", "red"], recorded: ["Given to the Temple", "purple"] } as const;

/** End of Drive: Sector Sevak sends leftover books back (Central / Temple, by source). Central Store confirms arrivals. */
export default async function ReturnsPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const u = await requireSignedIn();
  const sevak = u.approvalStatus === "approved" && (u.role === "manager" || u.role === "admin");
  if (!sevak && !u.isCentral) redirect("/dashboard");
  const sp = await searchParams;
  const dhams = u.role === "admin" ? await activeDhams() : [];
  const dhamId = u.role === "manager" ? u.dhamId! : u.role === "admin" ? Number(sp.dham) || null : null;

  const [rows, devCopies] = sevak && dhamId ? await Promise.all([shelfForReturn(dhamId), withDevotees(dhamId)]) : [[], 0];
  const scope = u.role === "manager" ? [eq(schema.dhamReturn.dhamId, u.dhamId!)] : [];
  const rets = await db.select({ r: schema.dhamReturn, dham: schema.dham.name, by: schema.user.name }).from(schema.dhamReturn)
    .innerJoin(schema.dham, eq(schema.dham.id, schema.dhamReturn.dhamId)).innerJoin(schema.user, eq(schema.user.id, schema.dhamReturn.sentBy))
    .where(scope.length ? scope[0] : undefined).orderBy(desc(schema.dhamReturn.id)).limit(60);
  const ids = rets.map((x) => x.r.id);
  const lines = ids.length ? await db.select({ l: schema.dhamReturnLine, title: schema.book.title, language: schema.book.language }).from(schema.dhamReturnLine)
    .innerJoin(schema.book, eq(schema.book.id, schema.dhamReturnLine.bookId)).where(inArray(schema.dhamReturnLine.returnId, ids)) : [];
  const linesOf = (id: number) => lines.filter((x) => x.l.returnId === id);
  const incoming = u.isCentral ? rets.filter((x) => x.r.status === "on_the_way") : [];
  const sum = (t: "central" | "temple") => rets.filter((x) => x.r.target === t).reduce((a, x) => a + linesOf(x.r.id).reduce((b, y) => b + (t === "central" ? y.l.qtyReceived : y.l.qtySent), 0), 0);
  const shelfTotal = rows.reduce((a, r) => a + r.free, 0);

  return (
    <>
      <PageHeader title="End of Drive Returns" crumbs={[{ label: "Home", href: "/dashboard" }, { label: "End of Drive Returns" }]}
        doHere="At the end of a drive, send leftover books back: copies that came from Central go to Central, Temple Store copies go to the Temple. The app splits them for you (oldest batch first)."
        next="Central confirms what arrived. Temple returns are recorded at once." />

      {u.role === "admin" && (
        <form className="mb-4 flex flex-wrap items-end gap-2" action="/returns">
          <label className="flex flex-col gap-1 text-xs font-semibold text-ink-500">Dham
            <select name="dham" defaultValue={dhamId ?? ""} className="field-input py-2.5 text-sm font-normal"><option value="">Choose a Dham…</option>{dhams.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}</select>
          </label>
          <button className="btn-secondary tap rounded-xl px-4 py-2.5 text-sm font-semibold ring-1 ring-stone-300">Show</button>
        </form>
      )}

      <div className="mb-4 grid grid-cols-2 gap-3 sm:grid-cols-4">
        {sevak && dhamId ? <StatCard label="On the Dham shelf" value={num(shelfTotal)} /> : null}
        {sevak && dhamId ? <StatCard label="Still with devotees" value={num(devCopies)} tone={devCopies ? "amber" : undefined} /> : null}
        <StatCard label="Received back at Central" value={num(sum("central"))} />
        <StatCard label="Given back to Temple" value={num(sum("temple"))} />
      </div>

      {incoming.length > 0 && (
        <Card title={`Coming back to Central (${incoming.length})`} className="mb-4">
          <ul className="space-y-4" data-testid="incoming-returns">
            {incoming.map((x) => (
              <li key={x.r.id} className="rounded-xl p-3 ring-1 ring-stone-200">
                <p className="mb-2 font-semibold">{refRet(x.r.id)} · 🛕 {x.dham} <span className="text-sm font-normal text-ink-500">by {x.by} · {fmtDateTime(x.r.sentAt)}{x.r.reference ? ` · ${x.r.reference}` : ""}</span></p>
                <ReceiveReturnForm id={x.r.id} lines={linesOf(x.r.id).map((y) => ({ bookId: y.l.bookId, title: `${y.title} (${y.language})`, sent: y.l.qtySent }))} />
              </li>
            ))}
          </ul>
        </Card>
      )}

      {sevak && dhamId ? (
        <Card title="Send leftover books back" className="mb-4">
          {devCopies > 0 && (
            <Alert tone="amber" title={`${num(devCopies)} copies are still with devotees.`}>
              First take them back: <Link className="tap underline" href="/stock">Book Stock</Link> → <b>Take Back</b> next to each devotee. Then they show on the shelf here.
            </Alert>
          )}
          {rows.length === 0 ? <EmptyState icon="📦" title="The Dham shelf is empty." /> : (
            <div className="mt-3"><ReturnForm rows={rows} dhamId={dhamId} /></div>
          )}
        </Card>
      ) : u.role === "admin" ? <p className="mb-4 text-sm text-ink-500">Choose a Dham to send its leftover books back.</p> : null}

      <Card title="Returns so far">
        {rets.length === 0 ? <EmptyState icon="🗂️" title="No returns yet." /> : (
          <ul className="space-y-3" data-testid="return-history">
            {rets.map((x) => (
              <li key={x.r.id} className="rounded-xl p-3 ring-1 ring-stone-200">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-semibold">{refRet(x.r.id)} · {x.r.target === "central" ? "→ Central" : "→ Temple"}</span>
                  <Badge tone={ST[x.r.status][1]}>{ST[x.r.status][0]}</Badge>
                  <span className="text-sm text-ink-500">🛕 {x.dham} · {x.by} · {fmtDateTime(x.r.sentAt)}{x.r.reference ? ` · ${x.r.reference}` : ""}</span>
                </div>
                <p className="mt-1 text-sm">{linesOf(x.r.id).map((y) => `${y.title} (${y.language}) ${y.l.qtySent}${x.r.status === "partly_received" ? ` → got ${y.l.qtyReceived}${y.l.qtyDamaged ? `, ${y.l.qtyDamaged} damaged` : ""}${y.l.qtyShort ? `, ${y.l.qtyShort} short` : ""}` : ""}`).join(" · ")}</p>
                {x.r.receiveNote && <p className="text-xs text-ink-500">Note: {x.r.receiveNote}</p>}
              </li>
            ))}
          </ul>
        )}
      </Card>
    </>
  );
}
