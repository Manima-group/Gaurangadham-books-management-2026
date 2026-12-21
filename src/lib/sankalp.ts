import "server-only";
import { and, desc, eq, sql } from "drizzle-orm";
import { db, schema } from "@/db";
import { todayIST } from "./format";
import { rankSankalp } from "./sankalp-math";
import { EVENT_LINES } from "./distribution";
import { TEMPLE_LINES } from "./temple";

/** Drives that are running or upcoming (newest first). */
export async function openDrives() {
  const today = todayIST();
  return db.select().from(schema.campaign)
    .where(and(eq(schema.campaign.isActive, true), sql`(${schema.campaign.endDate} is null or ${schema.campaign.endDate} >= ${today})`))
    .orderBy(desc(schema.campaign.startDate));
}

export const isLocked = (c: { startDate: string }) => todayIST() >= c.startDate;

/** Leaderboard for one Drive: approved books (and event stall sales) in its dates, per Dham, against each Dham's sankalp. */
export async function leaderboard(c: typeof schema.campaign.$inferSelect) {
  const to = c.endDate && c.endDate < todayIST() ? c.endDate : todayIST();
  const r = (await db.execute(sql`
    select d.id, d.name, s.big_target, s.small_target,
      (coalesce(sum(l.sold_qty) filter (where b.size = 'big'), 0)
        + coalesce((select sum(e.qty) from ${EVENT_LINES} e where e.dham_id = d.id and e.size = 'big' and e.sale_date between ${c.startDate} and ${to}), 0)
        + coalesce((select sum(t.qty) from ${TEMPLE_LINES} t where t.dham_id = d.id and t.size = 'big' and t.sale_date between ${c.startDate} and ${to}), 0))::int as big,
      (coalesce(sum(l.sold_qty) filter (where b.size = 'small'), 0)
        + coalesce((select sum(e.qty) from ${EVENT_LINES} e where e.dham_id = d.id and e.size = 'small' and e.sale_date between ${c.startDate} and ${to}), 0)
        + coalesce((select sum(t.qty) from ${TEMPLE_LINES} t where t.dham_id = d.id and t.size = 'small' and t.sale_date between ${c.startDate} and ${to}), 0))::int as small
    from dham d
    left join dham_sankalp s on s.dham_id = d.id and s.campaign_id = ${c.id}
    left join daily_report r on r.dham_id = d.id and r.status = 'approved' and r.report_date between ${c.startDate} and ${to}
    left join daily_report_line l on l.report_id = r.id
    left join book b on b.id = l.book_id
    where d.is_active ${c.dhamId ? sql`and d.id = ${c.dhamId}` : sql``}
    group by d.id, d.name, s.big_target, s.small_target`)) as unknown as { id: number; name: string; big_target: number | null; small_target: number | null; big: number; small: number }[];
  return rankSankalp(r.map((x) => ({ dhamId: Number(x.id), name: x.name, bigTarget: x.big_target, smallTarget: x.small_target, big: Number(x.big), small: Number(x.small) })));
}

/** Devotee Home line: their Dham in the newest running Drive. */
export async function myDhamSankalp(dhamId: number) {
  const today = todayIST();
  const [c] = (await openDrives()).filter((d) => d.startDate <= today && (!d.dhamId || d.dhamId === dhamId));
  if (!c) return null;
  const rows = await leaderboard(c);
  const me = rows.find((r) => r.dhamId === dhamId);
  return me && me.pct != null ? { drive: c.name, pct: me.pct, rank: me.rank!, of: rows.filter((r) => r.rank).length, name: me.name } : null;
}
