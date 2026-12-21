import { Paged } from "@/components/paged";
import Link from "next/link";
import { redirect } from "next/navigation";
import { desc, eq, inArray } from "drizzle-orm";
import { db, schema } from "@/db";
import { requireSignedIn } from "@/lib/session";
import { activeDhams } from "@/lib/lookups";
import { fmtDate, fmtDateTime, num } from "@/lib/format";
import { refRet, shelfForReturn, withDevotees } from "@/lib/returns";
import { Alert, Badge, Card, EmptyState, PageHeader, StatCard } from "@/components/ui";
import { ChipLinks } from "@/components/chips";
import { DownloadReport } from "@/components/download";
import { filterLines, inView, isView, returnLines, RETURN_VIEWS, statusText, type ReturnView } from "@/lib/returns-overview";
import { ReceiveReturnForm, ReturnForm } from "./forms";

const ST = { on_the_way: ["On the way to Central", "amber"], received: ["Received at Central", "green"], partly_received: ["Received with differences", "red"], recorded: ["Given to the Temple", "purple"] } as const;

/** End of Drive: Sector Sevak sends leftover books back (Central / Temple, by source). Central Store confirms arrivals. */
export default async function ReturnsPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const u = await requireSignedIn();
  const sevak = u.approvalStatus === "approved" && (u.role === "manager" || u.role === "admin");
  if (!sevak && !u.isCentral) redirect("/dashboard");
  const sp = await searchParams;
  // Chakra Sevak and Central Store see every Dham together; a Sector Sevak sees only their own Dham.
  const overview = u.role === "admin" || (u.isCentral && u.role !== "manager");
  const dhams = overview ? await activeDhams() : [];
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
  const view: ReturnView | null = isView(sp.view) ? sp.view : null;
  const dFilter = Number(sp.d) || null;
  const all = overview ? await returnLines() : [];
  const scoped = filterLines(all, null, dFilter);
  const shown = filterLines(all, view, dFilter);
  const tileSum = (v: ReturnView) => scoped.reduce((a, l) => a + inView(l, v), 0);
  const q = (o: Record<string, string | number | null | undefined>) => {
    const s = new URLSearchParams();
    for (const [k, v] of Object.entries({ dham: sp.dham, view: view ?? undefined, d: dFilter ?? undefined, ...o })) if (v != null && v !== "") s.set(k, String(v));
    const t = s.toString();
    return `/returns${t ? `?${t}` : ""}`;
  };
  const perDham = dhams.map((d) => {
    const ls = all.filter((l) => l.dhamId === d.id);
    const st = [...new Set(ls.filter((l) => l.target === "central").map((l) => l.status))];
    return { ...d, central: ls.reduce((a, l) => a + (l.target === "central" ? Number(l.sent) : 0), 0), temple: ls.reduce((a, l) => a + inView(l, "temple"), 0),
      status: ls.length === 0 ? "Nothing sent yet" : st.includes("on_the_way") ? "On the way" : st.includes("partly_received") ? "Received with differences" : st.length ? "Received" : "Temple done" };
  });
  const TILE: Record<ReturnView, { icon: string; hint: string; on: string }> = {
    central: { icon: "📦", hint: "External books", on: "ring-sky-400 bg-sky-50" },
    temple: { icon: "🛕", hint: "Temple Store books", on: "ring-purple-400 bg-purple-50" },
    way: { icon: "🚚", hint: "Waiting for Central to confirm", on: "ring-amber-400 bg-amber-50" },
    damaged: { icon: "⚠️", hint: "Sent back damaged or found damaged", on: "ring-red-300 bg-red-50" },
  };

  return (
    <>
      <PageHeader title="End of Drive Returns" crumbs={[{ label: "Home", href: "/dashboard" }, { label: "End of Drive Returns" }]}
        doHere="At the end of a drive, send leftover books back: copies that came from Central go to Central, Temple Store copies go to the Temple. The app splits them for you (oldest batch first)."
        next="Central confirms what arrived. Temple returns are recorded at once." />

      {overview && (
        <>
          <div className="mb-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-3" data-testid="dham-return-cards">
            {perDham.map((d) => (
              <Link key={d.id} href={q({ d: dFilter === d.id ? null : d.id })} className={`block rounded-2xl bg-white p-4 shadow-card ring-1 transition hover:ring-brand-300 ${dFilter === d.id ? "ring-2 ring-brand-500" : "ring-stone-200/80"}`}>
                <p className="font-display font-bold">🛕 {d.name}</p>
                <p className="mt-2 flex justify-between text-sm"><span>→ Central (External)</span><b className="tabular-nums">{num(d.central)}</b></p>
                <p className="flex justify-between text-sm"><span>→ Temple Store</span><b className="tabular-nums">{num(d.temple)}</b></p>
                <p className="mt-1 text-xs text-ink-500">{d.status}</p>
              </Link>
            ))}
          </div>
          <div className="mb-3 grid grid-cols-2 gap-3 lg:grid-cols-4" data-testid="return-tiles">
            {(Object.keys(RETURN_VIEWS) as ReturnView[]).map((v) => (
              <Link key={v} href={q({ view: view === v ? null : v })} aria-pressed={view === v} data-testid={`tile-${v}`}
                className={`relative block rounded-2xl bg-white p-4 shadow-card ring-1 transition hover:-translate-y-0.5 hover:shadow-lg ${view === v ? "sel-tile border" : "ring-stone-200/80"}`}>
                <span className="float-right text-xs font-bold text-brand-700">{view === v ? "Showing ✓" : "View ›"}</span>
                <p className="text-sm font-semibold text-ink-500">{TILE[v].icon} {RETURN_VIEWS[v]}</p>
                <p className="mt-1 font-display text-3xl font-extrabold tabular-nums">{num(tileSum(v))}</p>
                <p className="text-xs text-ink-500">{TILE[v].hint}</p>
              </Link>
            ))}
          </div>
          <Card title="All returns · by book" className="mb-4" actions={<DownloadReport kind="returns" params={{ view: view ?? undefined, d: dFilter ? String(dFilter) : undefined }} label="Download" />}>
            <div className="mb-3"><ChipLinks label="Dham" items={[{ href: q({ d: null }), label: "All Dhams", active: !dFilter }, ...dhams.map((d) => ({ href: q({ d: d.id }), label: d.name, active: dFilter === d.id }))]} /></div>
            {(view || dFilter) && (
              <div className="mb-3 flex flex-wrap items-center justify-between gap-2 rounded-xl bg-brand-50 px-3 py-2 text-sm ring-1 ring-brand-200" data-testid="return-filter-bar">
                <span>Showing <b>{view ? RETURN_VIEWS[view] : "all returns"}</b>{dFilter ? <> · <b>{dhams.find((d) => d.id === dFilter)?.name}</b></> : null} · {num(shown.length)} lines · {num(shown.reduce((a, l) => a + (view ? inView(l, view) : Number(l.sent)), 0))} copies</span>
                <Link href={q({ view: null, d: null })} className="tap rounded-full bg-white px-3 py-1 text-xs font-bold text-brand-700 ring-1 ring-brand-300">✕ Show all</Link>
              </div>
            )}
            {shown.length === 0 ? <EmptyState icon="🗂️" title={all.length ? "Nothing here." : "No returns yet."} /> : (
              <div className="overflow-x-auto"><table className="data-table" data-testid="return-lines"><thead><tr>
                <th>Date · Ref</th><th>Dham</th><th>Book</th><th>Source → Goes to</th><th className="text-right">Copies</th><th>Status</th><th></th></tr></thead>
                <tbody>{shown.map((l, i) => (
                  <tr key={i}>
                    <td className="whitespace-nowrap">{fmtDate(l.sentAt)} · {refRet(l.returnId)}</td><td>{l.dham}</td>
                    <td>{l.title}{l.language ? <span className="text-ink-500"> ({l.language})</span> : null}</td>
                    <td className="whitespace-nowrap">{l.target === "central" ? <Badge tone="blue">External</Badge> : <Badge tone="purple">Temple Store</Badge>} → {l.target === "central" ? "Central" : "Temple"}</td>
                    <td className="text-right font-semibold tabular-nums">{num(view ? inView(l, view) : Number(l.sent))}</td>
                    <td><Badge tone={l.target === "temple" && l.status !== "on_the_way" ? "purple" : l.status === "on_the_way" ? "amber" : l.status === "partly_received" ? "red" : "green"}>{statusText(l)}</Badge></td>
                    <td>{u.isCentral && l.status === "on_the_way" ? <a href={`#confirm-${l.returnId}`} className="btn-primary btn-sm">Confirm</a> : null}</td>
                  </tr>))}</tbody></table></div>
            )}
          </Card>
        </>
      )}

      {incoming.length > 0 && (
        <Card title={`Coming back to Central (${incoming.length})`} className="mb-4">
          <Paged as="ul" className="space-y-4" testId="incoming-returns" pageSize={5} label="returns">
            {incoming.map((x) => (
              <li key={x.r.id} id={`confirm-${x.r.id}`} className="scroll-mt-24 rounded-xl p-3 ring-1 ring-stone-200 target:ring-2 target:ring-brand-500">
                <p className="mb-2 font-semibold">{refRet(x.r.id)} · 🛕 {x.dham} <span className="text-sm font-normal text-ink-500">by {x.by} · {fmtDateTime(x.r.sentAt)}{x.r.reference ? ` · ${x.r.reference}` : ""}</span></p>
                <ReceiveReturnForm id={x.r.id} lines={linesOf(x.r.id).map((y) => ({ bookId: y.l.bookId, title: `${y.title} (${y.language})`, sent: y.l.qtySent, sentDamaged: y.l.qtySentDamaged }))} />
              </li>
            ))}
          </Paged>
        </Card>
      )}

      {u.role === "admin" && (
        <form className="mb-4 flex flex-wrap items-end gap-2 rounded-2xl bg-white p-4 shadow-card ring-1 ring-stone-200/80" action="/returns" data-testid="send-for-dham">
          <p className="w-full font-display font-bold">Send books back for a Dham <span className="block text-xs font-normal text-ink-500">Pick a Dham to send its leftover books (same as the Sector Sevak screen).</span></p>
          <label className="flex flex-col gap-1 text-xs font-semibold text-ink-500">Dham
            <select name="dham" defaultValue={dhamId ?? ""} className="field-input py-2.5 text-sm font-normal"><option value="">Choose a Dham…</option>{dhams.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}</select>
          </label>
          <button className="btn-secondary tap rounded-xl px-4 py-2.5 text-sm font-semibold ring-1 ring-stone-300">Show</button>
        </form>
      )}

      <div className="mb-4 grid grid-cols-2 gap-3 sm:grid-cols-4">
        {sevak && dhamId ? <StatCard label="On the Dham shelf" value={num(shelfTotal)} /> : null}
        {sevak && dhamId ? <StatCard label="Still with devotees" value={num(devCopies)} tone={devCopies ? "amber" : undefined} /> : null}
        {!overview && <StatCard label="Received back at Central" value={num(sum("central"))} />}
        {!overview && <StatCard label="Given back to Temple" value={num(sum("temple"))} />}
      </div>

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
      ) : null}

      {!overview && <Card title="Returns so far">
        {rets.length === 0 ? <EmptyState icon="🗂️" title="No returns yet." /> : (
          <Paged as="ul" className="space-y-3" testId="return-history" pageSize={10} label="returns">
            {rets.map((x) => (
              <li key={x.r.id} className="rounded-xl p-3 ring-1 ring-stone-200">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-semibold">{refRet(x.r.id)} · {x.r.target === "central" ? "→ Central" : "→ Temple"}</span>
                  <Badge tone={ST[x.r.status][1]}>{ST[x.r.status][0]}</Badge>
                  <span className="text-sm text-ink-500">🛕 {x.dham} · {x.by} · {fmtDateTime(x.r.sentAt)}{x.r.reference ? ` · ${x.r.reference}` : ""}</span>
                </div>
                <p className="mt-1 text-sm">{linesOf(x.r.id).map((y) => `${y.title} (${y.language}) ${y.l.qtySent}${y.l.qtySentDamaged ? ` + ${y.l.qtySentDamaged} damaged` : ""}${x.r.status === "partly_received" ? ` → got ${y.l.qtyReceived}${y.l.qtyDamaged ? `, ${y.l.qtyDamaged} damaged` : ""}${y.l.qtyShort ? `, ${y.l.qtyShort} short` : ""}` : ""}`).join(" · ")}</p>
                {x.r.receiveNote && <p className="text-xs text-ink-500">Note: {x.r.receiveNote}</p>}
              </li>
            ))}
          </Paged>
        )}
      </Card>}
    </>
  );
}
