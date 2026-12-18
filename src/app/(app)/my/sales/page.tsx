import Link from "next/link";
import { redirect } from "next/navigation";
import { mayHoldBooks } from "@/lib/access";
import { and, asc, desc, eq, gte, inArray, sql } from "drizzle-orm";
import { db, schema } from "@/db";
import { requireUser } from "@/lib/session";
import { devoteeBooks } from "@/lib/devotee";
import { addDays, fmtDate, inr, num, todayIST } from "@/lib/format";
import { REPORT_STATUS } from "@/lib/terms";
import { BACKDATE_DAYS, canAuthorEdit } from "@/lib/report-edit";
import { Alert, Card, EmptyState, PageHeader, ReportStatus } from "@/components/ui";
import { DeleteButton } from "@/components/delete";
import { deleteReport } from "@/app/actions/reports";
import { SalesForm, type VenueInit } from "./form";
import { DateBar, type DayState } from "./date-bar";
import { VenueBreakdown } from "@/components/venues";
import { dhamPrices, effectivePrice } from "@/lib/dham-prices";

export default async function SalesPage({ searchParams }: { searchParams: Promise<{ date?: string; edit?: string; for?: string }> }) {
  const u = await requireUser("devotee", "manager");
  const sp = await searchParams;
  const today = todayIST();
  // A Sector Sevak can add a missed day (any past date) for one of their own Dham's devotees.
  if (sp.for === "" && u.role === "manager") redirect("/reports/add?missing=1");
  let who = { id: u.id, name: u.name };
  if (sp.for && sp.for !== u.id) {
    if (u.role !== "manager") redirect("/my/sales");
    const [d] = await db.select().from(schema.user).where(eq(schema.user.id, sp.for));
    if (!d || d.dhamId !== u.dhamId || d.role !== "devotee" || !mayHoldBooks(d))
      return (
        <>
          <PageHeader title="Add sales for a devotee" crumbs={[{ label: "Home", href: "/dashboard" }, { label: "Daily Reports", href: "/reports" }, { label: "Add sales" }]} />
          <Alert tone="amber" title="This devotee can't be chosen">Only devotees of your Dham with Book Distribution turned on can have sales added. Go back to Daily Reports and choose another devotee.</Alert>
        </>
      );
    who = { id: d.id, name: d.name };
  }
  const forOther = who.id !== u.id;
  const minDate = forOther ? "2000-01-01" : addDays(today, -BACKDATE_DAYS);
  const date = sp.date && /^\d{4}-\d{2}-\d{2}$/.test(sp.date) && sp.date <= today && sp.date >= minDate ? sp.date : today;
  const isToday = date === today;

  const [[report], books, past, own, recent] = await Promise.all([
    db.select().from(schema.dailyReport).where(and(eq(schema.dailyReport.devoteeId, who.id), eq(schema.dailyReport.reportDate, date))),
    devoteeBooks(who.id),
    // Places this person used before, most recent first — offered as suggestions
    db
      .select({ name: schema.dailyReportVenue.name, last: sql<string>`max(${schema.dailyReport.reportDate})` })
      .from(schema.dailyReportVenue)
      .innerJoin(schema.dailyReport, eq(schema.dailyReport.id, schema.dailyReportVenue.reportId))
      .where(eq(schema.dailyReport.devoteeId, who.id))
      .groupBy(schema.dailyReportVenue.name)
      .orderBy(desc(sql`max(${schema.dailyReport.reportDate})`))
      .limit(20),
    dhamPrices(u.dhamId),
    // Report state of recent days, for the dots in the date bar
    db
      .select({ d: schema.dailyReport.reportDate, status: schema.dailyReport.status })
      .from(schema.dailyReport)
      .where(and(eq(schema.dailyReport.devoteeId, who.id), gte(schema.dailyReport.reportDate, addDays(today, -62)))),
  ]);
  const [lines, venues] = report
    ? await Promise.all([
        db.select().from(schema.dailyReportLine).where(eq(schema.dailyReportLine.reportId, report.id)),
        db.select().from(schema.dailyReportVenue).where(eq(schema.dailyReportVenue.reportId, report.id)).orderBy(asc(schema.dailyReportVenue.sort)),
      ])
    : [[], []];
  const sent = report && (report.status === "submitted" || report.status === "approved");
  let editable = false;
  if (sent && !forOther) {
    const [[d0], [closed]] = await Promise.all([
      db.select({ checks: schema.dham.sevakChecksSales }).from(schema.dham).where(eq(schema.dham.id, report.dhamId)),
      db.select({ id: schema.dailyClosing.id }).from(schema.dailyClosing).where(and(eq(schema.dailyClosing.dhamId, report.dhamId), eq(schema.dailyClosing.closingDate, date))),
    ]);
    editable = canAuthorEdit({ reportDate: date, today, sevakChecks: u.role === "devotee" && !!d0?.checks, dayClosed: !!closed });
  }
  const locked = sent && !(editable && sp.edit === "1");
  const titles = lines.length
    ? new Map((await db.select().from(schema.book).where(inArray(schema.book.id, [...new Set(lines.map((l) => l.bookId))]))).map((b) => [b.id, `${b.title} (${b.language})`]))
    : new Map<number, string>();

  const header = forOther ? (
    <PageHeader
      title={`Sales of ${who.name} · ${fmtDate(date)}`}
      crumbs={[{ label: "Home", href: "/dashboard" }, { label: "Daily Reports", href: "/reports" }, { label: "Add sales" }]}
      doHere={`Add the places and books ${who.name} distributed on this day, and the money they collected.`}
      next={`It is saved as approved: ${who.name}'s books and money update at once, and ${who.name} is told.`}
    />
  ) : (
    <PageHeader
      title={isToday ? "Today's Sales" : `Sales · ${fmtDate(date)}`}
      crumbs={[{ label: "Home", href: "/dashboard" }, { label: "Sales" }]}
      doHere="Add each place you went to, and how many of each book you gave there. Add as many places as you like."
      next={u.role === "manager" ? "Your own sales are saved and your stock updates at once." : "Your Sector Sevak checks it. Money can be handed over any time."}
    />
  );
  const dayStates: Record<string, DayState> = {};
  for (const r of recent) dayStates[String(r.d)] = r.status === "approved" ? "approved" : r.status === "submitted" ? "sent" : "open";
  const otherDay = (
    <DateBar
      date={date}
      today={today}
      minDate={minDate}
      stripDays={BACKDATE_DAYS}
      states={dayStates}
      forDevotee={forOther ? who.id : undefined}
      limitNote={forOther ? "Any past day" : `You can add the last ${BACKDATE_DAYS} days`}
      olderNote={!forOther && u.role === "devotee" ? "Need an older day? Ask your Sector Sevak to add it for you." : undefined}
    />
  );

  const addedBySevak = !!report?.reviewNote?.startsWith("Added by the Sector Sevak");
  if (locked) {
    return (
      <>
        {header}
        {otherDay}
        <Alert tone={report.status === "approved" ? "green" : "blue"} title={forOther ? (addedBySevak ? `Sales of ${who.name} for ${fmtDate(date)} are saved ✅` : `${who.name} already has sales for ${fmtDate(date)}`) : report.status === "approved" ? `Sales for ${fmtDate(date)} are approved ✅` : `Sales for ${fmtDate(date)} are sent 🙏`}>
          {forOther ? (addedBySevak ? `Approved. ${who.name}'s books and money are updated, and ${who.name} has been told.` : "Open the report to review or correct it, or choose another day below.") : REPORT_STATUS[report.status].help}
        </Alert>
        <Card className="mt-4" title={`${num(report.totalSold)} books · ${inr(report.salesPaise)}`} subtitle={`${venues.length || 1} place${venues.length === 1 ? "" : "s"}`} actions={<ReportStatus status={report.status} />}>
          <VenueBreakdown venues={venues} lines={lines} titles={titles} />
          {report.collectedPaise !== report.salesPaise && <p className="mt-2 text-sm text-ink-500">Money collected: {inr(report.collectedPaise)}</p>}
          {report.remarks && <p className="mt-2 rounded-xl bg-stone-50 px-3 py-2 text-sm">“{report.remarks}”</p>}
        </Card>
        <div className="mt-4 grid grid-cols-2 gap-2 sm:flex sm:flex-wrap sm:items-center [&>*]:min-w-0 [&>a]:px-2 max-sm:[&>a]:text-sm sm:[&>a]:px-5 [&>:first-child]:col-span-2 [&>div]:col-span-2 [&>div>button]:w-full sm:[&>div>button]:w-auto">
          {!forOther && <Link href="/my/books" className="btn-primary">📚 See my books</Link>}
          {!forOther && <Link href="/my/money" className="btn-secondary">💰 Hand over money</Link>}
          {forOther && <Link href="/reports/add" className="btn-primary" data-testid="add-another">➕ Add another missed day</Link>}
          {forOther && <Link href={`/reports/${report.id}`} className="btn-secondary" data-testid="open-report">📄 Open this report</Link>}
          {editable && <Link href={`/my/sales?date=${date}&edit=1`} className="btn-secondary" data-testid="edit-report">✏️ Edit this report</Link>}
          {!forOther && (report.status === "submitted" || u.role === "manager") && (
            <DeleteButton action={deleteReport} id={report.id} label="Delete this report" confirm={report.status === "approved" ? "Delete? Stock goes back to you." : "Delete this report? You can add it again."} />
          )}
        </div>
      </>
    );
  }

  const inReport = new Set(lines.map((l) => l.bookId));
  const usable = books
    .filter((b) => b.available > 0 || inReport.has(b.id))
    .map((b) => {
      // Editing an approved report: its own copies come back to you before the new numbers are applied.
      const back = report?.status === "approved" ? lines.filter((l) => l.bookId === b.id).reduce((a, l) => a + l.soldQty + l.returnedQty + l.damagedQty, 0) : 0;
      return { id: b.id, title: b.title, language: b.language, coverUrl: b.coverUrl, pricePaise: effectivePrice(b.pricePaise, own.map.get(b.id)), officialPaise: b.pricePaise, available: Math.max(b.available, 0) + back, size: b.size };
    });

  // Rebuild places for a saved draft / report sent back for changes
  const initVenues: VenueInit[] = venues.map((v) => ({
    name: v.name,
    area: v.area ?? "",
    slot: (v.timeSlot ?? "") as VenueInit["slot"],
    sold: Object.fromEntries(lines.filter((l) => l.venueId === v.id && l.soldQty).map((l) => [l.bookId, l.soldQty])),
  }));
  const oldStyle = lines.filter((l) => !l.venueId && l.soldQty);
  if (oldStyle.length) initVenues.push({ name: "", area: "", slot: "", sold: Object.fromEntries(oldStyle.map((l) => [l.bookId, l.soldQty])) });
  const initDay = Object.fromEntries(lines.filter((l) => l.returnedQty || l.damagedQty).map((l) => [l.bookId, { returned: l.returnedQty, damaged: l.damagedQty }]));

  return (
    <>
      {header}
      {otherDay}
      {report?.status === "changes_required" || report?.status === "rejected" ? (
        <div className="mb-4">
          <Alert tone="amber" title={report.status === "rejected" ? "Your Sector Sevak rejected this report" : "Your Sector Sevak asked for changes"}>
            {report.reviewNote ? <>“{report.reviewNote}”. </> : null}Please fix and send again.
          </Alert>
        </div>
      ) : sent ? (
        <div className="mb-4">
          <Alert tone="blue" title="Editing your sent report ✏️">Change the numbers and press Send. Your books update to the new numbers.</Alert>
        </div>
      ) : report?.status === "draft" ? (
        <div className="mb-4">
          <Alert tone="gray" title="Saved earlier, not sent yet.">Check and press Send.</Alert>
        </div>
      ) : null}
      {usable.length === 0 ? (
        <EmptyState title={forOther ? `${who.name} has no books right now.` : "You have no books to sell right now."}>
          {books.length === 0 ? "Once your Sector Sevak gives you books, they will appear here." : "All your books are sold or waiting for review. Ask your Sector Sevak for more books."}
        </EmptyState>
      ) : (
        <SalesForm
          key={date}
          books={usable}
          date={date}
          initVenues={initVenues}
          initDay={initDay}
          initCollected={report && report.collectedPaise !== report.salesPaise ? report.collectedPaise : undefined}
          initRemarks={report?.remarks ?? undefined}
          initPay={report?.paymentMode ? { mode: report.paymentMode, cash: report.cashPaise, upi: report.upiPaise } : undefined}
          userId={u.id}
          forDevotee={forOther ? who.id : undefined}
          pastVenues={past.map((p) => p.name)}
          dhamName={own.map.size ? own.name : null}
        />
      )}
      {!forOther && report && report.status !== "approved" && (
        <div className="mt-4 flex justify-center">
          <DeleteButton action={deleteReport} id={report.id} label="Delete this day's report" confirm="Delete this report?" />
        </div>
      )}
    </>
  );
}
