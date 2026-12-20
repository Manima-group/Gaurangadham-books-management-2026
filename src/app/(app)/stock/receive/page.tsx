import Link from "next/link";
import { requireApproved } from "@/lib/session";
import { redirect } from "next/navigation";
import { activeBooks, activeDhams } from "@/lib/lookups";
import { fmtDateTime, todayIST } from "@/lib/format";
import { recentFixesFor } from "@/lib/central-fix";
import { Alert, Card, EmptyState, LinkButton, PageHeader } from "@/components/ui";
import { ReceiveForm } from "./form";

export default async function ReceivePage() {
  const u = await requireApproved("admin", "manager", "devotee");
  if (u.role === "devotee" && !u.isCentral) redirect("/dashboard?denied=1");
  const [books, dhams, fixes] = await Promise.all([activeBooks(), activeDhams(), recentFixesFor(u.id)]);
  return (
    <>
      <PageHeader
        title="Receive Books"
        crumbs={[{ label: "Home", href: "/dashboard" }, u.role === "devotee" ? { label: "Central Store", href: "/central" } : { label: "Book Stock", href: "/stock" }, { label: "Receive Books" }]}
        doHere="Record new books that have arrived: choose the book, enter the quantity and date, then confirm."
        next={u.role === "admin" ? "The books are added to stock immediately. Then send them to a Dham." : "The books are added to your Dham's stock immediately. Then assign them to devotees."}
      />
      {u.role === "admin" && (
        <p className="mb-3 max-w-xl rounded-xl bg-brand-50 px-3 py-2.5 text-sm text-brand-900 ring-1 ring-brand-200">
          Many books at once? <Link href="/books#import" className="font-semibold underline">📥 Import books and copies from Excel</Link>
        </p>
      )}
      {fixes.length > 0 && (
        <div className="mb-3 max-w-xl" data-testid="entry-caution">
          <Alert tone="amber" title="Please be careful: the Chakra Sevak undid a wrong entry of yours">
            <ul className="mt-1 list-disc space-y-1 pl-4">
              {fixes.map((f, i) => (
                <li key={i}>{f.action.split(" — ").slice(1).join(" — ") || f.action} <span className="text-xs opacity-75">({fmtDateTime(f.at)})</span></li>
              ))}
            </ul>
            <p className="mt-1.5">If you haven&apos;t yet, enter those books again correctly.</p>
            <p className="mt-1 font-semibold">Before you press Confirm, check the book, the number of copies, the date and the invoice number.</p>
          </Alert>
        </div>
      )}
      <Card className="max-w-xl">
        {books.length === 0 ? (
          <EmptyState title="No books in the book list yet." action={u.role === "admin" ? <LinkButton href="/books">Add a Book</LinkButton> : undefined}>
            {u.role === "admin" ? "Add the book first, then come back to receive copies." : "Ask the Chakra Sevak to add the book to the book list first."}
          </EmptyState>
        ) : (
          <ReceiveForm
            books={books.map((b) => ({ id: b.id, title: b.title, language: b.language }))}
            dhams={dhams.filter((d) => u.role === "admin" || d.id === u.dhamId).map((d) => ({ id: d.id, name: d.name }))}
            today={todayIST()}
            isAdmin={u.isCentral}
            dhamName={u.dhamName}
          />
        )}
      </Card>
    </>
  );
}
