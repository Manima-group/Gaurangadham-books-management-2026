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

  // Books Transfer rows (Central batches, Dham transfers, end-of-drive returns): still on the way, or already received?
  const holderIn = (q: SQL) => sql`(${sm.fromHolder} in (${q}) or ${sm.toHolder} in (${q}))`;
  const onWay = sql`(${holderIn(sql`select 'transit:c' || id from central_shipment where status = 'on_the_way'`)}
    or ${holderIn(sql`select 'transit:r' || id from dham_return where status = 'on_the_way'`)}
    or ${holderIn(sql`select 'transit:' || id from dham_transfer where status not in ('received','completed','partially_received','disputed')`)})`;
  const isTransit = sql`(${sm.fromHolder} like 'transit:%' or ${sm.toHolder} like 'transit:%')`;
  const arrived = sql`(${isTransit} and not ${onWay})`;
  const baseWhere = conds.length ? and(...conds) : undefined;
  if (sp.move === "way") conds.push(onWay);
  else if (sp.move === "done") conds.push(arrived);

  const where = conds.length ? and(...conds) : undefined;
  // People who have entered movements here (same scope as the list, without the other filters).
  const scope = centralOnly || managerCentral ? isNull(sm.dhamId) : u.role === "manager" ? eq(sm.dhamId, u.dhamId!) : undefined;
  const [rows, [agg], books, dhams, enterers, [moveCount]] = await Promise.all([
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
    // How many transfer entries are still on the way / already received (for the tabs).
    db.select({
      way: sql<number>`count(*) filter (where ${onWay})::int`,
      done: sql<number>`count(*) filter (where ${arrived})::int`,
    }).from(sm).where(baseWhere ? and(baseWhere, isTransit) : isTransit),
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
    csIds.length ? db.select({ id: schema.centralShipment.id, dhamId: schema.centralShipment.dhamId, status: schema.centralShipment.status, receivedAt: schema.centralShipment.receivedAt }).from(schema.centralShipment).where(inArray(schema.centralShipment.id, csIds)) : [],
    rtIds.length ? db.select({ id: schema.dhamReturn.id, status: schema.dhamReturn.status, receivedAt: schema.dhamReturn.receivedAt }).from(schema.dhamReturn).where(inArray(schema.dhamReturn.id, rtIds)) : [],
    dtIds.length ? db.select({ id: schema.dhamTransfer.id, status: schema.dhamTransfer.status, receivedAt: schema.dhamTransfer.receivedAt }).from(schema.dhamTransfer).where(inArray(schema.dhamTransfer.id, dtIds)) : [],
  ]);
  const csMap = new Map(cs.map((x) => [x.id, x]));
  const rtMap = new Map(rt.map((x) => [x.id, x]));
  const dtMap = new Map(dt.map((x) => [x.id, x]));
  const pad = (n: string) => n.padStart(5, "0");
  type State = { state: "way" | "ok" | "diff"; at: Date | null };
  /** Where a transit holder points, and what is true about it NOW (the pill shows the status). */
  const transit = (h: string): { label: string; href: string } & State | null => {
    if (h.startsWith("transit:c")) {
      const b = csMap.get(Number(h.slice(9)));
      const state = b?.status === "received" ? "ok" : b?.status === "partly_received" ? "diff" : "way";
      return { label: `${dhamName.get(b?.dhamId ?? 0) ?? "Dham"} · batch CS-${pad(h.slice(9))}`, href: `/central/batch/${h.slice(9)}`, state, at: b?.receivedAt ?? null };
    }
    if (h.startsWith("transit:r")) {
      const b = rtMap.get(Number(h.slice(9)));
      const state = b?.status === "on_the_way" || !b ? "way" : b.status === "partly_received" ? "diff" : "ok";
      return { label: `End-of-drive return RT-${pad(h.slice(9))}`, href: "/returns", state, at: b?.receivedAt ?? null };
    }
    if (h.startsWith("transit:")) {
      const b = dtMap.get(Number(h.slice(8)));
      const st = b?.status;
      const state = st === "received" || st === "completed" ? "ok" : st === "partially_received" || st === "disputed" ? "diff" : "way";
      return { label: `Books Transfer #${h.slice(8)}`, href: `/transfers/${h.slice(8)}`, state, at: b?.receivedAt ?? null };
    }
    return null;
  };
  const place = (h: string) => {
    const t = transit(h);
    return t ? <Link href={t.href} className="font-medium text-brand-700 underline decoration-brand-300 underline-offset-2 hover:decoration-brand-600">{t.label} ›</Link> : holder(h);
  };
  const stateOf = (r: (typeof rows)[number]): State | null => transit(r.toHolder) ?? transit(r.fromHolder);
  const today = new Date();
  const daysSince = (d: string) => Math.max(0, Math.floor((today.getTime() - new Date(d + "T00:00:00").getTime()) / 86_400_000));
  const pill = (r: (typeof rows)[number]) => {
    const t = stateOf(r);
    if (!t) return null;
    if (t.state === "way") {
      const d = daysSince(r.movementDate);
      return <span data-testid="move-way" className="mt-1.5 inline-flex items-center gap-1 whitespace-nowrap rounded-full border border-amber-300 bg-amber-100 px-2.5 py-0.5 text-xs font-bold text-amber-800">🚚 On the way{d > 0 ? ` · ${d} ${d === 1 ? "day" : "days"}` : " · today"}</span>;
    }
    if (t.state === "diff") return <span data-testid="move-diff" className="mt-1.5 inline-flex items-center gap-1 whitespace-nowrap rounded-full border border-red-200 bg-red-50 px-2.5 py-0.5 text-xs font-bold text-red-700">⚠ Received with differences{t.at ? ` ${fmtDate(t.at)}` : ""}</span>;
    return <span data-testid="move-ok" className="mt-1.5 inline-flex items-center gap-1 whitespace-nowrap rounded-full border border-green-300 bg-green-50 px-2.5 py-0.5 text-xs font-bold text-green-800">✓ Received{t.at ? ` ${fmtDate(t.at)}` : ""}</span>;
  };
  // Coloured left edge: amber while waiting (row lightly tinted), green once received, red with differences.
  const edge = (r: (typeof rows)[number], el: "row" | "li") => {
    const t = stateOf(r)?.state;
    if (!t) return "";
    if (el === "li") return t === "way" ? "rounded-r-lg bg-amber-50/70 pl-3.5 pr-2 shadow-[inset_4px_0_0_var(--color-amber-400)]"
      : t === "ok" ? "pl-3.5 pr-2 shadow-[inset_4px_0_0_var(--color-green-500)]" : "pl-3.5 pr-2 shadow-[inset_4px_0_0_var(--color-red-400)]";
    return t === "way" ? "bg-amber-50/70 [&>td:first-child]:shadow-[inset_4px_0_0_var(--color-amber-400)]"
      : t === "ok" ? "[&>td:first-child]:shadow-[inset_4px_0_0_var(--color-green-500)]" : "[&>td:first-child]:shadow-[inset_4px_0_0_var(--color-red-400)]";
  };
  const moveHref = (m: string) => "?" + new URLSearchParams({ ...Object.fromEntries(Object.entries(sp).filter(([k, v]) => v && k !== "page" && k !== "move")) as Record<string, string>, ...(m ? { move: m } : {}) }).toString();
  const wayN = Number(moveCount?.way ?? 0), doneN = Number(moveCount?.done ?? 0);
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
        {(wayN > 0 || doneN > 0 || sp.move) && (
          <nav className="mb-3 flex flex-wrap gap-2" aria-label="Books Transfer status" data-testid="move-tabs">
            {([["", "All"], ["way", `🚚 On the way (${num(wayN)})`], ["done", `✓ Received (${num(doneN)})`]] as const).map(([m, label]) => (
              <Link key={m} href={moveHref(m)} aria-current={(sp.move ?? "") === m ? "page" : undefined}
                className={`inline-flex min-h-10 items-center rounded-full px-4 text-sm font-semibold ${(sp.move ?? "") === m ? "sel-chip" : "border border-stone-300 bg-white text-ink-700 hover:bg-stone-50"}`}>
                {label}
              </Link>
            ))}
          </nav>
        )}
        {rows.length > 0 && (
          <p className="mb-3 text-sm text-ink-500" data-testid="history-total">
            <span className="font-semibold text-ink-800">{num(Number(agg?.qty ?? 0))} copies</span> in {num(Number(agg?.n ?? 0))} {Number(agg?.n) === 1 ? "entry" : "entries"}
            {byName ? ` · entered by ${byName}` : ""}
            {(sp.dham === "central" && u.role !== "manager") || centralOnly || managerCentral ? " · Central Store" : ""}
            {sp.kind ? ` · ${sp.kind === "arrivals" ? "Arrived at a Dham" : MOVEMENT_LABEL[sp.kind as keyof typeof MOVEMENT_LABEL] ?? sp.kind}` : ""}
            {sp.move === "way" ? " · still on the way" : sp.move === "done" ? " · transfers received" : ""}
            {Number(agg?.n) > PAGE ? ` · page ${page}` : ""}
          </p>
        )}
        {rows.length === 0 ? (
          <EmptyState icon="🕘" title="No book movements found.">Try removing some filters. Movements appear when books are received, assigned, sold or returned.</EmptyState>
        ) : (
          <>
          <Paged as="ul" className="divide-y divide-stone-100 md:hidden" pageSize={PAGE} label="movements" height="md">
            {rows.slice(0, PAGE).map((r) => (
              <li key={r.id} className={`py-3 ${edge(r, "li")}`}>
                <div className="flex items-center justify-between gap-2">
                  <Badge tone={TONE[r.kind]}>{MOVEMENT_LABEL[r.kind]}</Badge>
                  <span className="text-xs text-ink-500">{fmtDate(r.movementDate)}</span>
                </div>
                <div className="mt-1.5 flex items-start justify-between gap-3">
                  <p className="font-medium leading-snug">{bookName.get(r.bookId)}</p>
                  <p className="font-display text-lg font-extrabold tabular-nums">{num(r.qty)}</p>
                </div>
                <p className="text-sm text-ink-700">{place(r.fromHolder)} → {place(r.toHolder)}</p>
                {pill(r)}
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
                    <tr key={r.id} className={edge(r, "row")}>
                      <td className="whitespace-nowrap">{fmtDate(r.movementDate)}</td>
                      <td><Badge tone={TONE[r.kind]}>{MOVEMENT_LABEL[r.kind]}</Badge></td>
                      <td>{bookName.get(r.bookId)}</td>
                      <td className="text-right font-bold tabular-nums">{num(r.qty)}</td>
                      <td className="text-ink-700">{place(r.fromHolder)} → {place(r.toHolder)}{pill(r) && <div>{pill(r)}</div>}</td>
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
