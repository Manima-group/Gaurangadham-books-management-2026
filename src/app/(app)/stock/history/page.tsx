import Link from "next/link";
import { Paged, PagedTable } from "@/components/paged";
import { and, asc, desc, eq, gte, inArray, isNull, like, lte, sql, type SQL } from "drizzle-orm";
import { redirect } from "next/navigation";
import { db, schema } from "@/db";
import { requireApproved } from "@/lib/session";
import { allBooks, allDhams } from "@/lib/lookups";
import { fmtDate, fmtDateTime, num } from "@/lib/format";
import { MOVEMENT_LABEL } from "@/lib/terms";
import { Badge, Card, EmptyState, PageHeader } from "@/components/ui";
import { FilterBar } from "@/components/filters";
import { DeleteButton } from "@/components/delete";
import { undoMovement } from "@/app/actions/stock";

const TONE: Record<string, "blue" | "purple" | "green" | "amber" | "red" | "gray"> = {
  received: "blue", assign_dham: "purple", assign_devotee: "purple", sold: "green", returned: "amber", damaged: "red", correction: "gray",
};
const PAGE = 25;

export default async function HistoryPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const u = await requireApproved("admin", "manager", "devotee");
  // A Central Store Sevak (a devotee with that permission) sees the Central Store's own entries only.
  const centralOnly = u.role === "devotee";
  if (centralOnly && !u.isCentral) redirect("/dashboard?denied=1");
  const sp = await searchParams;
  const page = Math.max(1, Number(sp.page) || 1);
  const sm = schema.stockMovement;
  const conds: SQL[] = [];
  // Central Store entries belong to no Dham (dham_id is empty).
  // A Sector Sevak who is also a Central Store Sevak can switch to the Central Store's entries.
  const managerCentral = u.role === "manager" && u.isCentral && sp.dham === "central";
  if (centralOnly || managerCentral) conds.push(isNull(sm.dhamId));
  else if (u.role === "manager") conds.push(eq(sm.dhamId, u.dhamId!));
  else if (sp.dham === "central") conds.push(isNull(sm.dhamId));
  else if (sp.dham) conds.push(eq(sm.dhamId, Number(sp.dham)));
  // "Entered by": the person who recorded the entry (e.g. a Central Store Sevak's receipts).
  if (sp.by) conds.push(eq(sm.createdBy, sp.by));
  if (sp.book) conds.push(eq(sm.bookId, Number(sp.book)));
  // "arrivals": every copy that reached a Dham shelf (sent by Chakra Sevak, from Central, transfers, returns from devotees).
  if (sp.kind === "arrivals") conds.push(inArray(sm.kind, ["received", "assign_dham", "transfer_in", "transfer_return"]), like(sm.toHolder, "dham:%"));
  else if (sp.kind) conds.push(eq(sm.kind, sp.kind as "sold"));
  if (sp.from) conds.push(gte(sm.movementDate, sp.from));
  if (sp.to) conds.push(lte(sm.movementDate, sp.to));

  const where = conds.length ? and(...conds) : undefined;
  // People who have entered movements here (same scope as the list, without the other filters).
  const scope = centralOnly || managerCentral ? isNull(sm.dhamId) : u.role === "manager" ? eq(sm.dhamId, u.dhamId!) : undefined;
  const [rows, [agg], books, dhams, enterers] = await Promise.all([
    db.select().from(sm).where(where).orderBy(desc(sm.movementDate), desc(sm.id)).limit(PAGE + 1).offset((page - 1) * PAGE),
    // Totals for the whole filter (all pages), so a tile that opens this list can be checked against it.
    db
      .select({
        n: sql<number>`count(*)::int`,
        // Undone entries and their corrections cancel out, exactly as on the dashboards.
        qty: sql<number>`coalesce(sum(${sm.qty}) filter (where ${sm.reversedBy} is null and ${sm.kind} <> 'correction'),0)::int`,
      })
      .from(sm)
      .where(where),
    allBooks(),
    allDhams(),
    db
      .selectDistinct({ id: schema.user.id, name: schema.user.name, role: schema.user.role, central: schema.user.isCentralStoreSevak })
      .from(schema.user)
      .innerJoin(sm, eq(sm.createdBy, schema.user.id))
      .where(scope)
      .orderBy(asc(schema.user.name)),
  ]);
  // Names only for the devotees on this page, not every person in the app.
  const personIds = [...new Set(rows.flatMap((r) => [r.fromHolder, r.toHolder]).filter((h) => h.startsWith("devotee:")).map((h) => h.slice(8)))]
    .filter((id) => !enterers.some((e) => e.id === id));
  const people = personIds.length
    ? await db.select({ id: schema.user.id, name: schema.user.name }).from(schema.user).where(inArray(schema.user.id, personIds))
    : [];
  const bookName = new Map(books.map((b) => [b.id, `${b.title} (${b.language})`]));
  const name = new Map([...enterers, ...people].map((p) => [p.id, p.name]));
  const roleTag = (e: (typeof enterers)[number]) =>
    e.role === "admin" ? "Chakra Sevak" : e.central ? "Central Store Sevak" : e.role === "manager" ? "Sector Sevak" : "Devotee";
  const byWho = (id: string) => (id === u.id ? `${name.get(id) ?? "You"} (you)` : name.get(id) ?? "—");
  const byName = sp.by ? name.get(sp.by) : undefined;
  const dhamName = new Map(dhams.map((d) => [d.id, d.name]));
  // Batches and transfers on the page: name the Dham and link to the batch / transfer itself.
  const transitIds = (pre: string) => [...new Set(rows.flatMap((r) => [r.fromHolder, r.toHolder]).filter((h) => h.startsWith(pre) && /^\d+$/.test(h.slice(pre.length))).map((h) => Number(h.slice(pre.length))))];
  const [csIds, rtIds, dtIds] = [transitIds("transit:c"), transitIds("transit:r"), transitIds("transit:")];
  const [cs, rt, dt] = await Promise.all([
    csIds.length ? db.select({ id: schema.centralShipment.id, dhamId: schema.centralShipment.dhamId, status: schema.centralShipment.status }).from(schema.centralShipment).where(inArray(schema.centralShipment.id, csIds)) : [],
    rtIds.length ? db.select({ id: schema.dhamReturn.id, status: schema.dhamReturn.status }).from(schema.dhamReturn).where(inArray(schema.dhamReturn.id, rtIds)) : [],
    dtIds.length ? db.select({ id: schema.dhamTransfer.id, status: schema.dhamTransfer.status }).from(schema.dhamTransfer).where(inArray(schema.dhamTransfer.id, dtIds)) : [],
  ]);
  const csMap = new Map(cs.map((x) => [x.id, x]));
  const rtMap = new Map(rt.map((x) => [x.id, x.status]));
  const dtMap = new Map(dt.map((x) => [x.id, x.status]));
  const pad = (n: string) => n.padStart(5, "0");
  /** Name a transit holder by what is true NOW: once the batch/transfer is confirmed, it no longer says "On the way". */
  const transitLink = (h: string): { label: string; href: string } | null => {
    if (h.startsWith("transit:c")) {
      const b = csMap.get(Number(h.slice(9)));
      const to = dhamName.get(b?.dhamId ?? 0) ?? "a Dham";
      const ref = `batch CS-${pad(h.slice(9))}`;
      const label = b?.status === "received" ? `Sent to ${to} · ${ref} · received ✓`
        : b?.status === "partly_received" ? `Sent to ${to} · ${ref} · received with differences`
        : `On the way to ${to} · ${ref}`;
      return { label, href: `/central/batch/${h.slice(9)}` };
    }
    if (h.startsWith("transit:r")) {
      const st = rtMap.get(Number(h.slice(9)));
      return { label: `End-of-drive return RT-${pad(h.slice(9))}${st === "on_the_way" ? " · on the way" : st ? " · received ✓" : ""}`, href: "/returns" };
    }
    if (h.startsWith("transit:")) {
      const st = dtMap.get(Number(h.slice(8)));
      const n = h.slice(8);
      const label = st === "received" || st === "completed" ? `Books Transfer #${n} · received ✓`
        : st === "partially_received" || st === "disputed" ? `Books Transfer #${n} · received with differences`
        : `On the way · Books Transfer #${n}`;
      return { label, href: `/transfers/${n}` };
    }
    return null;
  };
  const place = (h: string) => {
    const t = transitLink(h);
    return t ? <Link href={t.href} className="font-medium text-brand-700 underline decoration-brand-300 underline-offset-2 hover:decoration-brand-600">{t.label} ›</Link> : holder(h);
  };
  const noteOf = (r: (typeof rows)[number]) => [r.reference?.startsWith("central:") ? null : r.reference, r.note].filter(Boolean).join(" · ");
  const holder = (h: string) =>
    h === "central" ? "Central Store" : h === "external" ? "Supplier" : h === "sold" ? "Sold to public" : h === "damaged" ? "Damaged / lost" :
    h.startsWith("dham:") ? `${dhamName.get(Number(h.slice(5))) ?? "Dham"} store` : h.startsWith("devotee:") ? name.get(h.slice(8)) ?? "Devotee" : h.startsWith("transit:") ? `On the way (transfer #${h.slice(8)})` : h;
  const more = rows.length > PAGE;
  // A Central Store Sevak may undo their own wrong receipt at the Central Store (if the copies are still there).
  const ownCentralReceipt = (r: (typeof rows)[number]) =>
    u.isCentral && r.kind === "received" && r.toHolder === "central" && r.dhamId == null && r.createdBy === u.id && !r.reference?.startsWith("central:");
  const canUndo = (r: (typeof rows)[number]) =>
    (!r.reversedBy && u.role !== "admin" && ownCentralReceipt(r)) ||
    !centralOnly && !r.reversedBy && r.kind !== "correction" && !r.kind.startsWith("transfer_") && !r.reportId && (u.role === "admin" || (r.dhamId === u.dhamId && r.kind !== "assign_dham"));
  const qs = (p: number) => "?" + new URLSearchParams({ ...Object.fromEntries(Object.entries(sp).filter(([, v]) => v)) as Record<string, string>, page: String(p) }).toString();

  return (
    <>
      <PageHeader
        title="Book Movement History"
        crumbs={[{ label: "Home", href: "/dashboard" }, centralOnly || managerCentral ? { label: "Central Store", href: "/central" } : { label: "Book Stock", href: "/stock" }, { label: "Book Movement History" }]}
        doHere="See every time books were received, given out, sold, returned or damaged. Made a mistake? Press Undo — a correction is added and both stay in the history."
        next="Use the filters to find a particular book, type of movement or date."
      />
      <Card className="mb-4">
        <FilterBar
          action="/stock/history"
          values={sp}
          dhams={u.role === "admin" ? [{ value: "central", label: "Central Store only" }, ...dhams.map((d) => ({ value: d.id, label: d.name }))]
            : u.role === "manager" && u.isCentral ? [{ value: "central", label: "Central Store" }] : undefined}
          extra={
            <>
              <label className="flex flex-col gap-1 text-xs font-semibold text-ink-500">
                Entered by
                <select name="by" defaultValue={sp.by ?? ""} className="field-input py-2.5 text-sm font-normal" data-testid="history-by">
                  <option value="">Everyone</option>
                  {enterers.map((e) => <option key={e.id} value={e.id} title={roleTag(e)}>{e.name}</option>)}
                </select>
              </label>
              <label className="flex flex-col gap-1 text-xs font-semibold text-ink-500">
                Book
                <select name="book" defaultValue={sp.book ?? ""} className="field-input py-2.5 text-sm font-normal">
                  <option value="">All books</option>
                  {books.map((b) => <option key={b.id} value={b.id}>{b.title} ({b.language})</option>)}
                </select>
              </label>
              <label className="flex flex-col gap-1 text-xs font-semibold text-ink-500">
                What happened
                <select name="kind" defaultValue={sp.kind ?? ""} className="field-input py-2.5 text-sm font-normal">
                  <option value="">All types</option>
                  <option value="arrivals">Arrived at a Dham (all kinds)</option>
                  {Object.entries(MOVEMENT_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
                </select>
              </label>
            </>
          }
        />
      </Card>
      <Card>
        {rows.length > 0 && (
          <p className="mb-3 text-sm text-ink-500" data-testid="history-total">
            <span className="font-semibold text-ink-800">{num(Number(agg?.qty ?? 0))} copies</span> in {num(Number(agg?.n ?? 0))} {Number(agg?.n) === 1 ? "entry" : "entries"}
            {byName ? ` · entered by ${byName}` : ""}
            {(sp.dham === "central" && u.role !== "manager") || centralOnly || managerCentral ? " · Central Store" : ""}
            {sp.kind ? ` · ${sp.kind === "arrivals" ? "Arrived at a Dham" : MOVEMENT_LABEL[sp.kind as keyof typeof MOVEMENT_LABEL] ?? sp.kind}` : ""}
            {Number(agg?.n) > PAGE ? ` · page ${page}` : ""}
          </p>
        )}
        {rows.length === 0 ? (
          <EmptyState icon="🕘" title="No book movements found.">Try removing some filters. Movements appear when books are received, assigned, sold or returned.</EmptyState>
        ) : (
          <>
          <Paged as="ul" className="divide-y divide-stone-100 md:hidden" pageSize={PAGE} label="movements" height="md">
            {rows.slice(0, PAGE).map((r) => (
              <li key={r.id} className="py-3">
                <div className="flex items-center justify-between gap-2">
                  <Badge tone={TONE[r.kind]}>{MOVEMENT_LABEL[r.kind]}</Badge>
                  <span className="text-xs text-ink-500">{fmtDate(r.movementDate)}</span>
                </div>
                <div className="mt-1.5 flex items-start justify-between gap-3">
                  <p className="font-medium leading-snug">{bookName.get(r.bookId)}</p>
                  <p className="font-display text-lg font-extrabold tabular-nums">{num(r.qty)}</p>
                </div>
                <p className="text-sm text-ink-700">{place(r.fromHolder)} → {place(r.toHolder)}</p>
                {(noteOf(r) || r.reportId) && <p className="text-xs text-ink-500">{noteOf(r) || "From daily report"}</p>}
                <p className="text-xs text-ink-500">Entered by {byWho(r.createdBy)} · {fmtDateTime(r.createdAt)}</p>
                {r.reversedBy && <Badge>Undone</Badge>}
                {canUndo(r) && <div className="mt-2"><DeleteButton action={undoMovement} id={r.id} label="Undo" confirm={`Undo ${r.qty} × ${bookName.get(r.bookId) ?? "book"}?`} /></div>}
              </li>
            ))}
          </Paged>
          <div className="hidden md:block">
            <PagedTable tableClass="data-table" head={<><tr><th>Date</th><th>What happened</th><th>Book</th><th className="text-right">Copies</th><th>From → To</th><th>Note</th><th>Entered by</th><th></th></tr></>} pageSize={PAGE} label="movements" height="md">
              {rows.slice(0, PAGE).map((r) => (
                    <tr key={r.id}>
                      <td className="whitespace-nowrap">{fmtDate(r.movementDate)}</td>
                      <td><Badge tone={TONE[r.kind]}>{MOVEMENT_LABEL[r.kind]}</Badge></td>
                      <td>{bookName.get(r.bookId)}</td>
                      <td className="text-right font-bold tabular-nums">{num(r.qty)}</td>
                      <td className="text-ink-700">{place(r.fromHolder)} → {place(r.toHolder)}</td>
                      <td className="text-ink-500">{noteOf(r) || (r.reportId ? "From daily report" : "")}</td>
                      <td className="text-ink-700">{byWho(r.createdBy)}<span className="block text-xs text-ink-500">{fmtDateTime(r.createdAt)}</span></td>
                      <td className="text-right">{r.reversedBy ? <Badge>Undone</Badge> : canUndo(r) ? <DeleteButton action={undoMovement} id={r.id} label="Undo" confirm="Undo this?" /> : null}</td>
                    </tr>
                  ))}
            </PagedTable>
          </div>
          </>
        )}
        <div className="mt-4 flex justify-between">
          {page > 1 ? <a className="btn-secondary btn-sm" href={qs(page - 1)}>← Newer</a> : <span />}
          {more && <a className="btn-secondary btn-sm" href={qs(page + 1)}>Older →</a>}
        </div>
      </Card>
    </>
  );
}
