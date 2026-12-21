import { plural } from "@/lib/format";
import "server-only";
import { sql, type SQL } from "drizzle-orm";
import { lostChargedInDham, stallCollectedInDham } from "./stalls";
import { db } from "@/db";
import { movementTotals, scopeStock, total } from "./stock";
import { EVENT_LINES } from "./distribution";
import { TEMPLE_LINES } from "./temple";

type Row = Record<string, unknown>;
async function rows<T = Row>(q: SQL): Promise<T[]> {
  return (await db.execute(q)) as unknown as T[];
}

export type Filters = {
  dhamId?: number | null;
  campaignId?: number;
  devoteeId?: string;
  from?: string;
  to?: string;
};

function reportWhere(f: Filters, alias = "r") {
  const a = sql.raw(alias);
  const c: SQL[] = [sql`true`];
  if (f.dhamId != null) c.push(sql`${a}.dham_id = ${f.dhamId}`);
  if (f.campaignId) c.push(sql`${a}.campaign_id = ${f.campaignId}`);
  if (f.devoteeId) c.push(sql`${a}.devotee_id = ${f.devoteeId}`);
  if (f.from) c.push(sql`${a}.report_date >= ${f.from}`);
  if (f.to) c.push(sql`${a}.report_date <= ${f.to}`);
  return sql.join(c, sql` and `);
}

function moneyWhere(f: Filters) {
  const c: SQL[] = [sql`status <> 'disputed'`];
  if (f.dhamId != null) c.push(sql`dham_id = ${f.dhamId}`);
  if (f.devoteeId) c.push(sql`devotee_id = ${f.devoteeId}`);
  if (f.from) c.push(sql`submission_date >= ${f.from}`);
  if (f.to) c.push(sql`submission_date <= ${f.to}`);
  return sql.join(c, sql` and `);
}

/** Money and report figures for a scope. All amounts in paise. */
export async function moneySummary(f: Filters) {
  const [r] = await rows<{
    sales_approved: number;
    sales_pending: number;
    collected: number;
    sold_approved: number;
    sold_pending: number;
    awaiting: number;
    needs_changes: number;
  }>(sql`
    select
      coalesce(sum(sales_paise) filter (where status = 'approved'),0)::bigint as sales_approved,
      coalesce(sum(sales_paise) filter (where status = 'submitted'),0)::bigint as sales_pending,
      coalesce(sum(collected_paise) filter (where status in ('submitted','approved','changes_required')),0)::bigint as collected,
      coalesce(sum(total_sold) filter (where status = 'approved'),0)::int as sold_approved,
      coalesce(sum(total_sold) filter (where status = 'submitted'),0)::int as sold_pending,
      count(*) filter (where status = 'submitted')::int as awaiting,
      count(*) filter (where status = 'changes_required')::int as needs_changes
    from daily_report r where ${reportWhere(f)}`);
  const [m] = await rows<{ submitted: number; received: number; unconfirmed: number }>(sql`
    select coalesce(sum(amount_paise),0)::bigint as submitted,
           coalesce(sum(amount_paise) filter (where status = 'received'),0)::bigint as received,
           count(*) filter (where status = 'submitted')::int as unconfirmed
    from money_submission where ${moneyWhere(f)}`);
  // Money received at Shared Book Stalls and Event Stalls counts as collected by the person who received it (no Drive on stalls).
  const sc: SQL[] = [sql`true`];
  if (f.devoteeId) sc.push(sql`ss.recipient_id = ${f.devoteeId}`);
  if (f.dhamId != null) sc.push(sql`su.dham_id = ${f.dhamId}`);
  if (f.from) sc.push(sql`(ss.created_at at time zone 'Asia/Kolkata')::date >= ${f.from}`);
  if (f.to) sc.push(sql`(ss.created_at at time zone 'Asia/Kolkata')::date <= ${f.to}`);
  const [st] = f.campaignId
    ? [{ c: 0 }]
    : await rows<{ c: number }>(sql`select coalesce(sum(ss.total_paise),0)::bigint as c from (
        select recipient_id, total_paise, created_at from stall_sale
        union all select recipient_id, total_paise, created_at from event_stall_sale
      ) ss join "user" su on su.id = ss.recipient_id where ${sql.join(sc, sql` and `)}`);
  const stallCollected = Number(st.c);
  // Price of lost books the devotee must pay counts as collected money too (not as a sale).
  const lc: SQL[] = [sql`true`];
  if (f.devoteeId) lc.push(sql`lc.devotee_id = ${f.devoteeId}`);
  if (f.dhamId != null) lc.push(sql`lc.dham_id = ${f.dhamId}`);
  if (f.from) lc.push(sql`(lc.created_at at time zone 'Asia/Kolkata')::date >= ${f.from}`);
  if (f.to) lc.push(sql`(lc.created_at at time zone 'Asia/Kolkata')::date <= ${f.to}`);
  const [lo] = f.campaignId ? [{ c: 0 }] : await rows<{ c: number }>(sql`select coalesce(sum(lc.amount_paise),0)::bigint as c from lost_charge lc where ${sql.join(lc, sql` and `)}`);
  const collected = Number(r.collected) + stallCollected + Number(lo.c);
  const submitted = Number(m.submitted);
  return {
    salesApproved: Number(r.sales_approved),
    salesPending: Number(r.sales_pending),
    collected,
    stallCollected,
    submitted,
    receivedConfirmed: Number(m.received),
    unconfirmedSubmissions: Number(m.unconfirmed),
    pendingMoney: Math.max(collected - submitted, 0),
    soldApproved: Number(r.sold_approved),
    soldPending: Number(r.sold_pending),
    reportsAwaiting: Number(r.awaiting),
    reportsNeedChanges: Number(r.needs_changes),
  };
}

