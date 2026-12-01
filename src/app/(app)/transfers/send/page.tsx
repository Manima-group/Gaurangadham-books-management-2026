import { and, asc, eq, inArray, ne } from "drizzle-orm";
import { db, schema } from "@/db";
import { requireUser } from "@/lib/session";
import { availableFor } from "@/lib/transfers";
import { H, pendingReportedQty } from "@/lib/stock";
import { Alert, Card, EmptyState, PageHeader } from "@/components/ui";
import { QuickSendForm } from "../forms";

export default async function QuickSendPage() {
  const u = await requireUser("devotee", "manager");
  const [[d], avail, pend] = await Promise.all([
    db.select({ need: schema.dham.transfersNeedApproval }).from(schema.dham).where(eq(schema.dham.id, u.dhamId ?? -1)),
    availableFor(H.devotee(u.id)),
    pendingReportedQty(u.id),
  ]);
  const canPeer = !!d && !d.need;
  const free = [...avail].map(([b, q]) => [b, q - (pend.get(b) ?? 0)] as const).filter(([, q]) => q > 0);
  const [books, people] = await Promise.all([
    free.length ? db.select({ id: schema.book.id, title: schema.book.title, language: schema.book.language }).from(schema.book).where(inArray(schema.book.id, free.map(([b]) => b))).orderBy(asc(schema.book.title)) : [],
    canPeer
      ? db.select({ id: schema.user.id, name: schema.user.name }).from(schema.user)
          .where(and(eq(schema.user.dhamId, u.dhamId ?? -1), eq(schema.user.role, "devotee"), eq(schema.user.isActive, true), eq(schema.user.approvalStatus, "approved"), eq(schema.user.canDistributeBooks, true), ne(schema.user.id, u.id)))
          .orderBy(asc(schema.user.name))
      : [],
  ]);
  const fm = new Map(free);
  return (
    <>
      <PageHeader title="Send Books" crumbs={[{ label: "Home", href: "/dashboard" }, { label: "My Books", href: "/my/books" }, { label: "Send Books" }]}
        doHere="Choose who gets the books, type how many, and send." next="The books are “on the way” until the other person taps “Yes, I received”. You can recall them until then." />
      {!canPeer && <div className="mb-4"><Alert tone="blue" title="In your Dham, transfers to other devotees need Sector Sevak approval.">Use Request Books for that. You can still return books to your Sector Sevak here.</Alert></div>}
      <Card title="Send books" className="max-w-2xl">
        {books.length === 0 ? <EmptyState icon="📚" title="You have no free books to send." /> : (
          <QuickSendForm canPeer={canPeer} people={people} books={books.map((b) => ({ id: b.id, title: `${b.title} (${b.language})`, free: fm.get(b.id) ?? 0 }))} />
        )}
      </Card>
    </>
  );
}
