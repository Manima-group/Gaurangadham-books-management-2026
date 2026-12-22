import { PagedTable } from "@/components/paged";
import { sql } from "drizzle-orm";
import { db } from "@/db";
import { requireApproved } from "@/lib/session";
import { redirect } from "next/navigation";
import { TEMPLE_LINES } from "@/lib/temple";
import { EVENT_LINES, PERIOD_LABEL, periodRange, type Period } from "@/lib/distribution";
import { fmtDate, inr, num } from "@/lib/format";
import { Card, EmptyState, PageHeader, StatCard } from "@/components/ui";
import { ChipLinks } from "@/components/chips";

type R = Record<string, unknown>;
const rows = async <T = R>(q: ReturnType<typeof sql>) => (await db.execute(q)) as unknown as T[];

/** Read-only totals of the viewer's own Dham. No devotee names, no stock sources, no money custody. */
export default async function DhamSalesPage({ searchParams }: { searchParams: Promise<{ p?: string }> }) {
  const u = await requireApproved("devotee", "manager", "admin");
  if (!u.canViewDhamSales || u.dhamId == null) redirect("/dashboard?denied=1");
  const p = (["today", "week", "month", "all"].includes((await searchParams).p ?? "") ? (await searchParams).p : "month") as Period;
  const { from, to } = periodRange(p);
  const f = sql`r.dham_id = ${u.dhamId} and r.status = 'approved' and r.report_date <= ${to} ${from ? sql`and r.report_date >= ${from}` : sql``}`;
  // Event stall sales count too (no approval step: a stall sale is final unless undone).
  const ef = sql`e.dham_id = ${u.dhamId} and e.sale_date <= ${to} ${from ? sql`and e.sale_date >= ${from}` : sql``}`;
  // Temple sale ("At the temple") counts for the Dham too.
  const tf = sql`t.dham_id = ${u.dhamId} and t.sale_date <= ${to} ${from ? sql`and t.sale_date >= ${from}` : sql``}`;
  const [byTitle, byDay] = await Promise.all([
    rows<{ title: string; qty: number; amount: number }>(sql`
      select b.title, sum(x.qty)::int qty, sum(x.amount)::bigint amount from (
        select l.book_id, l.sold_qty as qty, l.amount_paise as amount
        from daily_report r join daily_report_line l on l.report_id = r.id where ${f} and l.sold_qty > 0
        union all select e.book_id, e.qty, e.amount_paise from ${EVENT_LINES} e where ${ef}
        union all select t.book_id, t.qty, t.amount_paise from ${TEMPLE_LINES} t where ${tf}
      ) x join book b on b.id = x.book_id
      group by b.title having sum(x.qty) > 0 order by qty desc, b.title limit 200`),
    rows<{ d: string; qty: number; amount: number }>(sql`
      select x.d::text d, sum(x.qty)::int qty, sum(x.amount)::bigint amount from (
        select r.report_date as d, r.total_sold as qty, r.sales_paise as amount from daily_report r where ${f}
        union all select e.sale_date, e.qty, e.amount_paise from ${EVENT_LINES} e where ${ef}
        union all select t.sale_date, t.qty, t.amount_paise from ${TEMPLE_LINES} t where ${tf}
      ) x group by x.d order by x.d desc limit 90`),
  ]);
  const [tmp] = await rows<{ qty: number; amount: number }>(sql`select coalesce(sum(t.qty),0)::int qty, coalesce(sum(t.amount_paise),0)::bigint amount from ${TEMPLE_LINES} t where ${tf}`);
  const templeQty = Number(tmp?.qty ?? 0), templeAmt = Number(tmp?.amount ?? 0);
  const totQty = byTitle.reduce((a, r) => a + Number(r.qty), 0);
  const totAmt = byTitle.reduce((a, r) => a + Number(r.amount), 0);
  return (
    <>
      <PageHeader title="Dham Sales" crumbs={[{ label: "Home", href: "/dashboard" }, { label: "Dham Sales" }]}
        doHere={`Read-only totals of approved book distribution in ${u.dhamName}, including event stall sales.`} next="Only totals are shown — no names of devotees." />
      <div className="mb-4"><ChipLinks label="Period" items={(Object.keys(PERIOD_LABEL) as Period[]).map((k) => ({ href: `/dham-sales?p=${k}`, label: PERIOD_LABEL[k], active: k === p }))} /></div>
      <div className="mb-4 grid grid-cols-2 gap-3">
        <StatCard label="Books distributed" value={num(totQty)} hint={templeQty ? `🛕 incl. ${num(templeQty)} at the temple` : undefined} />
        <StatCard label="Book value" value={inr(totAmt)} hint={templeQty ? `🛕 incl. ${inr(templeAmt)} at the temple` : undefined} />
      </div>
      <div className="grid gap-4 lg:grid-cols-2">
        <Card title="By book">
          {byTitle.length === 0 ? <EmptyState icon="📚" title="No approved sales in this period." /> : (
            <PagedTable tableClass="data-table" testId="dhamsales-title" head={<><tr><th>Book</th><th className="text-right">Copies</th><th className="text-right">Value</th></tr></>} pageSize={10} label="books">
              {byTitle.map((r) => <tr key={r.title}><td>{r.title}</td><td className="text-right">{num(r.qty)}</td><td className="text-right">{inr(r.amount)}</td></tr>)}
            </PagedTable>
          )}
        </Card>
        <Card title="By day">
          {byDay.length === 0 ? <EmptyState icon="📅" title="No approved sales in this period." /> : (
            <PagedTable tableClass="data-table" head={<><tr><th>Day</th><th className="text-right">Copies</th><th className="text-right">Value</th></tr></>} pageSize={10} label="days">
              {byDay.map((r) => <tr key={r.d}><td>{fmtDate(r.d)}</td><td className="text-right">{num(r.qty)}</td><td className="text-right">{inr(r.amount)}</td></tr>)}
            </PagedTable>
          )}
        </Card>
      </div>
    </>
  );
}