/** Everything a dashboard needs for a scope. */
export async function overview(f: Filters) {
  const [stock, moves, money] = await Promise.all([
    scopeStock(f.dhamId ?? null),
    movementTotals(f),
    moneySummary(f),
  ]);
  return {
    available: total(stock),
    distributed: moves.assign_devotee - moves.returned,
    ...money,
  };
}

/** Sales value per day for the last `days` days (approved + waiting reports). */
export async function salesByDay(f: Filters, days = 14, endDate: string) {
  const r = await rows<{ d: string; amount: number; qty: number }>(sql`
    select to_char(x.d,'YYYY-MM-DD') as d, sum(x.amount)::bigint as amount, sum(x.qty)::int as qty from (
      select r.report_date as d, r.sales_paise as amount, r.total_sold as qty
      from daily_report r
      where ${reportWhere(f)} and status in ('submitted','approved')
        and report_date > (${endDate}::date - ${days}::int) and report_date <= ${endDate}::date
      ${f.devoteeId || f.campaignId ? sql`` : sql`union all
      -- Event Stalls (team sales): only in Dham / all-Dham views.
      select e.sale_date, e.amount_paise, e.qty from ${EVENT_LINES} e
      where e.sale_date > (${endDate}::date - ${days}::int) and e.sale_date <= ${endDate}::date
        ${f.dhamId != null ? sql`and e.dham_id = ${f.dhamId}` : sql``}`}
      ${f.campaignId ? sql`` : sql`union all
      -- Temple sale ("At the temple"): for the person and their Dham.
      select t.sale_date, t.amount_paise, t.qty from ${TEMPLE_LINES} t
      where t.sale_date > (${endDate}::date - ${days}::int) and t.sale_date <= ${endDate}::date
        ${f.dhamId != null ? sql`and t.dham_id = ${f.dhamId}` : sql``} ${f.devoteeId ? sql`and t.devotee_id = ${f.devoteeId}` : sql``}`}
    ) x group by 1 order by 1`);
  const map = new Map(r.map((x) => [x.d, { amount: Number(x.amount), qty: Number(x.qty) }]));
  const out: { date: string; amount: number; qty: number }[] = [];
  const end = new Date(endDate + "T00:00:00Z");
  for (let i = days - 1; i >= 0; i--) {
    const d = new Date(end);
    d.setUTCDate(d.getUTCDate() - i);
    const key = d.toISOString().slice(0, 10);
    out.push({ date: key, ...(map.get(key) ?? { amount: 0, qty: 0 }) });
  }
  return out;
}

/** One row per Dham with health indicators — used for "Which Dhams need attention?". */
export async function dhamHealth(today: string) {
  const r = await rows<{
    id: number;
    name: string;
    is_active: boolean;
    devotees: number;
    reported_today: number;
    awaiting: number;
    collected: number;
    submitted: number;
    sales: number;
  }>(sql`
    select d.id, d.name, d.is_active,
      (select count(*) from "user" u where u.dham_id = d.id and u.role = 'devotee' and u.is_active)::int as devotees,
      (select count(*) from daily_report r where r.dham_id = d.id and r.report_date = ${today} and r.status <> 'draft')::int as reported_today,
      (select count(*) from daily_report r where r.dham_id = d.id and r.status = 'submitted')::int as awaiting,
      ((select coalesce(sum(collected_paise),0) from daily_report r where r.dham_id = d.id and r.status in ('submitted','approved','changes_required')) + ${stallCollectedInDham(sql`d.id`)} + ${lostChargedInDham(sql`d.id`)})::bigint as collected,
      (select coalesce(sum(amount_paise),0) from money_submission m where m.dham_id = d.id and m.status <> 'disputed')::bigint as submitted,
      (select coalesce(sum(sales_paise),0) from daily_report r where r.dham_id = d.id and r.status = 'approved')::bigint as sales
    from dham d order by d.name`);
  return r.map((x) => {
    const pending = Math.max(Number(x.collected) - Number(x.submitted), 0);
    const reasons: string[] = [];
    if (x.is_active && x.devotees === 0) reasons.push("No devotees added yet");
    if (x.awaiting > 0) reasons.push(`${x.awaiting} report${x.awaiting > 1 ? "s" : ""} waiting for review`);
    if (pending > 0) reasons.push("Money yet to submit");
    if (x.devotees > 0 && x.reported_today < x.devotees)
      reasons.push(`${plural(x.devotees - x.reported_today, "devotee")} ${x.devotees - x.reported_today === 1 ? "has" : "have"} not reported today`);
    return {
      id: x.id,
      name: x.name,
      isActive: x.is_active,
      devotees: x.devotees,
      reportedToday: x.reported_today,
      awaiting: x.awaiting,
      collected: Number(x.collected),
      submitted: Number(x.submitted),
      pending,
      sales: Number(x.sales),
      reasons,
    };
  });
}

/** Per-devotee money position. */
export async function devoteeMoney(devoteeId: string) {
  const m = await moneySummary({ devoteeId });
  return m;
}
