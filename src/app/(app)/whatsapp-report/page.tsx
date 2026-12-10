import { and, asc, eq, inArray } from "drizzle-orm";
import { db, schema } from "@/db";
import { requireUser } from "@/lib/session";
import { fmtDate, fmtDateTime, todayIST } from "@/lib/format";
import { getSettings, messageFor, reportDateFor, waPhone, whatsappConfigured } from "@/lib/whatsapp-report";
import { Alert, Badge, Card, PageHeader } from "@/components/ui";
import { RecipientForm, SettingsForm, TestForm } from "./forms";

/** Chakra Sevak: when the daily WhatsApp sales report goes out, who gets it, and a preview. */
export default async function WhatsappReportPage() {
  await requireUser("admin");
  const s = await getSettings();
  const day = reportDateFor(s, todayIST());
  const connected = whatsappConfigured();
  const people = await db
    .select({
      id: schema.user.id, name: schema.user.name, role: schema.user.role, phone: schema.user.phone,
      dhamId: schema.user.dhamId, dham: schema.dham.name, isCoSevak: schema.user.isCoSevak,
      on: schema.whatsappRecipient.isActive, lastSentAt: schema.whatsappRecipient.lastSentAt, lastResult: schema.whatsappRecipient.lastResult,
    })
    .from(schema.user)
    .leftJoin(schema.dham, eq(schema.dham.id, schema.user.dhamId))
    .leftJoin(schema.whatsappRecipient, eq(schema.whatsappRecipient.userId, schema.user.id))
    .where(and(eq(schema.user.isActive, true), inArray(schema.user.role, ["admin", "manager"])))
    .orderBy(asc(schema.user.role), asc(schema.dham.name), asc(schema.user.name));

  const cache = {};
  const chakra = people.find((p) => p.role === "admin");
  const sector = people.find((p) => p.role === "manager" && p.dhamId != null);
  const [previewAll, previewDham] = await Promise.all([
    chakra ? messageFor(chakra, day, s, cache) : null,
    sector ? messageFor(sector, day, s, cache) : null,
  ]);

  return (
    <>
      <PageHeader title="WhatsApp Daily Report" crumbs={[{ label: "Home", href: "/dashboard" }, { label: "WhatsApp Daily Report" }]}
        doHere="Choose when the daily sales report goes out on WhatsApp and who gets it. Sector Sevaks get their own Dham; Chakra Sevaks get all Dhams."
        next="Sent from the Dham's official WhatsApp number. The message wording is the one approved by WhatsApp; only the figures change." />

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

      <Card title="Who gets the report" className="mt-4">
        <div className="overflow-x-auto">
          <table className="data-table" data-testid="wa-recipients">
            <thead><tr><th>Sevak</th><th>Gets</th><th>WhatsApp</th><th>Status</th><th></th></tr></thead>
            <tbody>
              {people.map((p) => (
                <tr key={p.id}>
                  <td className="font-semibold">{p.name}{p.isCoSevak && <span className="ml-1 text-xs text-ink-500">(Co-Sevak)</span>}</td>
                  <td>{p.role === "admin" ? "All Dhams" : p.dham ?? "—"}</td>
                  <td>{p.phone ? `+${waPhone(p.phone)}` : <span className="text-red-700">No phone</span>}</td>
                  <td>
                    <Badge tone={p.on ? "green" : "gray"}>{p.on ? "ON" : "OFF"}</Badge>
                    {p.lastSentAt && <p className="text-xs text-ink-500">Last sent {fmtDateTime(p.lastSentAt)}</p>}
                    {p.on && p.lastResult && p.lastResult !== "ok" && <p className="text-xs text-red-700">{p.lastResult}</p>}
                  </td>
                  <td className="space-x-2 whitespace-nowrap">
                    {p.phone && <RecipientForm userId={p.id} on={!!p.on} />}
                    {p.on && connected && <TestForm userId={p.id} />}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>

      <h2 className="mb-2 mt-6 text-sm font-semibold text-ink-700">Preview with {fmtDate(day)} figures</h2>
      <div className="grid gap-4 lg:grid-cols-2">
        {previewAll && <Card title="Chakra Sevak (all Dhams)"><pre className="whitespace-pre-wrap font-sans text-sm" data-testid="wa-preview-all">{previewAll.preview}</pre></Card>}
        {previewDham && <Card title={`Sector Sevak (${sector?.dham})`}><pre className="whitespace-pre-wrap font-sans text-sm" data-testid="wa-preview-dham">{previewDham.preview}</pre></Card>}
      </div>
    </>
  );
}
