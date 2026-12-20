import { Paged } from "@/components/paged";
import { and, asc, desc, eq, isNull, type SQL } from "drizzle-orm";
import { db, schema } from "@/db";
import { requireUser } from "@/lib/session";
import { allDhams } from "@/lib/lookups";
import { fmtDateTime } from "@/lib/format";
import { Card, EmptyState, PageHeader } from "@/components/ui";

export default async function ActivityPage({ searchParams }: { searchParams: Promise<{ dham?: string; by?: string; page?: string }> }) {
  const u = await requireUser("admin", "manager");
  const sp = await searchParams;
  const page = Math.max(1, Number(sp.page) || 1);
  const c: SQL[] = [];
  if (u.role === "manager") c.push(eq(schema.activityLog.dhamId, u.dhamId!));
  // "central": organisation-level actions with no Dham (Central Store receipts, imports, ...).
  else if (sp.dham === "central") c.push(isNull(schema.activityLog.dhamId));
  else if (sp.dham) c.push(eq(schema.activityLog.dhamId, Number(sp.dham)));
  if (sp.by) c.push(eq(schema.activityLog.userId, sp.by));
  const al = schema.activityLog;
  const [rows, dhams, people] = await Promise.all([
    db.select().from(schema.activityLog).where(c.length ? and(...c) : undefined).orderBy(desc(schema.activityLog.createdAt)).limit(61).offset((page - 1) * 60),
    u.role === "admin" ? allDhams() : Promise.resolve([]),
    // Everyone who has done something here, to see one person's actions (e.g. a Central Store Sevak).
    db.selectDistinct({ id: schema.user.id, name: schema.user.name }).from(schema.user).innerJoin(al, eq(al.userId, schema.user.id))
      .where(u.role === "manager" ? eq(al.dhamId, u.dhamId!) : undefined).orderBy(asc(schema.user.name)),
  ]);
  const q = (p: number) => "?" + new URLSearchParams({ ...(sp.dham ? { dham: sp.dham } : {}), ...(sp.by ? { by: sp.by } : {}), page: String(p) }).toString();
  return (
    <>
      <PageHeader
        title="Activity History"
        crumbs={[{ label: "Home", href: "/dashboard" }, { label: "Activity History" }]}
        doHere="See who did what and when. Every important action is recorded here and cannot be changed."
      />
      <form className="mb-4 flex flex-wrap gap-2" action="/activity">
        {u.role === "admin" && (
          <select name="dham" defaultValue={sp.dham ?? ""} className="field-input max-w-xs py-2 text-sm" aria-label="Dham">
            <option value="">All Dhams and organisation-level</option>
            <option value="central">Central Store and organisation-level only</option>
            {dhams.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
          </select>
        )}
        <select name="by" defaultValue={sp.by ?? ""} className="field-input max-w-xs py-2 text-sm" aria-label="Person">
          <option value="">Everyone</option>
          {people.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
        </select>
        <button className="btn-secondary btn-sm">Filter</button>
      </form>
      <Card>
        {rows.length === 0 ? (
          <EmptyState icon="🕘" title="No activity yet.">Actions such as receiving books or approving reports will appear here.</EmptyState>
        ) : (
          <Paged as="ol" className="space-y-3" pageSize={60} label="actions" height="md">
            {rows.slice(0, 60).map((a) => (
              <li key={a.id} className="flex gap-3 text-sm">
                <span className="mt-1.5 h-2 w-2 shrink-0 rounded-full bg-brand-500" aria-hidden />
                <div><p>{a.action}</p><p className="text-xs text-ink-500">{fmtDateTime(a.createdAt)}</p></div>
              </li>
            ))}
          </Paged>
        )}
        <div className="mt-4 flex justify-between">
          {page > 1 ? <a className="btn-secondary btn-sm" href={q(page - 1)}>← Newer</a> : <span />}
          {rows.length > 60 && <a className="btn-secondary btn-sm" href={q(page + 1)}>Older →</a>}
        </div>
      </Card>
    </>
  );
}
