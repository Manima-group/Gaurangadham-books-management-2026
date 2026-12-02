import "server-only";
import { sql } from "drizzle-orm";
import { db } from "@/db";
import type { AppUser } from "@/lib/session";
import type { ReportSpec } from "@/lib/export/render";
import { todayIST } from "@/lib/format";

const ROLE: Record<string, string> = { admin: "Chakra Sevak", manager: "Sector Sevak", devotee: "Devotee", contact: "Contact Sevak" };
export const roleName = (r: string) => ROLE[r] ?? r;

export type FeedbackRow = { id: number; date: string; rating: number; tags: string; comment: string | null; anonymous: boolean; role: string; name: string | null; dham: string | null };

/** All feedback, newest first. Anonymous rows never carry a name or Dham. */
export async function feedbackRows(stars?: number) {
  return (await db.execute(sql`
    select f.id, to_char(f.created_at at time zone 'Asia/Kolkata','YYYY-MM-DD') as date, f.rating, f.tags, f.comment, f.anonymous, f.role,
      case when f.anonymous then null else u.name end as name, case when f.anonymous then null else d.name end as dham
    from app_feedback f left join "user" u on u.id = f.user_id left join dham d on d.id = f.dham_id
    ${stars ? sql`where f.rating = ${stars}` : sql``}
    order by f.created_at desc limit 2000`)) as unknown as FeedbackRow[];
}

export async function feedbackSummary() {
  const [t] = (await db.execute(sql`
    select count(*)::int as n, coalesce(round(avg(rating)::numeric, 1), 0)::float as avg, count(*) filter (where anonymous)::int as anon,
      (select count(*)::int from "user" where is_active and approval_status = 'approved') as users
    from app_feedback`)) as unknown as { n: number; avg: number; anon: number; users: number }[];
  const stars = (await db.execute(sql`select rating, count(*)::int as n from app_feedback group by 1`)) as unknown as { rating: number; n: number }[];
  const byRole = (await db.execute(sql`select role, round(avg(rating)::numeric,1)::float as avg, count(*)::int as n from app_feedback group by 1 order by 3 desc`)) as unknown as { role: string; avg: number; n: number }[];
  const byDham = (await db.execute(sql`
    select coalesce(d.name, 'Anonymous / no Dham') as dham, round(avg(f.rating)::numeric,1)::float as avg, count(*)::int as n
    from app_feedback f left join dham d on d.id = f.dham_id group by 1 order by 3 desc`)) as unknown as { dham: string; avg: number; n: number }[];
  const tags = (await db.execute(sql`
    select trim(t) as tag, count(*)::int as n from app_feedback, unnest(string_to_array(tags, ',')) t
    where trim(t) <> '' group by 1 order by 2 desc limit 8`)) as unknown as { tag: string; n: number }[];
  const dist = [5, 4, 3, 2, 1].map((r) => ({ rating: r, n: Number(stars.find((s) => Number(s.rating) === r)?.n ?? 0) }));
  return { total: Number(t?.n ?? 0), avg: Number(t?.avg ?? 0), anon: Number(t?.anon ?? 0), users: Number(t?.users ?? 0), dist, byRole, byDham, tags };
}

export async function feedbackExport(u: AppUser): Promise<ReportSpec> {
  if (u.role !== "admin") throw new Error("not allowed");
  const s = await feedbackSummary();
  const rows = (await feedbackRows()).map((r) => ({ ...r, role: roleName(r.role), name: r.name ?? "Anonymous", dham: r.dham ?? "—", comment: r.comment ?? "" }));
  return {
    title: "App Feedback",
    filename: `app-feedback-${todayIST()}`,
    meta: [["Average rating", `${s.avg} / 5`], ["Responses", `${s.total} of ${s.users} users (${s.anon} anonymous)`], ["For", "Manima AI-Tech Solutions development team"]],
    sections: [
      {
        name: "Feedback",
        columns: [
          { header: "Date", key: "date", kind: "date" }, { header: "Stars", key: "rating", kind: "int" }, { header: "Role", key: "role" },
          { header: "Name", key: "name", width: 20 }, { header: "Dham", key: "dham", width: 18 }, { header: "Tags", key: "tags", width: 30 },
          { header: "Experience", key: "comment", width: 60 },
        ],
        rows,
      },
      { name: "By role", columns: [{ header: "Role", key: "role" }, { header: "Average", key: "avg" }, { header: "Responses", key: "n", kind: "int" }], rows: s.byRole.map((r) => ({ ...r, role: roleName(r.role) })) },
    ],
  };
}
