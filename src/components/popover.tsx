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
