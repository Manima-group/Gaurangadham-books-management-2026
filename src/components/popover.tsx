"use client";

import { useEffect, useRef, type ReactNode } from "react";

/**
 * A native <details> used as a small pop-over (e.g. the page "Help" bubble).
 * Same tap / keyboard behaviour as before, plus it closes on a tap outside, on Esc
 * (focus goes back to its button) and when a link inside it is chosen.
 */
export function PopoverDetails({ className, children }: { className?: string; children: ReactNode }) {
  const ref = useRef<HTMLDetailsElement>(null);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const close = (focus?: boolean) => {
      if (!el.open) return;
      el.open = false;
      if (focus) el.querySelector("summary")?.focus();
    };
    const onDown = (e: PointerEvent) => !el.contains(e.target as Node) && close();
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && el.open && close(true);
    const onClick = (e: MouseEvent) => (e.target as HTMLElement).closest("a[href]") && close();
    document.addEventListener("pointerdown", onDown);
    document.addEventListener("keydown", onKey);
    el.addEventListener("click", onClick);
    return () => {
      document.removeEventListener("pointerdown", onDown);
      document.removeEventListener("keydown", onKey);
      el.removeEventListener("click", onClick);
    };
  }, []);
  return (
    <details ref={ref} className={className}>
      {children}
    </details>
  );
}

/** An × (or labelled) button that closes the <details> it sits in, then returns focus to its opener. */
export function CloseDetails({ label, className }: { label?: string; className?: string }) {
  return (
    <button
      type="button"
      aria-label={label ? undefined : "Close"}
      title={label ? undefined : "Close (Esc)"}
      onClick={(e) => {
        const d = e.currentTarget.closest("details");
        if (!d) return;
        d.open = false;
        d.querySelector("summary")?.focus();
        if (label) d.scrollIntoView({ block: "nearest", behavior: "smooth" });
      }}
      className={
        className ??
        (label
          ? "inline-flex min-h-9 cursor-pointer items-center gap-1 rounded-full px-3 text-xs font-semibold text-ink-500 transition hover:bg-stone-100 hover:text-ink-900 active:scale-95"
          : "flex h-8 w-8 shrink-0 cursor-pointer items-center justify-center rounded-full text-lg leading-none text-ink-500 transition hover:bg-stone-100 hover:text-ink-900 active:scale-90")
      }
      data-testid="details-close"
    >
      {label ?? "×"}
    </button>
  );
}
