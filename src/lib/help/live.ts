import "server-only";
import { and, desc, eq, inArray, or, sql } from "drizzle-orm";
import { db, schema } from "@/db";
import type { AppUser } from "@/lib/session";
import { devoteeBooks } from "@/lib/devotee";
import { moneySummary, overview } from "@/lib/stats";
import { dhamWise } from "@/lib/distribution";
import { centralSummary } from "@/lib/central-summary";
import { contactStats } from "@/lib/outreach";
import { REPORT_STATUS } from "@/lib/terms";
import { addDays, fmtDate, inr, num, todayIST } from "@/lib/format";
import { liveKeysFor } from "./topics";
import type { LiveAnswer } from "./types";

/**
 * Live "my numbers" for the help chat. Every answer uses only the signed-in person's own id and Dham,
 * from the session, never anything typed. Each one reuses the functions the app's own pages use,
 * so the number in the chat is the number on the page. A key the person's topics don't include is refused.
 */
type Fn = (u: AppUser) => Promise<LiveAnswer>;
const plural = (n: number, w: string) => `${num(n)} ${w}${n === 1 ? "" : "s"}`;

/** Sector Sevaks and Co-Sevaks of a Dham (the people a devotee may ask). */
export async function dhamSevaks(dhamId: number) {
  return db
    .select({ id: schema.user.id, name: schema.user.name, phone: schema.user.phone, isCoSevak: schema.user.isCoSevak })
    .from(schema.user)
    .where(and(eq(schema.user.dhamId, dhamId), eq(schema.user.role, "manager"), eq(schema.user.isActive, true), eq(schema.user.approvalStatus, "approved")))
    .orderBy(schema.user.isCoSevak, schema.user.name);
}

