import { requireUser } from "@/lib/session";
import { greetingsWithSeen, toView } from "@/lib/greeting";
import { fmtDate, fmtDateTime, num, todayIST } from "@/lib/format";
import { Alert, Badge, Card, EmptyState, PageHeader } from "@/components/ui";
import { GreetingSwitch, NotifyButton, PreviewButton } from "./forms";

export default async function GreetingsPage() {
  const u = await requireUser("admin");
  const list = await greetingsWithSeen();
  const today = todayIST();
  return (
    <>
      <PageHeader title="Festival Greetings" crumbs={[{ label: "Home", href: "/dashboard" }, { label: "Festival Greetings" }]}
        doHere="Turn a greeting ON or OFF. Each person sees it once, the first time they open the app during its dates. People who log in for the first time see it too."
        next="Send the phone notification once, so people with notifications turned on hear about it." />
      {!list ? (
        <Alert tone="amber" title="Festival greetings are ready but not switched on in the database yet">Run <b>docs/festival-greetings-migration.sql</b> once in the Neon SQL Editor. Until then nobody sees a greeting and the app works as before.</Alert>
      ) : list.length === 0 ? (
        <EmptyState title="No greetings yet" />
      ) : (
        <div className="grid gap-4">
          {list.map((g) => {
            const showing = g.isOn && g.fromDate <= today && g.toDate >= today;
            const status = g.toDate < today ? "Finished" : !g.isOn ? "OFF" : g.fromDate > today ? `Starts ${fmtDate(g.fromDate)}` : "Showing now";
            return (
              <Card key={g.id}>
                <div className="flex flex-wrap items-start gap-4" data-testid="greeting-row">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={g.photo} alt="" className="h-24 w-20 shrink-0 rounded-xl object-cover" />
                  <div className="min-w-0 flex-1 basis-52">
                    <p className="text-lg font-bold text-ink-900">{g.name} <Badge tone={showing ? "green" : "gray"}>{status}</Badge></p>
                    <p className="text-sm text-ink-500">{fmtDate(g.fromDate)} to {fmtDate(g.toDate)}</p>
                    <p className="mt-1 text-sm">Seen by <b className="tabular-nums" data-testid="greeting-seen">{num(g.seen)}</b> {g.seen === 1 ? "person" : "people"}</p>
                    {g.notifiedAt && <p className="text-sm text-ink-500">🔔 Notification sent {fmtDateTime(g.notifiedAt)}</p>}
                  </div>
                  <GreetingSwitch id={g.id} on={g.isOn} />
                </div>
                <div className="mt-3 flex flex-wrap items-center gap-2 border-t border-stone-100 pt-3">
                  <PreviewButton g={toView(g)} firstName={u.selfName.split(" ")[0]} />
                  {showing && !g.notifiedAt && <NotifyButton id={g.id} />}
                </div>
              </Card>
            );
          })}
        </div>
      )}
    </>
  );
}
