import Link from "next/link";
import { asc, eq } from "drizzle-orm";
import { db, schema } from "@/db";
import { requireUser } from "@/lib/session";
import { Badge, Card, PageHeader } from "@/components/ui";
import { SwitchForm } from "./switch";

const ITEMS = [
  { key: "sevak_checks_sales", col: "sevakChecksSales", label: "Sector Sevak checks daily sales", on: "Devotees' sales wait for your approval. Day Closing is used.", off: "Devotees' sales are recorded at once. You can still correct them. Day Closing is not needed." },
  { key: "transfers_need_approval", col: "transfersNeedApproval", label: "Transfers need Sector Sevak approval", on: "Devotee-to-devotee transfers go request → approve → send → receive.", off: "Quick Send: the sender enters copies and sends; the receiver taps “Yes, I received”." },
] as const;

const OWN = { key: "own_prices_allowed", label: "Dham can set its own book prices", on: "The Sector Sevak may set a selling price higher than the official price. The official price still goes back to the Central Store; the extra is kept by the Sector Sevak and shown in Collected Money.", off: "Everyone collects the official price set by the Chakra Sevak." };

const TEMPLE = { key: "temple_sales_enabled", label: "Temple sale", on: "People of this Dham whose own Temple sale switch is ON can take books from the Temple Store, sell at the temple and settle there. Counted as \"At the temple\".", off: "Temple sale is hidden for this Dham. Nothing else in the app changes." };
const EVENTS = { key: "event_stalls_enabled", label: "Event Stalls", on: "The Sector Sevak can create events (festivals, big sites) with any number of stalls and put devotee teams on them, with one in-charge per stall.", off: "Event Stalls is hidden for this Dham. Nothing else in the app changes." };

export default async function DhamSettingsPage() {
  const u = await requireUser("manager", "admin");
  const templeOn = u.templeOn;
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
              <li className="flex items-start justify-between gap-3 border-t border-stone-100 pt-4" data-testid={`${OWN.key}-${d.id}`}>
                <div>
                  <p className="font-semibold">₹ {OWN.label} <Badge tone={d.ownPricesAllowed ? "blue" : "gray"}>{d.ownPricesAllowed ? "ON" : "OFF"}</Badge></p>
                  <p className="text-sm text-ink-500">{d.ownPricesAllowed ? OWN.on : OWN.off}</p>
                  {u.role !== "admin" && <p className="mt-1 text-xs text-ink-500">Only the Chakra Sevak can turn this on or off.</p>}
                  {u.role === "manager" && d.ownPricesAllowed && (
                    <Link href="/dham-settings/prices" className="btn-primary btn-sm mt-2" data-testid="open-dham-prices">Set Dham book prices →</Link>
                  )}
                </div>
                {u.role === "admin" && <SwitchForm dhamId={d.id} k={OWN.key} on={d.ownPricesAllowed} />}
              </li>
              <li className="flex items-start justify-between gap-3 border-t border-stone-100 pt-4" data-testid={`${EVENTS.key}-${d.id}`}>
                <div>
                  <p className="font-semibold">🏕️ {EVENTS.label} <Badge tone={d.eventStallsEnabled ? "blue" : "gray"}>{d.eventStallsEnabled ? "ON" : "OFF"}</Badge></p>
                  <p className="text-sm text-ink-500">{d.eventStallsEnabled ? EVENTS.on : EVENTS.off}</p>
                  {u.role !== "admin" && <p className="mt-1 text-xs text-ink-500">Only the Chakra Sevak can turn this on or off.</p>}
                  {u.role === "manager" && d.eventStallsEnabled && (
                    <Link href="/events" className="btn-primary btn-sm mt-2" data-testid="open-events">Open Event Stalls →</Link>
                  )}
                </div>
                {u.role === "admin" && <SwitchForm dhamId={d.id} k={EVENTS.key} on={d.eventStallsEnabled} />}
              </li>
              {(u.role === "admin" ? templeOn : templeOn || d.templeSalesEnabled) && (
              <li className="flex items-start justify-between gap-3 border-t border-stone-100 pt-4" data-testid={`${TEMPLE.key}-${d.id}`}>
                <div>
                  <p className="font-semibold">🛕 {TEMPLE.label} <Badge tone={d.templeSalesEnabled ? "blue" : "gray"}>{d.templeSalesEnabled ? "ON" : "OFF"}</Badge></p>
                  <p className="text-sm text-ink-500">{d.templeSalesEnabled ? TEMPLE.on : TEMPLE.off}</p>
                  {u.role !== "admin" && <p className="mt-1 text-xs text-ink-500">Only the Chakra Sevak can turn this on or off.</p>}
                </div>
                {u.role === "admin" && <SwitchForm dhamId={d.id} k={TEMPLE.key} on={d.templeSalesEnabled} />}
              </li>
              )}
            </ul>
          </Card>
        ))}
      </div>
    </>
  );
}
