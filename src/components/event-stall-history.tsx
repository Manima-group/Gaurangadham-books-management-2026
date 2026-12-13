import Link from "next/link";
import { eventStallsOn, stallHistory } from "@/lib/events";
import { fmtDate, fmtDateTime } from "@/lib/format";
import { Badge, Card } from "@/components/ui";

/** Devotee page: every event stall this person was on. Shown only while the Dham's Event Stalls switch is ON. */
export async function EventStallHistory({ dhamId, userId }: { dhamId: number; userId: string }) {
  if (!(await eventStallsOn(dhamId))) return null;
  const rows = await stallHistory(userId);
  return (
    <Card title="🏕️ Event stalls" subtitle={rows.length ? undefined : "Not on any event stall yet."} className="mt-4" id="event-stalls">
      {rows.length > 0 && (
        <ul className="divide-y divide-stone-100" data-testid="event-stall-history">
          {rows.map((r) => (
            <li key={r.id} className="py-2.5 text-sm">
              <div className="flex flex-wrap items-center gap-2">
                <Link href={`/events/${r.event_id}`} className="font-semibold text-brand-700 hover:underline">{r.event}</Link>
                <span>· {r.stall}</span>
                {!r.removed_at && r.status !== "finished" && <Badge tone="green">Now</Badge>}
                {r.is_in_charge && <Badge tone="amber">👑 In-charge</Badge>}
              </div>
              <p className="text-xs text-ink-500">
                {r.start_date === r.end_date ? fmtDate(r.start_date) : `${fmtDate(r.start_date)} – ${fmtDate(r.end_date)}`}
                {r.place_note ? ` · 📍 ${r.place_note}` : ""}
                {r.in_charge && !r.is_in_charge && !r.removed_at ? ` · in-charge ${r.in_charge}` : ""}
                {` · on the stall ${fmtDateTime(r.added_at)}${r.removed_at ? ` → ${fmtDateTime(r.removed_at)}` : " → now"}`}
              </p>
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}
