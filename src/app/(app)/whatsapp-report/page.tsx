import { Paged } from "@/components/paged";
import { and, asc, desc, eq, isNotNull } from "drizzle-orm";
import { db, schema } from "@/db";
import { requireUser } from "@/lib/session";
import { fmtDate, fmtDateTime, todayIST } from "@/lib/format";
import { personRoleLabel } from "@/lib/terms";
import { getSettings, messageFor, reportDateFor, reportOf, waPhone, whatsappConfigured } from "@/lib/whatsapp-report";
import { Alert, Badge, Card, PageHeader } from "@/components/ui";
import { AddPeople, AutoReplyForm, RecipientRow, RepliesList, SettingsForm, type Pickable, type Reply, type Row } from "./forms";

/** Chakra Sevak / Admin: when the daily WhatsApp report goes out, who gets it and which report, and a preview. */
export default async function WhatsappReportPage() {
  await requireUser("admin");
  const s = await getSettings();
  const day = reportDateFor(s, todayIST());
  const connected = whatsappConfigured();

  const [dhams, list, everyone] = await Promise.all([
    db.select({ id: schema.dham.id, name: schema.dham.name }).from(schema.dham).where(eq(schema.dham.isActive, true)).orderBy(asc(schema.dham.name)),
    db
      .select({
        userId: schema.user.id, name: schema.user.name, role: schema.user.role, phone: schema.user.phone, userDhamId: schema.user.dhamId,
        isCoSevak: schema.user.isCoSevak, isMainAdmin: schema.user.isMainAdmin, isCentralStoreSevak: schema.user.isCentralStoreSevak,
        personActive: schema.user.isActive, on: schema.whatsappRecipient.isActive, report: schema.whatsappRecipient.report,
        dhamId: schema.whatsappRecipient.dhamId, lastSentAt: schema.whatsappRecipient.lastSentAt, lastResult: schema.whatsappRecipient.lastResult,
        lastStatus: schema.whatsappRecipient.lastStatus, lastStatusAt: schema.whatsappRecipient.lastStatusAt,
      })
      .from(schema.whatsappRecipient)
      .innerJoin(schema.user, eq(schema.user.id, schema.whatsappRecipient.userId))
      .orderBy(asc(schema.user.name)),
    db
      .select({ id: schema.user.id, name: schema.user.name, role: schema.user.role, phone: schema.user.phone, dhamId: schema.user.dhamId, dham: schema.dham.name, isCoSevak: schema.user.isCoSevak, isMainAdmin: schema.user.isMainAdmin, isCentralStoreSevak: schema.user.isCentralStoreSevak })
      .from(schema.user)
      .leftJoin(schema.dham, eq(schema.dham.id, schema.user.dhamId))
      .where(and(eq(schema.user.isActive, true), eq(schema.user.approvalStatus, "approved"), isNotNull(schema.user.phone)))
      .orderBy(asc(schema.user.name)),
  ]);
  const dhamName = new Map(dhams.map((d) => [d.id, d.name]));
  const inList = new Set(list.map((r) => r.userId));
  const pickable: Pickable[] = everyone
    .filter((p) => !inList.has(p.id))
    .map((p) => ({ id: p.id, name: p.name, role: personRoleLabel(p), dham: p.dham, dhamId: p.dhamId, phone: `+${waPhone(p.phone!)}` }));

  const rows: Row[] = list.map((r) => {
    const c = reportOf(r);
    return {
      id: r.userId, name: r.name, role: personRoleLabel(r), phone: r.phone ? `+${waPhone(r.phone)}` : "No phone",
      dhamId: r.userDhamId, dham: r.userDhamId ? dhamName.get(r.userDhamId) ?? null : null,
      on: r.on, report: c.report, reportDhamId: c.dhamId, personActive: r.personActive,
      lastSentAt: r.lastSentAt ? fmtDateTime(r.lastSentAt) : null, lastResult: r.lastResult,
      lastStatus: r.lastStatus, lastStatusAt: r.lastStatusAt ? fmtDateTime(r.lastStatusAt) : null,
    };
  });

  // Replies people sent to the number (newest 100).
  const inbox = await db
    .select({
      id: schema.whatsappInbox.id, phone: schema.whatsappInbox.fromPhone, profileName: schema.whatsappInbox.profileName,
      kind: schema.whatsappInbox.kind, body: schema.whatsappInbox.body, at: schema.whatsappInbox.receivedAt, seenAt: schema.whatsappInbox.seenAt,
      userName: schema.user.name, role: schema.user.role, isCoSevak: schema.user.isCoSevak, isMainAdmin: schema.user.isMainAdmin,
      isCentralStoreSevak: schema.user.isCentralStoreSevak, muted: schema.whatsappContact.isMuted,
    })
    .from(schema.whatsappInbox)
    .leftJoin(schema.user, eq(schema.user.id, schema.whatsappInbox.userId))
    .leftJoin(schema.whatsappContact, eq(schema.whatsappContact.phone, schema.whatsappInbox.fromPhone))
    .orderBy(desc(schema.whatsappInbox.receivedAt))
    .limit(100);
  const replies: Reply[] = inbox.map((m) => ({
    id: m.id, phone: m.phone, name: m.userName ?? m.profileName ?? "Unknown",
    who: m.userName && m.role ? personRoleLabel({ role: m.role, isCoSevak: !!m.isCoSevak, isMainAdmin: !!m.isMainAdmin, isCentralStoreSevak: !!m.isCentralStoreSevak }) : null,
    body: m.body ?? `(${m.kind} message)`, at: fmtDateTime(m.at), isNew: !m.seenAt && !m.muted, muted: !!m.muted,
  }));
  const newCount = replies.filter((r) => r.isNew).length;

  const cache = {};
  const firstDham = dhams[0];
  const [previewAll, previewDham] = await Promise.all([
    messageFor({ report: "all", dhamId: null }, day, s, cache),
    firstDham ? messageFor({ report: "dham", dhamId: firstDham.id }, day, s, cache) : null,
  ]);

  return (
    <>
      <PageHeader title="WhatsApp Daily Report" crumbs={[{ label: "Home", href: "/dashboard" }, { label: "WhatsApp Daily Report" }]}
        doHere="Choose when the daily sales report goes out on WhatsApp, who gets it, and which report each person gets."
        next="Sent from the official WhatsApp number. The wording is the one approved by WhatsApp; only the figures change." />

      {!connected && (
        <Alert tone="amber" title="WhatsApp is not connected yet">
          Add WHATSAPP_TOKEN and WHATSAPP_PHONE_NUMBER_ID in Vercel (Project → Settings → Environment Variables), then redeploy. Until then nothing is sent.
        </Alert>
      )}

      <div className="mt-4 grid gap-4 lg:grid-cols-2">
        <Card title="When to send">
          <SettingsForm s={s} />
        </Card>
        <Card title="Last automatic send">
          {s.lastRunAt ? (
            <div className="space-y-1 text-sm" data-testid="wa-last-run">
              <p>{fmtDateTime(s.lastRunAt)} {s.lastSentFor && <span className="text-ink-500">(for {fmtDate(s.lastSentFor)})</span>}</p>
              <p className={s.lastRunResult?.includes("Failed") ? "text-red-700" : "text-ink-700"}>{s.lastRunResult ?? "Sending…"}</p>
            </div>
          ) : <p className="text-sm text-ink-500">Not sent yet.</p>}
          <p className="mt-3 text-sm text-ink-500">
            Status: <Badge tone={s.isEnabled ? "green" : "gray"}>{s.isEnabled ? `ON · about ${s.sendTime} IST` : "OFF"}</Badge>
          </p>
        </Card>
      </div>

      <div className="mt-4 space-y-4" data-testid="wa-people-section">
        <Card title="Add a person" subtitle="Chakra Sevak, Sector Sevak or devotee: anyone with a phone number.">
          <AddPeople people={pickable} dhams={dhams} />
        </Card>
        <Card title={`Who gets the report (${rows.length})`} subtitle={`${rows.filter((r) => r.on).length} ON · changes save at once`}>
          {rows.length === 0 ? <p className="py-6 text-center text-sm text-ink-500">No one yet. Search above and tap “+ Add”.</p> : (
            <Paged as="ul" className="divide-y divide-stone-100" pageSize={10} label="people" height="lg" testId="wa-recipients">
              {rows.map((r) => <RecipientRow key={r.id} r={r} dhams={dhams} connected={connected} />)}
            </Paged>
          )}
        </Card>
      </div>

      <div className="mt-4 grid gap-4 lg:grid-cols-3">
        <Card title={`Replies${newCount ? ` (${newCount} new)` : ""}`} subtitle="Messages people sent back to the WhatsApp number. Read-only." className="lg:col-span-2">
          <RepliesList replies={replies} newCount={newCount} />
        </Card>
        <Card title="Auto-reply" subtitle="Answer people who reply to a report.">
          <AutoReplyForm on={s.autoReplyOn} text={s.autoReplyText} />
          {!process.env.WHATSAPP_APP_SECRET && (
            <p className="mt-3 text-xs text-amber-800">Replies and delivery status need the webhook: add WHATSAPP_APP_SECRET and WHATSAPP_VERIFY_TOKEN in Vercel, then connect it in Meta.</p>
          )}
        </Card>
      </div>

      <h2 className="mb-2 mt-6 text-sm font-semibold text-ink-700">Preview with {fmtDate(day)} figures</h2>
      <div className="grid gap-4 lg:grid-cols-2">
        {previewAll && <Card title="All Dhams report"><pre className="whitespace-pre-wrap font-sans text-sm" data-testid="wa-preview-all">{previewAll.preview}</pre></Card>}
        {previewDham && <Card title={`One Dham report (${firstDham?.name})`}><pre className="whitespace-pre-wrap font-sans text-sm" data-testid="wa-preview-dham">{previewDham.preview}</pre></Card>}
      </div>
    </>
  );
}
