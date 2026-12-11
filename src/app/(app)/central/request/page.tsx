import { Paged } from "@/components/paged";
import { requireUser } from "@/lib/session";
import { centralBooks, refC, refR, requests, shipments } from "@/lib/central";
import { cancelCentralRequest } from "@/app/actions/central";
import { fmtDateTime } from "@/lib/format";
import { Badge, Card, EmptyState, PageHeader } from "@/components/ui";
import { ReceiveCentralForm, RequestForm } from "../forms";
import { PendingButton } from "@/components/client";

const REQ = { requested: ["Waiting", "amber"], partly_sent: ["Partly sent", "blue"], sent: ["Sent", "green"], declined: ["Declined", "red"], cancelled: ["Cancelled", "gray"] } as const;

export default async function RequestFromCentralPage() {
  const u = await requireUser("manager");
  const [books, reqs, ships] = await Promise.all([centralBooks(), requests(u.dhamId!), shipments(u.dhamId!)]);
  const incoming = ships.filter((x) => x.s.status === "on_the_way");
  return (
    <>
      <PageHeader title="Books from Central" crumbs={[{ label: "Home", href: "/dashboard" }, { label: "Books from Central" }]}
        doHere="Ask the Central Store for books, and confirm when they arrive." next="Only what you confirm is added to your Dham. Short copies go back to Central." />
      <div className="grid gap-4 lg:grid-cols-2">
        <Card title={`On the way to you (${incoming.length})`} className="lg:col-span-2">
          {incoming.length === 0 ? <p className="text-sm text-ink-500">Nothing on the way.</p> : (
            <Paged as="ul" className="space-y-4" testId="central-incoming" pageSize={5} label="shipments">
              {incoming.map((x) => (
                <li key={x.s.id} className="rounded-xl p-3 ring-1 ring-stone-200">
                  <p className="mb-2 font-semibold">{refC(x.s.id)} <span className="text-sm font-normal text-ink-500">sent by {x.by} · {fmtDateTime(x.s.sentAt)}</span></p>
                  <ReceiveCentralForm id={x.s.id} lines={x.lines.map((l) => ({ bookId: l.l.bookId, title: l.title, sent: l.l.qtySent }))} />
                </li>
              ))}
            </Paged>
          )}
        </Card>
        <Card title="Request books from Central">
          {books.length === 0 ? <EmptyState icon="📦" title="Central has no books right now." /> : <RequestForm books={books} />}
        </Card>
        <Card title="My requests">
          {reqs.length === 0 ? <p className="text-sm text-ink-500">No requests yet.</p> : (
            <Paged as="ul" className="space-y-2 text-sm" pageSize={10} label="requests">
              {reqs.map((x) => (
                <li key={x.r.id} className="rounded-lg bg-stone-50 px-3 py-2">
                  <p><b>{refR(x.r.id)}</b> <Badge tone={REQ[x.r.status][1]}>{REQ[x.r.status][0]}</Badge></p>
                  <p className="text-xs text-ink-500">{x.lines.map((l) => `${l.qty_requested} × ${l.title}`).join(", ")}{x.r.declineReason ? ` · “${x.r.declineReason}”` : ""}</p>
                  {x.r.status === "requested" && <form action={cancelCentralRequest}><input type="hidden" name="id" value={x.r.id} /><PendingButton className="text-xs font-semibold text-red-700">Cancel request</PendingButton></form>}
                </li>
              ))}
            </Paged>
          )}
        </Card>
      </div>
    </>
  );
}
