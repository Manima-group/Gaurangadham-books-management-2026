import Link from "next/link";
import { redirect } from "next/navigation";
import { asc, eq } from "drizzle-orm";
import { db, schema } from "@/db";
import { requireApproved } from "@/lib/session";
import { activeDhams } from "@/lib/lookups";
import { fmtDate, inr, num, todayIST } from "@/lib/format";
import { refTsd, SEND_STATUS, sendTotals, templeSends } from "@/lib/temple-send";
import { Badge, Card, EmptyState, PageHeader, StatCard } from "@/components/ui";
import { Paged } from "@/components/paged";
import { withQuery } from "@/components/tabs";
import { CancelSend, ReturnConfirmForm, SendToDhamForm } from "../send-forms";
import { and as dand, eq as deq, inArray } from "drizzle-orm";
import { refRet } from "@/lib/returns";

/** Temple Store → Dhams: the Temple Store Sevak (or Chakra Sevak) sends books to a Dham; its Sector Sevak accepts. */
export default async function TempleDhamsPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const u = await requireApproved("admin", "manager", "devotee", "temple_store");
  if (!u.isTempleStore) redirect("/dashboard?denied=1");
  const sp = await searchParams;
  const status = ["on_the_way", "done", "partly_received", "cancelled"].includes(sp.status ?? "") ? sp.status : undefined;
  const valueTile = sp.show === "value" && status === "done";
  const dhamId = sp.dham ? Number(sp.dham) : null;
  // Temple Store → Dhams never depends on the Temple sale switch (that switch is only for selling at the temple).
  const canSend = !u.readOnly;
  const [all, dhams, books] = await Promise.all([
    templeSends({ dhamId }),
    activeDhams(),
    canSend ? db.select({ id: schema.book.id, title: schema.book.title, language: schema.book.language, price: schema.book.pricePaise }).from(schema.book).where(eq(schema.book.isActive, true)).orderBy(asc(schema.book.title), asc(schema.book.language)) : Promise.resolve([]),
  ]);
  const t = sendTotals(all);
  const rets = await db.select({ r: schema.dhamReturn, dham: schema.dham.name }).from(schema.dhamReturn).innerJoin(schema.dham, deq(schema.dham.id, schema.dhamReturn.dhamId))
    .where(dand(deq(schema.dhamReturn.target, "temple"), deq(schema.dhamReturn.status, "on_the_way")));
  const retLines = rets.length ? await db.select({ l: schema.dhamReturnLine, title: schema.book.title, language: schema.book.language }).from(schema.dhamReturnLine)
    .innerJoin(schema.book, deq(schema.book.id, schema.dhamReturnLine.bookId)).where(inArray(schema.dhamReturnLine.returnId, rets.map((x) => x.r.id))) : [];
  const list = status === "done" ? all.filter((x) => x.status === "received" || x.status === "partly_received") : status ? all.filter((x) => x.status === status) : all.filter((x) => x.status !== "cancelled");
  const q = (extra: Record<string, string | undefined>) => withQuery("/temple/dhams", { dham: sp.dham, ...extra });
  // A tile opens the details behind its number: the same sends, book by book, adding up to the tile.
  const arrived = status === "done" || status === "partly_received";
  const byBook = new Map<string, { title: string; language: string; sent: number; got: number; value: number }>();
  for (const x of list) for (const l of x.lines) {
    const k = String(l.bookId);
    const b = byBook.get(k) ?? { title: l.title, language: l.language, sent: 0, got: 0, value: 0 };
    b.sent += l.qtySent; b.got += l.qtyReceived; b.value += (arrived ? l.qtyReceived : l.qtySent) * l.pricePaise;
    byBook.set(k, b);
  }
  const bookRows = [...byBook.values()].sort((a, b) => (arrived ? b.got - a.got : b.sent - a.sent));
  const sum = (f: (b: (typeof bookRows)[number]) => number) => bookRows.reduce((a, b) => a + f(b), 0);
  const listTitle = status === "on_the_way" ? "Waiting for the Dham" : status === "done" ? (valueTile ? "Value accepted" : "Accepted by Dhams") : status === "partly_received" ? "With differences" : status === "cancelled" ? "Cancelled" : "All sends";
  return (
    <>
      <PageHeader title="Send to Dhams" crumbs={[{ label: "Home", href: "/dashboard" }, { label: "Temple Store", href: "/temple" }, { label: "Send to Dhams" }]}
        doHere="Record books the Temple Store gives to a Dham, with the date. The Dham's Sector Sevak counts and accepts them; only then are they added to the Dham."
        next="Accepted books show in the Dham as “Temple Store” books, dated on your date." />
      {canSend && (
        <Card title="Send books to a Dham" className="mb-4" id="send">
          <SendToDhamForm dhams={dhams} books={books} today={todayIST()} />
          <p className="mt-3 text-xs text-ink-500">Past sends: pick the old date here, or <Link href="/temple/import" className="font-semibold text-brand-700 underline">import many from Excel</Link>. Then see <Link href="/temple/tally" className="font-semibold text-brand-700 underline">Tally with Dhams</Link>.</p>
        </Card>
      )}
      {rets.length > 0 && (
        <Card title={`Books given back by Dhams · ${rets.length} to confirm`} className="mb-4" id="returns">
          <ul className="divide-y divide-stone-100">
            {rets.map(({ r, dham }) => (
              <li key={r.id} className="py-3" data-testid={`ret-${r.id}`}>
                <p className="mb-2 font-semibold">{dham} <span className="text-sm font-normal text-ink-500">· {refRet(r.id)} · {fmtDate(new Date(r.sentAt.getTime() + 19800000).toISOString().slice(0, 10))}{r.note ? ` · ${r.note}` : ""}</span></p>
                {!u.readOnly && <ReturnConfirmForm id={r.id} lines={retLines.filter((x) => x.l.returnId === r.id).map((x) => ({ bookId: x.l.bookId, title: x.title, language: x.language, sent: x.l.qtySent, damaged: x.l.qtySentDamaged }))} />}
              </li>
            ))}
          </ul>
        </Card>
      )}
      <div className="mb-4 grid grid-cols-2 gap-3 lg:grid-cols-4" data-testid="send-tiles">
        <StatCard label="Waiting for the Dham" value={num(t.way)} tone={t.wayCount ? "amber" : "gray"} href={q({ status: "on_the_way" })} active={status === "on_the_way"} hint={`${t.wayCount} ${t.wayCount === 1 ? "send" : "sends"}`} />
        <StatCard label="Accepted by Dhams" value={num(t.accepted)} tone="green" href={q({ status: "done" })} active={status === "done" && !valueTile} hint="Books now in the Dhams" />
        <StatCard label="Value accepted" value={inr(t.value)} tone="purple" href={q({ status: "done", show: "value" })} active={valueTile} hint="Marathon prices" />
        <StatCard label="With differences" value={num(t.diffs)} tone={t.diffs ? "red" : "gray"} href={q({ status: "partly_received" })} active={status === "partly_received"} hint="Dham counted fewer" />
      </div>
      <form action="/temple/dhams" className="mb-4 flex flex-wrap items-end gap-2">
        <label className="flex flex-col gap-1 text-xs font-semibold text-ink-500">Dham
          <select name="dham" defaultValue={sp.dham ?? ""} className="field-input py-2 text-sm font-normal">
            <option value="">All Dhams</option>{dhams.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
          </select></label>
        {status && <input type="hidden" name="status" value={status} />}
        {valueTile && <input type="hidden" name="show" value="value" />}
        <button className="btn-secondary btn-sm">Show</button>
      </form>
      {status && bookRows.length > 0 && (
        <Card title={`${listTitle} · by book`} subtitle="Adds up to the tile above." className="mb-4" id="send-by-book">
          <div className="overflow-x-auto">
            <table className="data-table min-w-[480px] text-sm" data-testid="send-by-book">
              <thead><tr><th>Book</th>{status === "partly_received" ? <><th className="text-right">Sent</th><th className="text-right">Arrived</th><th className="text-right">Short</th></> : <th className="text-right">Copies</th>}<th className="text-right">Value</th></tr></thead>
              <tbody>{bookRows.map((b) => (
                <tr key={`${b.title}|${b.language}`}><td>{b.title} <span className="text-ink-500">({b.language})</span></td>
                  {status === "partly_received" ? <><td className="text-right tabular-nums">{num(b.sent)}</td><td className="text-right tabular-nums">{num(b.got)}</td><td className="text-right tabular-nums font-semibold text-red-700">{b.sent - b.got ? num(b.sent - b.got) : "—"}</td></>
                    : <td className="text-right tabular-nums font-semibold">{num(arrived ? b.got : b.sent)}</td>}
                  <td className="text-right tabular-nums">{inr(b.value)}</td></tr>
              ))}</tbody>
              <tfoot><tr className="font-semibold"><td>Total · {list.length} {list.length === 1 ? "send" : "sends"}</td>
                {status === "partly_received" ? <><td className="text-right tabular-nums">{num(sum((b) => b.sent))}</td><td className="text-right tabular-nums">{num(sum((b) => b.got))}</td><td className="text-right tabular-nums text-red-700">{num(sum((b) => b.sent - b.got))}</td></>
                  : <td className="text-right tabular-nums" data-testid="send-by-book-total">{num(sum((b) => (arrived ? b.got : b.sent)))}</td>}
                <td className="text-right tabular-nums" data-testid="send-by-book-value">{inr(sum((b) => b.value))}</td></tr></tfoot>
            </table>
          </div>
        </Card>
      )}
      <Card title={`${listTitle} · send by send (${list.length})`}>
        {list.length === 0 ? <EmptyState icon="🛕" title="No sends here yet.">Send books to a Dham above.</EmptyState> : (
          <Paged as="ul" className="divide-y divide-stone-100" pageSize={10} label="sends" testId="sends">
            {list.map((x) => (
              <li key={x.id} className="py-3" data-testid={`send-${x.id}`}>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="font-semibold">{x.dham} <span className="text-sm font-normal text-ink-500">· {fmtDate(x.sendDate)} · {refTsd(x.id)}{x.place ? ` · ${x.place}` : ""}</span></p>
                  <Badge tone={SEND_STATUS[x.status].tone}>{SEND_STATUS[x.status].label}</Badge>
                </div>
                <p className="text-sm text-ink-700">Sent {num(x.sent)} ({inr(x.value)}){x.status === "received" || x.status === "partly_received" ? <> · Accepted <b>{num(x.received)}</b></> : null}</p>
                <p className="text-xs text-ink-500">{x.lines.map((l) => `${l.qtySent} × ${l.title} (${l.language})${x.status === "partly_received" && l.qtyReceived !== l.qtySent ? ` → ${l.qtyReceived} arrived` : ""}`).join(" · ")}</p>
                {x.receiveNote && <p className="text-xs text-red-800">Dham note: “{x.receiveNote}”</p>}
                {x.status === "on_the_way" && !u.readOnly && <div className="mt-1"><CancelSend id={x.id} /></div>}
              </li>
            ))}
          </Paged>
        )}
      </Card>
    </>
  );
}
