import { requireUser } from "@/lib/session";
import { devoteesOf } from "@/lib/lookups";
import { mayHoldBooks } from "@/lib/access";
import { addDays, todayIST } from "@/lib/format";
import { BACKDATE_DAYS } from "@/lib/report-edit";
import { Alert, Card, EmptyState, Field, PageHeader } from "@/components/ui";
import { PersonPicker } from "@/components/search";

/** Sector Sevak: choose a devotee and a past day, then add the sales that devotee forgot to enter. */
export default async function AddMissedSalesPage({ searchParams }: { searchParams: Promise<{ devotee?: string; missing?: string }> }) {
  const u = await requireUser("manager");
  const sp = await searchParams;
  const today = todayIST();
  const devotees = (await devoteesOf(u.dhamId!)).filter((d) => d.role === "devotee" && mayHoldBooks(d));

  return (
    <>
      <PageHeader
        title="Add missed sales for a devotee"
        crumbs={[{ label: "Home", href: "/dashboard" }, { label: "Daily Reports", href: "/reports" }, { label: "Add missed sales" }]}
        doHere="When a devotee forgot to enter a day's sales, choose the devotee and the day, then fill in the places and books for them."
        next="The sales are saved as approved on that day. The devotee's books and money update at once and they are told."
      />
      {devotees.length === 0 ? (
        <EmptyState icon="🙋" title="No devotees with Book Distribution in your Dham yet." />
      ) : (
        <Card className="max-w-xl">
          {sp.missing && <div className="mb-3"><Alert tone="amber" title="Please choose the devotee first." /></div>}
          <form action="/my/sales" className="space-y-4">
            <div className="space-y-1.5">
              <p className="text-sm font-semibold text-ink-900">1. Devotee</p>
              <PersonPicker
                name="for"
                defaultValue={sp.devotee}
                testId="missed-devotee"
                options={devotees.map((d) => ({ id: d.id, label: d.name, sub: d.phone ? `📱 ${d.phone}` : undefined }))}
              />
            </div>
            <Field label="2. Day of the sales" htmlFor="missed-date" help={`Any past day. Devotees themselves can add only the last ${BACKDATE_DAYS} days.`}>
              <input id="missed-date" type="date" name="date" required max={today} defaultValue={addDays(today, -1)} className="field-input" data-testid="missed-date" />
            </Field>
            <button className="btn-primary w-full" data-testid="missed-open">Open sales form</button>
          </form>
        </Card>
      )}
    </>
  );
}
