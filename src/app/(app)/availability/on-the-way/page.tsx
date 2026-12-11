import Link from "next/link";
import { redirect } from "next/navigation";
import { requireUser } from "@/lib/session";
import { availabilityScope, onTheWayFor } from "@/lib/availability";
import { allBooks, allDhams } from "@/lib/lookups";
import { num } from "@/lib/format";
import { PageHeader, StatCard } from "@/components/ui";
import { withQuery } from "@/components/tabs";
import { OnTheWayList } from "../on-the-way-list";

type SP = { book?: string; dham?: string; kind?: string };

/** Books on the way: every batch sent but not yet confirmed, book by book. */
export default async function OnTheWayPage({ searchParams }: { searchParams: Promise<SP> }) {
  const u = await requireUser();
  const scope = availabilityScope(u);
  const dhamScope = u.isCentral ? null : scope.dhamIds;
  if (!u.isCentral && !scope.allowed) redirect("/dashboard?denied=1");
  const sp = await searchParams;
  const bookId = Number(sp.book) || null;
  const dhamId = Number(sp.dham) || null;
  const [all, books, dhams] = await Promise.all([
    onTheWayFor(dhamId && (dhamScope == null || dhamScope.includes(dhamId)) ? [dhamId] : dhamScope, u),
    allBooks(),
    allDhams(),
  ]);
  const kind = sp.kind === "central" || sp.kind === "dham" || sp.kind === "returns" ? sp.kind : null;
  const byBook = bookId ? all.filter((w) => w.lines.some((l) => l.bookId === bookId)) : all;
  const ways = kind ? byBook.filter((w) => w.kind === kind) : byBook;
  const href = (k?: string) => withQuery("/availability/on-the-way", { book: sp.book, dham: sp.dham, kind: k });
  const book = books.find((b) => b.id === bookId);
  const dhamName = new Map(dhams.map((d) => [d.id, d.name]));
  const sum = (k: string) => byBook.filter((w) => w.kind === k).reduce((a, w) => a + (bookId ? w.lines.filter((l) => l.bookId === bookId).reduce((b, l) => b + l.qty, 0) : w.qty), 0);
  return (
    <>
      <PageHeader
        title={book ? `On the way: ${book.title} (${book.language})` : "Books on the way"}
        crumbs={[{ label: "Home", href: "/dashboard" }, availabilityScope(u).allowed ? { label: "Book Availability", href: "/availability" } : u.isCentral ? { label: "Central Store", href: "/central" } : { label: "Book Availability" }, { label: "On the way" }]}
        doHere="Every batch that has been sent but not yet confirmed: which books, how many, from where to which Dham, when, by whom, and who has to confirm it."
        next="The receiver counts the books and confirms. Only then are they added to their shelf."
      />
      <div className="mb-4 grid grid-cols-3 gap-3">
        <StatCard label="From Central to Dhams" value={num(sum("central"))} tone="amber" icon="🏬" active={kind === "central"} href={kind === "central" ? href() : href("central")} hint={kind === "central" ? "Tap again to show all" : "Tap to see only these"} />
        <StatCard label="Between Dhams" value={num(sum("dham"))} tone="blue" icon="🛕" active={kind === "dham"} href={kind === "dham" ? href() : href("dham")} hint={kind === "dham" ? "Tap again to show all" : "Tap to see only these"} />
        <StatCard label="Back to Central" value={num(sum("returns"))} tone="purple" icon="↩️" active={kind === "returns"} href={kind === "returns" ? href() : href("returns")} hint={kind === "returns" ? "Tap again to show all" : "Tap to see only these"} />
      </div>
      <OnTheWayList
        ways={ways}
        dhamName={dhamName}
        bookId={bookId}
        more={(bookId || dhamId || kind) ? <Link href="/availability/on-the-way" className="btn-secondary btn-sm">Show all books</Link> : undefined}
      />
    </>
  );
}
