import Link from "next/link";

/** Row of one-tap filter chips (links). Scrolls sideways on small phones. */
export function ChipLinks({ items, label }: { items: { href: string; label: string; active: boolean }[]; label: string }) {
  return (
    <div className="flex flex-wrap gap-2" role="group" aria-label={label}>
      {items.map((it) => (
        <Link
          key={it.href + it.label}
          href={it.href}
          aria-current={it.active ? "true" : undefined}
          className={`inline-flex min-h-10 shrink-0 items-center whitespace-nowrap rounded-full px-4 text-sm font-semibold transition active:scale-[0.97] ${
            it.active
              ? "sel-chip"
              : "border border-stone-300 bg-white text-ink-700 hover:border-stone-400 hover:bg-stone-50 hover:text-ink-900 active:bg-stone-100"
          }`}
        >
          {it.active && <span aria-hidden className="mr-1">✓</span>}{it.label}
        </Link>
      ))}
    </div>
  );
}
