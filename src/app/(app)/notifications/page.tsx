import { Paged } from "@/components/paged";
import { desc, eq } from "drizzle-orm";
import { db, schema } from "@/db";
import { requireSignedIn } from "@/lib/session";
import { markAllRead } from "@/app/actions/setup";
import { timeAgo } from "@/lib/format";
import { Card, EmptyState, PageHeader } from "@/components/ui";
import { ClearAll, NotifDelete, NotifOpen } from "./buttons";
import { PushCard } from "@/components/push";
import { pushPublicKey } from "@/lib/push";
import { PendingButton } from "@/components/client";

export default async function NotificationsPage() {
  const u = await requireSignedIn();
  const rows = await db.select().from(schema.notification).where(eq(schema.notification.userId, u.selfId)).orderBy(desc(schema.notification.createdAt)).limit(50);
  const unread = rows.filter((r) => !r.isRead).length;
  return (
    <>
      <PageHeader
        title="Notifications"
        crumbs={[{ label: "Home", href: "/dashboard" }, { label: "Notifications" }]}
        doHere="Updates that need your attention. Tap one to open it."
        actions={
          rows.length ? (
            <>
              {unread > 0 && <form action={markAllRead}><PendingButton className="btn-secondary btn-sm w-full">Mark all as read</PendingButton></form>}
              <ClearAll />
            </>
          ) : undefined
        }
      />
      {!u.readOnly && (
        <div className="mb-4">
          <PushCard publicKey={pushPublicKey()} variant="full" />
        </div>
      )}
      <Card>
        {rows.length === 0 ? (
          <EmptyState icon="🔔" title="No notifications yet.">You'll be told here when something needs your attention.</EmptyState>
        ) : (
          <Paged as="ul" className="divide-y divide-stone-100" pageSize={15} label="notifications">
            {rows.map((n) => {
              return (
                <li key={n.id} className="flex items-center gap-1">
                  <div className="min-w-0 flex-1">
                    <NotifOpen id={n.id} link={n.link} isRead={n.isRead} title={n.title} body={n.body} when={timeAgo(n.createdAt)} />
                  </div>
                  <NotifDelete id={n.id} />
                </li>
              );
            })}
          </Paged>
        )}
      </Card>
    </>
  );
}
