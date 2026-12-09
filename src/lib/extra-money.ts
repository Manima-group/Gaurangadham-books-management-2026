import "server-only";
import { sql } from "drizzle-orm";
import { db } from "@/db";

/** Reports that count as money with the devotee (same rule as balances.ts). */
const COUNTED = sql`r.status in ('submitted','approved','changes_required')`;

export type ExtraRow = { id: string; name: string; dhamId: number; dham: string; extra: number; short: number; days: number };

/**
 * Extra money = money collected above the book value of that day's report (donations, tips, etc.).
 * Short = collected below the book value. Worked out per report, so one day's extra never hides another day's short.
 * Scope: one devotee, one Dham, or all Dhams.
 */
export async function extraMoney(scope: { dhamId?: number | null; devoteeId?: string }) {
  const where = [COUNTED];
  if (scope.dhamId != null) where.push(sql`r.dham_id = ${scope.dhamId}`);
  if (scope.devoteeId) where.push(sql`r.devotee_id = ${scope.devoteeId}`);
  const rows = (await db.execute(sql`
    select u.id, u.name, r.dham_id as "dhamId", d.name as dham,
      coalesce(sum(greatest(r.collected_paise - r.sales_paise, 0)),0)::bigint as extra,
      coalesce(sum(greatest(r.sales_paise - r.collected_paise, 0)),0)::bigint as short,
      count(*) filter (where r.collected_paise > r.sales_paise)::int as days
    from daily_report r
    join "user" u on u.id = r.devotee_id
    left join dham d on d.id = r.dham_id
    where ${sql.join(where, sql` and `)}
    group by u.id, u.name, r.dham_id, d.name
    having sum(greatest(r.collected_paise - r.sales_paise, 0)) > 0 or sum(greatest(r.sales_paise - r.collected_paise, 0)) > 0
    order by extra desc, u.name`)) as unknown as ExtraRow[];
  const list = rows.map((r) => ({ ...r, extra: Number(r.extra), short: Number(r.short), days: Number(r.days) }));
  const byDham = new Map<number, { dhamId: number; dham: string; extra: number; short: number; people: number }>();
  for (const r of list) {
    const g = byDham.get(r.dhamId) ?? { dhamId: r.dhamId, dham: r.dham ?? "—", extra: 0, short: 0, people: 0 };
    g.extra += r.extra; g.short += r.short; if (r.extra > 0) g.people += 1;
    byDham.set(r.dhamId, g);
  }
  const total = list.reduce((a, r) => ({ extra: a.extra + r.extra, short: a.short + r.short, days: a.days + r.days, people: a.people + (r.extra > 0 ? 1 : 0) }), { extra: 0, short: 0, days: 0, people: 0 });
  return { rows: list, byDham: [...byDham.values()].sort((a, b) => b.extra - a.extra), total };
}
