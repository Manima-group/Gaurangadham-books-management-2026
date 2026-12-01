import { asc, eq } from "drizzle-orm";
import { db, schema } from "@/db";
import { requireUser } from "@/lib/session";
import { Badge, Card, PageHeader } from "@/components/ui";
import { SwitchForm } from "./switch";

const ITEMS = [
  { key: "sevak_checks_sales", col: "sevakChecksSales", label: "Sector Sevak checks daily sales", on: "Devotees' sales wait for your approval. Day Closing is used.", off: "Devotees' sales are recorded at once. You can still correct them. Day Closing is not needed." },
  { key: "transfers_need_approval", col: "transfersNeedApproval", label: "Transfers need Sector Sevak approval", on: "Devotee-to-devotee transfers go request → approve → send → receive.", off: "Quick Send: the sender enters copies and sends; the receiver taps “Yes, I received”." },
] as const;

export default async function DhamSettingsPage() {
  const u = await requireUser("manager", "admin");
  const dhams = await db.select().from(schema.dham)
    .where(u.role === "admin" ? eq(schema.dham.isActive, true) : eq(schema.dham.id, u.dhamId ?? -1)).orderBy(asc(schema.dham.name));
  return (
    <>
      <PageHeader title="Dham Settings" crumbs={[{ label: "Home", href: "/dashboard" }, { label: "Dham Settings" }]}
        doHere="Choose how daily sales and transfers work in the Dham." next="Changes apply at once. Each change is recorded in Activity History." />
      <div className="grid gap-4 lg:grid-cols-2">
        {dhams.map((d) => (
          <Card key={d.id} title={`🛕 ${d.name}`}>
            <ul className="space-y-4">
              {ITEMS.map((it) => {
                const on = d[it.col];
                return (
                  <li key={it.key} className="flex items-start justify-between gap-3" data-testid={`${it.key}-${d.id}`}>
                    <div><p className="font-semibold">{it.label} <Badge tone={on ? "blue" : "gray"}>{on ? "ON" : "OFF"}</Badge></p><p className="text-sm text-ink-500">{on ? it.on : it.off}</p></div>
                    <SwitchForm dhamId={d.id} k={it.key} on={on} />
                  </li>
                );
              })}
            </ul>
          </Card>
        ))}
      </div>
    </>
  );
}
