import { PagedTable } from "@/components/paged";
import { sql, type SQL } from "drizzle-orm";
import { db } from "@/db";
import { requireUser } from "@/lib/session";
import { activeDhams } from "@/lib/lookups";
import { SOURCE_LABEL, type Source } from "@/lib/lots";
import { num } from "@/lib/format";
import { Badge, Card, EmptyState, PageHeader, StatCard } from "@/components/ui";
import { FilterBar } from "@/components/filters";

type R = Record<string, unknown>;
const rows = async <T = R>(q: SQL) => (await db.execute(q)) as unknown as T[];
const TONE: Record<Source, "blue" | "purple" | "gray" | "amber"> = { external_central: "blue", temple_store: "purple", unknown: "gray", dham_own: "amber" };
const SRC = sql`coalesce(l.source, 'unknown')`;
/** Where a movement really started: copies arriving from "on the way" count from their sender, so a hand-over inside one Dham is not an arrival. */
const ORIGIN = sql`(case when m.from_holder ~ '^transit:[0-9]+$' then (select t.from_holder from dham_transfer t where t.id = substring(m.from_holder from 9)::int)
  when m.from_holder ~ '^transit:r[0-9]+$' then (select 'dham:' || r.dham_id from dham_return r where r.id = substring(m.from_holder from 10)::int) else m.from_holder end)`;

/**
 * Stock by source (External Central / Temple Store / Unknown legacy). Sector Sevak: own Dham and its devotees.
 * Chakra Sevak: everything, or one Dham. Never shown to devotees.
 */