const LIVE: Record<string, Fn> = {
  /* devotee: own records only (devotee id = the signed-in person) */
  async books(u) {
    const b = await devoteeBooks(u.id);
    const held = b.filter((x) => x.holding > 0).sort((a, c) => c.holding - a.holding);
    const holding = held.reduce((a, x) => a + x.holding, 0);
    const onStall = b.reduce((a, x) => a + x.onStall, 0);
    const rows: [string, string][] = [["Books with you", num(holding)], ["Different books", num(held.length)]];
    for (const x of held.slice(0, 3)) rows.push([`${x.title} (${x.language})`, num(x.holding)]);
    if (onStall) rows.push(["Kept on a Shared Book Stall", num(onStall)]);
    return { title: "Your books right now", rows };
  },
  async due(u) {
    const m = await moneySummary({ devoteeId: u.id });
    const toHand = Math.max(m.collected - m.submitted, 0);
    const rows: [string, string][] = [["Still to submit", inr(toHand)], ["Collected so far", inr(m.collected)], ["Submitted so far", inr(m.submitted)]];
    if (m.unconfirmedSubmissions) rows.push(["Waiting for Sector Sevak to confirm", plural(m.unconfirmedSubmissions, "submission")]);
    return { title: "Your money", rows };
  },
  async report(u) {
    const r = await db
      .select({ date: schema.dailyReport.reportDate, status: schema.dailyReport.status, sold: schema.dailyReport.totalSold })
      .from(schema.dailyReport)
      .where(and(eq(schema.dailyReport.devoteeId, u.id), sql`${schema.dailyReport.status} <> 'draft'`))
      .orderBy(desc(schema.dailyReport.reportDate))
      .limit(4);
    if (!r.length) return { title: "Your reports", rows: [], note: "No reports sent yet." };
    return { title: "Your latest reports", rows: r.map((x) => [fmtDate(x.date), `${REPORT_STATUS[x.status]?.label ?? x.status} · ${plural(x.sold, "book")}`]) };
  },
  async week(u) {
    const today = todayIST();
    const [x] = (await db.execute(sql`
      select coalesce(sum(total_sold) filter (where report_date = ${today}),0)::int as t,
             coalesce(sum(sales_paise) filter (where report_date = ${today}),0)::bigint as ta,
             coalesce(sum(total_sold) filter (where report_date >= ${addDays(today, -6)}),0)::int as w,
             coalesce(sum(sales_paise) filter (where report_date >= ${addDays(today, -6)}),0)::bigint as wa,
             coalesce(sum(total_sold),0)::int as a
      from daily_report where devotee_id = ${u.id} and status in ('submitted','approved')`)) as unknown as { t: number; ta: number; w: number; wa: number; a: number }[];
    return { title: "Your sales", rows: [["Today", `${plural(Number(x.t), "book")} · ${inr(Number(x.ta))}`], ["Last 7 days", `${plural(Number(x.w), "book")} · ${inr(Number(x.wa))}`], ["All time", plural(Number(x.a), "book")]], note: "Counts sent and approved reports." };
  },
  async sevak(u) {
    if (!u.dhamId) return { title: "Your Sector Sevak", rows: [], note: "You are not linked to a Dham yet." };
    const s = await dhamSevaks(u.dhamId);
    const rows: [string, string][] = s.map((x) => [x.isCoSevak ? "Co-Sevak" : "Sector Sevak", x.name]);
    rows.push(["Dham", u.dhamName ?? "—"]);
    return { title: "Your Sector Sevak", rows };
  },
  async dhamSales(u) {
    if (!u.dhamId) return { title: "Your Dham", rows: [] };
    const all = await dhamWise("week");
    const me = all.find((d) => d.id === u.dhamId);
    return { title: "Your Dham, last 7 days", rows: [["Books", num(me?.period.total ?? 0)], ["Value", inr(me?.period.amount ?? 0)], ["Today", plural(me?.today.total ?? 0, "book")]] };
  },

  /* Sector Sevak / Co-Sevak: own Dham only */
  async waiting(u) {
    const dhamId = u.dhamId!;
    const t = schema.dhamTransfer;
    const [o, money, transfers, regs] = await Promise.all([
      overview({ dhamId }),
      db.$count(schema.moneySubmission, and(eq(schema.moneySubmission.dhamId, dhamId), eq(schema.moneySubmission.status, "submitted"))),
      db.$count(t, or(and(eq(t.fromDhamId, dhamId), inArray(t.status, ["requested", "approved", "accepted"])), and(eq(t.toDhamId, dhamId), inArray(t.status, ["sent", "partially_received", "disputed"])))),
      db.$count(schema.user, and(eq(schema.user.dhamId, dhamId), eq(schema.user.approvalStatus, "pending"))),
    ]);
    return { title: "Waiting for you", rows: [["Reports to review", num(o.reportsAwaiting)], ["Money to confirm as received", num(money)], ["Book transfers to act on", num(transfers)], ["Registration requests", num(regs)]] };
  },
  async notIn(u) {
    const o = await overview({ dhamId: u.dhamId! });
    return { title: "Money in your Dham", rows: [["Collected but not handed in", inr(o.pendingMoney)], ["Submitted, waiting for you to confirm", plural(o.unconfirmedSubmissions, "submission")]] };
  },
  async onway(u) {
    const [x] = (await db.execute(sql`
      select count(distinct s.id)::int as batches, coalesce(sum(l.qty_sent),0)::int as books, min(s.sent_at) as oldest
      from central_shipment s join central_shipment_line l on l.shipment_id = s.id
      where s.dham_id = ${u.dhamId!} and s.status = 'on_the_way'`)) as unknown as { batches: number; books: number; oldest: string | null }[];
    return { title: "On the way from Central to your Dham", rows: [["Batches", num(Number(x.batches))], ["Books", num(Number(x.books))], ...(x.oldest ? [["Oldest sent", fmtDate(new Date(x.oldest))] as [string, string]] : [])] };
  },
  async dham(u) {
    const all = await dhamWise("today");
    const me = all.find((d) => d.id === u.dhamId);
    return { title: `${u.dhamName ?? "Your Dham"} today`, rows: [["Books distributed", num(me?.today.total ?? 0)], ["Value", inr(me?.today.amount ?? 0)], ["Devotees who distributed", `${num(me?.today.people ?? 0)} of ${num(me?.devotees ?? 0)}`]] };
  },

  /* Central Store */
  async left() {
    const { total } = await centralSummary();
    return { title: "Central Store now", rows: [["Left in Central", plural(total.left, "book")], ["Received so far", num(total.received)], ["Sent to Dhams", num(total.sent)], ["Returned to Central", num(total.returned)]] };
  },
  async mine(u) {
    const [x] = (await db.execute(sql`
      select count(*)::int as n, coalesce(sum(qty),0)::int as q,
             count(*) filter (where reversed_by is not null)::int as undone
      from stock_movement where created_by = ${u.selfId} and kind = 'received' and to_holder = 'central' and movement_date = ${todayIST()}`)) as unknown as { n: number; q: number; undone: number }[];
    return { title: "Your Central entries today", rows: [["Entries", num(Number(x.n))], ["Books received", num(Number(x.q))], ["Undone", num(Number(x.undone))]] };
  },
  async unconf() {
    const [x] = (await db.execute(sql`
      select count(distinct s.id)::int as batches, coalesce(sum(l.qty_sent),0)::int as books, count(distinct s.dham_id)::int as dhams
      from central_shipment s join central_shipment_line l on l.shipment_id = s.id where s.status = 'on_the_way'`)) as unknown as { batches: number; books: number; dhams: number }[];
    return { title: "Sent, not yet confirmed by Dhams", rows: [["Batches", num(Number(x.batches))], ["Books", num(Number(x.books))], ["Dhams", num(Number(x.dhams))]] };
  },

  /* Chakra Sevak: all Dhams */
  async noRep() {
    const today = todayIST();
    const [all, done] = await Promise.all([
      db.select({ id: schema.dham.id, name: schema.dham.name }).from(schema.dham).where(eq(schema.dham.isActive, true)),
      db.selectDistinct({ id: schema.dailyReport.dhamId }).from(schema.dailyReport).where(and(eq(schema.dailyReport.reportDate, today), sql`${schema.dailyReport.status} <> 'draft'`)),
    ]);
    const has = new Set(done.map((d) => d.id));
    const missing = all.filter((d) => !has.has(d.id));
    return { title: "Today across Dhams", rows: [["Dhams with no report yet", `${num(missing.length)} of ${num(all.length)}`], ...missing.slice(0, 6).map((d) => ["Not yet", d.name] as [string, string])] };
  },
  async regs() {
    const n = await db.$count(schema.user, eq(schema.user.approvalStatus, "pending"));
    return { title: "Registration requests", rows: [["Waiting for approval", num(n)]] };
  },
  async top() {
    const all = (await dhamWise("week")).sort((a, b) => b.period.total - a.period.total).slice(0, 5);
    return { title: "Dhams, last 7 days", rows: all.map((d, i) => [`${i + 1}. ${d.name}`, `${plural(d.period.total, "book")} · ${inr(d.period.amount)}`]) };
  },

  async todayAll() {
    const all = (await dhamWise("today")).sort((a, b) => b.today.total - a.today.total);
    const books = all.reduce((n, d) => n + d.today.total, 0);
    const value = all.reduce((n, d) => n + d.today.amount, 0);
    return { title: "All Dhams today", rows: [["Total", `${plural(books, "book")} · ${inr(value)}`], ...all.map((d) => [d.name, `${plural(d.today.total, "book")} · ${inr(d.today.amount)}`] as [string, string])] };
  },

  /** Yesterday's sales: a devotee sees their own, a Sector Sevak their Dham, the Chakra Sevak every Dham. */
  async yesterday(u) {
    const day = addDays(todayIST(), -1);
    const label = `Yesterday, ${fmtDate(day)}`;
    if (u.role === "admin") {
      const r = (await db.execute(sql`
        select d.name, coalesce(sum(r.total_sold),0)::int as n, coalesce(sum(r.sales_paise),0)::bigint as v
        from dham d left join daily_report r on r.dham_id = d.id and r.report_date = ${day} and r.status in ('submitted','approved')
        group by d.id, d.name order by n desc, d.name`)) as unknown as { name: string; n: number; v: number }[];
      const n = r.reduce((a, x) => a + Number(x.n), 0), v = r.reduce((a, x) => a + Number(x.v), 0);
      return { title: `All Dhams, ${label}`, rows: [["Total", `${plural(n, "book")} · ${inr(v)}`], ...r.map((x) => [x.name, `${plural(Number(x.n), "book")} · ${inr(Number(x.v))}`] as [string, string])], note: "From sent and approved daily reports." };
    }
    const where = u.role === "manager" ? sql`dham_id = ${u.dhamId}` : sql`devotee_id = ${u.id}`;
    const [x] = (await db.execute(sql`
      select coalesce(sum(total_sold),0)::int as n, coalesce(sum(sales_paise),0)::bigint as v, count(distinct devotee_id)::int as p
      from daily_report where ${where} and report_date = ${day} and status in ('submitted','approved')`)) as unknown as { n: number; v: number; p: number }[];
    const rows: [string, string][] = [["Books", num(Number(x.n))], ["Value", inr(Number(x.v))]];
    if (u.role === "manager") rows.push(["Devotees who reported", num(Number(x.p))]);
    return { title: u.role === "manager" ? `${u.dhamName ?? "Your Dham"}, ${label}` : `Your sales, ${label}`, rows, note: "From sent and approved daily reports." };
  },

  /* Contact Sevak: own contacts only */
  async contacts(u) {
    const s = await contactStats(u, {}, true);
    return { title: "Your contacts", rows: [["Added today", num(s.today)], ["This month", num(s.month)], ["All time", num(s.total)], ["Marked duplicate", num(s.dups)]] };
  },
};

export const LIVE_KEYS = Object.keys(LIVE);

/** The answer, or null when this person may not ask for it. */
export async function liveAnswer(u: AppUser, key: string): Promise<LiveAnswer | null> {
  const fn = Object.hasOwn(LIVE, key) ? LIVE[key] : undefined;
  if (!fn || !liveKeysFor(u).has(key)) return null;
  if (["waiting", "notIn", "onway", "dham"].includes(key) && !u.dhamId) return { title: "Your Dham", rows: [], note: "You are not linked to a Dham yet." };
  return fn(u);
}
