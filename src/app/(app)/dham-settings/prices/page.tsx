import Link from "next/link";
import { asc, eq } from "drizzle-orm";
import { db, schema } from "@/db";
import { requireUser } from "@/lib/session";
import { Alert, Card, PageHeader } from "@/components/ui";
import { DhamPricesForm } from "./form";

export default async function DhamPricesPage() {
  const u = await requireUser("manager");
  const crumbs = [{ label: "Home", href: "/dashboard" }, { label: "Dham Settings", href: "/dham-settings" }, { label: "Dham book prices" }];
  const [d] = u.dhamId ? await db.select().from(schema.dham).where(eq(schema.dham.id, u.dhamId)) : [];
  if (!d) return <><PageHeader title="Dham book prices" crumbs={crumbs} /><Alert tone="amber" title="You are not linked to a Dham yet.">Please ask your Chakra Sevak.</Alert></>;
  const header = (
    <PageHeader
      title={`${d.name} prices`}
      crumbs={crumbs}
      doHere="Set your own selling price for any book. Only your Dham sees these prices. Leave a price empty to use the official price."
      next="New sales in your Dham use these prices. Past sales keep the price they were sold at."
    />
  );
  if (!d.ownPricesAllowed) {
    return (
      <>
        {header}
        <Alert tone="gray" title="Own Dham prices are turned off.">
          Everyone in {d.name} collects the official price. Only the Chakra Sevak can turn on “Dham can set its own book prices” for your Dham. <Link href="/dham-settings" className="font-semibold underline">Back to Dham Settings</Link>
        </Alert>
      </>
    );
  }
  const [books, own] = await Promise.all([
    db.select({ id: schema.book.id, title: schema.book.title, language: schema.book.language, sku: schema.book.sku, price: schema.book.pricePaise })
      .from(schema.book).where(eq(schema.book.isActive, true)).orderBy(asc(schema.book.title), asc(schema.book.language)),
    db.select({ bookId: schema.dhamBookPrice.bookId, price: schema.dhamBookPrice.pricePaise }).from(schema.dhamBookPrice).where(eq(schema.dhamBookPrice.dhamId, d.id)),
  ]);
  const map = new Map(own.map((r) => [r.bookId, r.price]));
  return (
    <>
      {header}
      <Card>
        <div className="grid gap-2 text-[13px] leading-snug sm:grid-cols-3">
          <div className="rounded-xl bg-stone-50 p-3"><b className="text-ink-900">🔒 Official price</b><br />Set by the Chakra Sevak. This amount always goes back to the Central Store.</div>
          <div className="rounded-xl bg-emerald-50 p-3"><b className="text-emerald-900">Our Dham price</b><br />What your devotees collect from buyers. Only {d.name} sees it. It can’t be lower than the official price.</div>
          <div className="rounded-xl bg-amber-50 p-3"><b className="text-amber-900">Extra per copy</b><br />Dham price − official price. Kept by the Sector Sevak and shown to the Chakra Sevak in Collected Money.</div>
        </div>
        <p className="mt-3 text-xs text-ink-500">Books sent to another Dham are sold at that Dham’s prices. Shared Book Stalls always use the official price.</p>
      </Card>
      <div className="mt-4">
        <DhamPricesForm dhamId={d.id} books={books.map((b) => ({ ...b, dham: map.get(b.id) ?? null }))} />
      </div>
    </>
  );
}
