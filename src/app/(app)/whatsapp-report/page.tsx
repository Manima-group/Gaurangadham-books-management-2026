import { PagedTable } from "@/components/paged";
import { and, asc, eq, isNotNull } from "drizzle-orm";
import { db, schema } from "@/db";
import { requireUser } from "@/lib/session";
import { fmtDate, fmtDateTime, todayIST } from "@/lib/format";
import { ROLE_LABEL } from "@/lib/terms";
import { getSettings, messageFor, reportDateFor, reportOf, waPhone, whatsappConfigured } from "@/lib/whatsapp-report";
import { Alert, Badge, Card, PageHeader } from "@/components/ui";
import { AddRecipientForm, ChoiceForm, RecipientForm, RemoveRecipient, SettingsForm, TestForm, type Pickable } from "./forms";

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
        personActive: schema.user.isActive, on: schema.whatsappRecipient.isActive, report: schema.whatsappRecipient.report,
        dhamId: schema.whatsappRecipient.dhamId, lastSentAt: schema.whatsappRecipient.lastSentAt, lastResult: schema.whatsappRecipient.lastResult,
      })
      .from(schema.whatsappRecipient)
      .innerJoin(schema.user, eq(schema.user.id, schema.whatsappRecipient.userId))
      .orderBy(asc(schema.user.name)),
    db
      .select({ id: schema.user.id, name: schema.user.name, role: schema.user.role, phone: schema.user.phone, dhamId: schema.user.dhamId, dham: schema.dham.name })
      .from(schema.user)
      .leftJoin(schema.dham, eq(schema.dham.id, schema.user.dhamId))
      .where(and(eq(schema.user.isActive, true), eq(schema.user.approvalStatus, "approved"), isNotNull(schema.user.phone)))
      .orderBy(asc(schema.user.name)),
  ]);
  const dhamName = new Map(dhams.map((d) => [d.id, d.name]));
  const inList = new Set(list.map((r) => r.userId));
  const pickable: Pickable[] = everyone
    .filter((p) => !inList.has(p.id))
    .map((p) => ({ id: p.id, name: p.name, role: ROLE_LABEL[p.role], dham: p.dham, dhamId: p.dhamId, phone: `+${waPhone(p.phone!)}` }));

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

      <Card title="Add a person" subtitle="Anyone in the people list who has a phone number: Chakra Sevak, Sector Sevak or devotee." className="mt-4">
        <AddRecipientForm people={pickable} dhams={dhams} />
      </Card>

      <Card title={`Who gets the report (${list.length})`} className="mt-4">
        {list.length === 0 ? <p className="text-sm text-ink-500">No one yet. Add a person above.</p> : (
          <PagedTable tableClass="data-table" testId="wa-recipients" pageSize={10} label="people"
            head={<tr><th>Person</th><th>WhatsApp</th><th>Report (template)</th><th>Status</th><th></th></tr>}>
            {list.map((r) => {
              const c = reportOf(r);
              return (
                <tr key={r.userId}>
                  <td>
                    <p className="font-semibold">{r.name}</p>
                    <p className="text-xs text-ink-500">{ROLE_LABEL[r.role]}{r.userDhamId && dhamName.get(r.userDhamId) ? ` · ${dhamName.get(r.userDhamId)}` : ""}{!r.personActive && " · inactive"}</p>
                  </td>
                  <td>{r.phone ? `+${waPhone(r.phone)}` : <span className="text-red-700">No phone</span>}</td>
                  <td>
                    <p className="mb-1 text-xs text-ink-500">{c.report === "all" ? "All Dhams" : c.dhamId && dhamName.get(c.dhamId) ? dhamName.get(c.dhamId) : <span className="text-red-700">No Dham chosen</span>}</p>
                    <ChoiceForm userId={r.userId} report={c.report} dhamId={c.dhamId} dhams={dhams} />
                  </td>
                  <td>
                    <Badge tone={r.on ? "green" : "gray"}>{r.on ? "ON" : "OFF"}</Badge>
                    {r.lastSentAt && <p className="text-xs text-ink-500">Last sent {fmtDateTime(r.lastSentAt)}</p>}
                    {r.on && r.lastResult && r.lastResult !== "ok" && <p className="text-xs text-red-700">{r.lastResult}</p>}
                  </td>
                  <td className="space-x-2 whitespace-nowrap">
                    <RecipientForm userId={r.userId} on={r.on} />
                    {r.on && connected && <TestForm userId={r.userId} />}
                    <RemoveRecipient userId={r.userId} name={r.name} />
                  </td>
                </tr>
              );
            })}
          </PagedTable>
        )}
      </Card>

      <h2 className="mb-2 mt-6 text-sm font-semibold text-ink-700">Preview with {fmtDate(day)} figures</h2>
      <div className="grid gap-4 lg:grid-cols-2">
        {previewAll && <Card title="All Dhams report"><pre className="whitespace-pre-wrap font-sans text-sm" data-testid="wa-preview-all">{previewAll.preview}</pre></Card>}
        {previewDham && <Card title={`One Dham report (${firstDham?.name})`}><pre className="whitespace-pre-wrap font-sans text-sm" data-testid="wa-preview-dham">{previewDham.preview}</pre></Card>}
      </div>
    </>
  );
}