export default async function SourcesPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const u = await requireUser("manager", "admin");
  const sp = await searchParams;
  const dhamId = u.role === "admin" ? (sp.dham ? Number(sp.dham) : null) : u.dhamId!;
  const source = ["external_central", "temple_store", "unknown", "dham_own"].includes(sp.source ?? "") ? (sp.source as Source) : null;
  const from = /^\d{4}-\d{2}-\d{2}$/.test(sp.from ?? "") ? sp.from : undefined;
  const to = /^\d{4}-\d{2}-\d{2}$/.test(sp.to ?? "") ? sp.to : undefined;

  // Holders in scope: all, or a Dham's store + its devotees (+ copies in transit sent from it).
  const inScope = (col: SQL) =>
    dhamId == null
      ? sql`true`
      : sql`(${col} = ${"dham:" + dhamId} or ${col} = ${"damaged:" + dhamId} or ${col} in (select 'devotee:' || id from "user" where dham_id = ${dhamId}))`;
  const srcF = source ? sql`and ${SRC} = ${source}` : sql``;
  const dateF = sql`${from ? sql`and m.movement_date >= ${from}` : sql``} ${to ? sql`and m.movement_date <= ${to}` : sql``}`;

  const isSevak = u.role !== "admin";
  const [balance, flows, leftRows, dmgRows, dhams, [anyUnknown]] = await Promise.all([
    rows<{ source: Source; place: string; qty: number }>(sql`
      select ${SRC} source,
        case when h.holder = 'central' then 'Central store' when h.holder like 'dham:%' then 'Dham store' when h.holder like 'devotee:%' then 'With devotees' else 'On the way' end
          || case when h.holder <> 'central' and l.received_into = 'central' then ' · via Central' when h.holder <> 'central' and l.id is not null then ' · direct' else '' end place,
        sum(h.qty)::int qty
      from (
        select m.to_holder holder, m.lot_id, m.qty from stock_movement m
        union all select m.from_holder, m.lot_id, -m.qty from stock_movement m
      ) h left join stock_lot l on l.id = h.lot_id
      where h.holder ~ '^(central|dham:|devotee:|transit:)' and ${inScope(sql`(case when h.holder ~ '^transit:[0-9]+$' then (select t.from_holder from dham_transfer t where t.id = substring(h.holder from 9)::int) else h.holder end)`)} ${srcF}
      group by 1, 2 having sum(h.qty) <> 0 order by 1, 2`),
    rows<{ source: Source; bookId: number; title: string; language: string | null; came: number; sold: number; damaged: number; lost: number; moved: number; returned: number }>(sql`
      select ${SRC} source, b.id "bookId", b.title, b.language,
        sum(case when ${dhamId == null ? sql`m.kind = 'received'` : sql`${inScope(sql`m.to_holder`)} and not ${inScope(ORIGIN)}`} then m.qty else 0 end)::int came,
        sum(case when m.to_holder = 'sold' and ${inScope(sql`m.from_holder`)} then m.qty else 0 end)::int sold,
        sum(case when m.to_holder like 'damaged%' and ${inScope(sql`m.from_holder`)} then m.qty else 0 end)::int damaged,
        sum(case when m.to_holder = 'lost' and ${inScope(sql`m.from_holder`)} then m.qty else 0 end)::int lost,
        sum(case when m.kind in ('transfer_out','stall_transfer') and m.from_holder <> 'central' and m.to_holder not like 'transit:r%' and ${inScope(sql`m.from_holder`)} then m.qty else 0 end)::int moved,
        ${dhamId == null
          ? sql`sum(case when m.kind = 'returned_temple' then m.qty else 0 end)::int returned`
          : sql`(sum(case when (m.to_holder like 'transit:r%' or m.to_holder = 'temple') and ${inScope(sql`m.from_holder`)} then m.qty else 0 end)
              - sum(case when m.from_holder like 'transit:r%' and ${inScope(sql`m.to_holder`)} then m.qty else 0 end))::int returned`}
      from stock_movement m join book b on b.id = m.book_id left join stock_lot l on l.id = m.lot_id
      where m.kind <> 'correction' and m.reversed_by is null ${srcF} ${dateF}
      group by 1, 2, 3, 4 having sum(m.qty) > 0 order by 3, 4, 1 limit 500`),
    // Copies left now, per book and source (same holders as "Copies in hand now").
    rows<{ source: Source; bookId: number; qty: number }>(sql`
      select ${SRC} source, h.book_id "bookId", sum(h.qty)::int qty
      from (
        select m.to_holder holder, m.lot_id, m.book_id, m.qty from stock_movement m
        union all select m.from_holder, m.lot_id, m.book_id, -m.qty from stock_movement m
      ) h left join stock_lot l on l.id = h.lot_id
      where h.holder ~ '^(central|dham:|devotee:|transit:)' and ${inScope(sql`(case when h.holder ~ '^transit:[0-9]+$' then (select t.from_holder from dham_transfer t where t.id = substring(h.holder from 9)::int) else h.holder end)`)} ${srcF}
      group by 1, 2`),
    // Damaged copies stay counted in Balance (shown as "incl. N damaged"); always today, like Balance.
    rows<{ source: Source; bookId: number; qty: number }>(sql`
      select ${SRC} source, m.book_id "bookId",
        (sum(case when m.to_holder like 'damaged%' and ${inScope(sql`m.from_holder`)} then m.qty else 0 end)
         - sum(case when m.from_holder like 'damaged:%' and ${inScope(sql`m.from_holder`)} then m.qty else 0 end))::int qty
      from stock_movement m left join stock_lot l on l.id = m.lot_id
      where m.reversed_by is null and (m.to_holder like 'damaged%' or m.from_holder like 'damaged:%') ${srcF}
      group by 1, 2 having sum(m.qty) <> 0`),
    u.role === "admin" ? activeDhams() : Promise.resolve([]),
    // Unfiltered: keeps "Unknown / legacy" in the Source dropdown after another source is chosen.
    rows<{ yes: boolean }>(sql`select exists(select 1 from stock_movement m left join stock_lot l on l.id = m.lot_id where l.source is null and m.reversed_by is null) yes`),
  ]);
  const left = new Map(leftRows.map((r) => [`${r.source}:${r.bookId}`, Number(r.qty)]));
  const dmg = new Map(dmgRows.filter((r) => Number(r.qty) > 0).map((r) => [`${r.source}:${r.bookId}`, Number(r.qty)]));
  const dmgBySource = (src: Source) => dmgRows.filter((r) => r.source === src).reduce((a, r) => a + Math.max(0, Number(r.qty)), 0);
  const bal = (k: string) => (left.get(k) ?? 0) + (dmg.get(k) ?? 0);
  const hasLost = flows.some((f) => f.lost);
  const bookRows = flows.filter((f) => f.came || f.sold || f.damaged || f.lost || f.moved || f.returned || bal(`${f.source}:${f.bookId}`));
  // "Unknown / legacy" (stock from before sources were recorded) is shown only where such copies actually exist.
  const hasUnknown = source === "unknown" || balance.some((b) => b.source === "unknown" && Number(b.qty)) || dmgBySource("unknown") > 0
    || flows.some((f) => f.source === "unknown" && (f.came || f.sold || f.damaged || f.lost || f.moved || f.returned));
  // A Dham's own books show as their own tile wherever they exist (temple books vs own books at a glance).
  const hasOwn = source === "dham_own" || balance.some((b) => b.source === "dham_own" && Number(b.qty)) || flows.some((f) => f.source === "dham_own");
  const SHOWN: Source[] = [...(["external_central", "temple_store"] as Source[]), ...(hasUnknown ? (["unknown"] as Source[]) : []), ...(hasOwn ? (["dham_own"] as Source[]) : [])];
  const totals = SHOWN.map((s) => {
    const d = dmgBySource(s);
    return { s, d, qty: balance.filter((b) => b.source === s).reduce((a, b) => a + Number(b.qty), 0) + d };
  });

  return (
    <>
      <PageHeader title="Stock Sources" crumbs={[{ label: "Home", href: "/dashboard" }, { label: "Stock", href: "/stock" }, { label: "Stock Sources" }]}
        doHere={`Where the books ${dhamId == null ? "in all Dhams" : "of this Dham"} came from: External Central, Temple Store or the Dham's own books${hasUnknown ? ", or Unknown (stock from before sources were recorded)" : ""}.`}
        next="Every movement keeps its source, oldest stock first. Devotees never see sources." />
      <div className="mb-4">
        <FilterBar action="/stock/sources" values={sp} dhams={u.role === "admin" ? dhams.map((d) => ({ value: d.id, label: d.name })) : undefined}
          extra={<label className="flex flex-col gap-1 text-xs font-semibold text-ink-500">Source
            <select name="source" defaultValue={sp.source ?? ""} className="field-input py-2.5 text-sm font-normal">
              <option value="">All sources</option>{(hasUnknown || anyUnknown?.yes ? ([...new Set([...SHOWN, "unknown"])] as Source[]) : SHOWN).concat(hasOwn ? [] : ["dham_own"]).map((k) => <option key={k} value={k}>{SOURCE_LABEL[k]}</option>)}
            </select></label>} />
      </div>
      <div className={`mb-4 grid gap-3 ${SHOWN.length === 4 ? "grid-cols-2 lg:grid-cols-4" : SHOWN.length === 3 ? "grid-cols-3" : "grid-cols-2"}`} data-testid="source-totals">
        {totals.map((t) => <StatCard key={t.s} label={`Balance · ${SOURCE_LABEL[t.s]}`} value={num(t.qty)} hint={t.d ? `incl. ${num(t.d)} damaged` : undefined} />)}
      </div>
      <div className="grid gap-4">
        <Card title="Balance now">
          {balance.length === 0 && !totals.some((t) => t.d) ? <EmptyState icon="📦" title="No stock." /> : (
            <table className="data-table" data-testid="balance-now"><thead><tr><th>Source</th><th>Where</th><th className="text-right">Copies</th></tr></thead>
              <tbody>{balance.map((b, i) => <tr key={i}><td><Badge tone={TONE[b.source]}>{SOURCE_LABEL[b.source]}</Badge></td><td>{b.place}</td><td className="text-right">{num(b.qty)}</td></tr>)}
                {totals.filter((t) => t.d).map((t) => <tr key={`d-${t.s}`} className="bg-amber-50/60"><td><Badge tone={TONE[t.s]}>{SOURCE_LABEL[t.s]}</Badge></td><td>Damaged / lost (counted in Balance)</td><td className="text-right">{num(t.d)}</td></tr>)}</tbody></table>
          )}
        </Card>
        <Card title="By book" subtitle={from || to ? "In the chosen dates" : "All time"}>
          {bookRows.length === 0 ? <EmptyState icon="📚" title="Nothing in this period." /> : (<>
            <PagedTable tableClass="data-table" testId="source-books" head={<><tr><th>Book</th><th>Source</th>
              <th className="text-right" title={dhamId == null ? "Received from outside" : "Received into this Dham: from Central, Temple Store or another Dham"}>Received</th>
              <th className="text-right">Sold</th>
              <th className="text-right" title={dhamId == null ? "Given back to the Temple Store" : "Sent back at the end of a drive: to Central or the Temple"}>Returned</th>
              {hasLost && <th className="text-right" title="Lost books the devotee paid for (not in Balance)">Lost (paid)</th>}
              {!isSevak && <th className="text-right" title="Passed from one devotee or Dham to another. Still in stock, just with someone else.">Passed on</th>}
              <th className="text-right" title="Copies right now, including damaged ones">Balance</th></tr></>} pageSize={15} label="rows">
              {bookRows.map((f, i) => <tr key={i}><td>{f.title}{f.language ? <span className="text-ink-500"> ({f.language})</span> : null}</td><td><Badge tone={TONE[f.source]}>{SOURCE_LABEL[f.source]}</Badge></td>
                <td className="text-right">{num(f.came)}</td><td className="text-right">{num(f.sold)}</td><td className="text-right">{num(f.returned)}</td>{hasLost && <td className="text-right text-red-700">{f.lost ? num(f.lost) : "—"}</td>}{!isSevak && <td className="text-right">{num(f.moved)}</td>}
                <td className="text-right" data-testid="left-now"><span className="font-bold">{num(bal(`${f.source}:${f.bookId}`))}</span>
                  {dmg.get(`${f.source}:${f.bookId}`) ? <span className="block text-[11px] font-semibold text-amber-700">incl. {num(dmg.get(`${f.source}:${f.bookId}`)!)} damaged</span> : null}</td></tr>)}
            </PagedTable>
            <p className="mt-2 text-xs text-ink-500">Received − Sold − Returned{hasLost ? " − Lost (paid)" : ""} = Balance. Balance includes damaged copies (shown under the number).{!isSevak && " Passed on = handed from one devotee or Dham to another (still in stock)."} Balance is always today; the other columns follow the chosen dates.</p>
          </>)}
        </Card>
      </div>
    </>
  );
}
