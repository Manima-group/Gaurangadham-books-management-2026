"use client";

import { createContext, useCallback, useContext, useEffect, useId, useRef, useState, type ReactNode } from "react";

/**
 * An inline panel that opens from a link ("Edit details", "Decline", "Undo"…) and always has a clear
 * way out: an × at its top-right, a Cancel next to its Save button, Esc, and a tap outside it.
 * If something was typed and not saved, closing asks first ("Discard changes?") instead of losing
 * it, and a tap outside is ignored. After a successful save the panel closes by itself.
 */
type Ctx = { close: () => void; saved: () => void };
const PanelCtx = createContext<Ctx | null>(null);
export const usePanel = () => useContext(PanelCtx);

// Only the most recently opened panel reacts to Esc / outside taps.
const stack: string[] = [];

export function EditPanel({
  label,
  title,
  tone = "brand",
  className = "mt-2",
  inline,
  testId,
  children,
}: {
  /** The link that opens the panel. */
  label: ReactNode;
  /** Heading inside the open panel (defaults to the link text). */
  title?: ReactNode;
  tone?: "brand" | "danger";
  className?: string;
  /** Small inline trigger (e.g. inside a table row). */
  inline?: boolean;
  testId?: string;
  children: ReactNode;
}) {
  const id = useId();
  const ref = useRef<HTMLDetailsElement>(null);
  const body = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);
  const [dirty, setDirty] = useState(false);
  const [asking, setAsking] = useState(false);

  const shut = useCallback(() => {
    body.current?.querySelectorAll("form").forEach((f) => f.reset());
    setDirty(false);
    setAsking(false);
    setOpen(false);
    ref.current?.querySelector("summary")?.focus();
  }, []);
  const close = useCallback(() => (dirty ? setAsking(true) : shut()), [dirty, shut]);
  const saved = useCallback(() => {
    setDirty(false);
    setAsking(false);
    setOpen(false);
  }, []);

  // Keep the native <details> in step with our state (it also opens by tap / keyboard).
  useEffect(() => {
    const el = ref.current;
    if (el && el.open !== open) el.open = open;
    if (open) {
      stack.push(id);
      return () => {
        const i = stack.lastIndexOf(id);
        if (i >= 0) stack.splice(i, 1);
      };
    }
  }, [open, id]);

  useEffect(() => {
    if (!open) return;
    const top = () => stack[stack.length - 1] === id;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || !top() || e.defaultPrevented) return;
      e.preventDefault();
      if (asking) setAsking(false);
      else close();
    };
    const onDown = (e: PointerEvent) => {
      if (!top() || dirty) return; // never lose typed changes to a stray tap
      const t = e.target as Element | null;
      if (!t || ref.current?.contains(t) || t.closest("[data-testid=toaster],[role=dialog]")) return;
      shut();
    };
    document.addEventListener("keydown", onKey);
    document.addEventListener("pointerdown", onDown);
    return () => {
      document.removeEventListener("keydown", onKey);
      document.removeEventListener("pointerdown", onDown);
    };
  }, [open, dirty, asking, close, shut, id]);

  const link =
    tone === "danger"
      ? "text-red-700 hover:text-red-800"
      : "text-brand-700 hover:text-brand-800";
  return (
    <details
      ref={ref}
      className={`group/panel ${inline ? "inline-block" : ""} ${className} [&>summary::-webkit-details-marker]:hidden`}
      onToggle={(e) => {
        const isOpen = (e.currentTarget as HTMLDetailsElement).open;
        if (isOpen !== open) {
          if (isOpen) setOpen(true);
          else if (dirty) {
            (e.currentTarget as HTMLDetailsElement).open = true; // ask first
            setAsking(true);
          } else shut();
        }
      }}
    >
      <summary data-testid={testId} className={`tap inline-flex cursor-pointer list-none items-center gap-1 rounded-lg ${inline ? "text-xs" : "text-sm"} font-semibold hover:underline ${link}`}>
        {label}
        <span aria-hidden className="text-[10px] transition group-open/panel:rotate-180">▾</span>
      </summary>
      <div
        ref={body}
        onInput={() => setDirty(true)}
        onChange={() => setDirty(true)}
        className={`relative mt-2 rounded-xl bg-stone-50 ring-1 ring-stone-200 ${inline ? "p-2 pr-10" : "p-3 pt-2.5 sm:p-4 sm:pt-3"}`}
      >
        {!inline && (
          <div className="mb-3 flex items-center justify-between gap-2 border-b border-stone-200 pb-2">
            <p className="min-w-0 [overflow-wrap:anywhere] text-sm font-bold text-ink-900">{title ?? label}</p>
            <CloseX onClick={close} />
          </div>
        )}
        {inline && (
          <div className="absolute right-1.5 top-1.5">
            <CloseX onClick={close} />
          </div>
        )}
        {asking && (
          <div role="alertdialog" aria-label="Discard changes?" className="mb-3 flex flex-wrap items-center gap-2 rounded-lg bg-amber-50 px-3 py-2 text-sm ring-1 ring-amber-200" data-testid="discard-ask">
            <span className="font-semibold text-amber-900">You have unsaved changes.</span>
            <button type="button" className="btn-secondary btn-sm" onClick={() => setAsking(false)} autoFocus>Keep editing</button>
            <button type="button" className="btn-secondary btn-sm text-red-700 hover:border-red-300 hover:bg-red-50" onClick={shut} data-testid="discard-yes">Discard changes</button>
          </div>
        )}
        <PanelCtx.Provider value={{ close, saved }}>
          <div className="space-y-3">{children}</div>
        </PanelCtx.Provider>
      </div>
    </details>
  );
}

function CloseX({ onClick }: { onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label="Close"
      title="Close (Esc)"
      className="flex h-8 w-8 shrink-0 cursor-pointer items-center justify-center rounded-full text-lg leading-none text-ink-500 transition hover:bg-stone-200 hover:text-ink-900 active:scale-90 focus:outline-none focus-visible:ring-4 focus-visible:ring-brand-100"
      data-testid="panel-close"
    >
      ×
    </button>
  );
}

/** "Cancel" next to Save inside an EditPanel. Renders nothing elsewhere. */
export function PanelCancel({ size }: { size?: "sm" }) {
  const p = usePanel();
  if (!p) return null;
  return (
    <button type="button" onClick={p.close} className={`btn-secondary ${size === "sm" ? "btn-sm" : ""}`} data-testid="panel-cancel">
      Cancel
    </button>
  );
}
