"use client";

import { Children, useId, useMemo, useRef, useState, type ReactNode } from "react";
import { Paged } from "@/components/paged";

/**
 * One search box for the whole app: 🔍 on the left, × to clear, filters as you type.
 * Enter never submits the form it sits in, so typing a search can't send a report by mistake.
 */

const fold = (s: string) => s.toLowerCase().normalize("NFKC");

/** True when every word typed is found in the text. Spaces, dashes and +91 don't matter for phone numbers. */
export function matches(text: string, q: string): boolean {
  const words = fold(q).split(/\s+/).filter(Boolean);
  if (!words.length) return true;
  const hay = fold(text);
  const compact = hay.replace(/[\s\-+().]/g, "");
  return words.every((w) => hay.includes(w) || compact.includes(w.replace(/[\-+().]/g, "")));
}

export function SearchBox({
  value,
  onChange,
  placeholder = "Search",
  label,
  testId,
  autoFocus,
}: {
  value: string;
  onChange: (v: string) => void;
  placeholder?: string;
  /** Read out by screen readers; defaults to the placeholder. */
  label?: string;
  testId?: string;
  autoFocus?: boolean;
}) {
  const ref = useRef<HTMLInputElement>(null);
  return (
    <div className="relative" role="search">
      <span aria-hidden className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-ink-400">🔍</span>
      <input
        ref={ref}
        type="search"
        enterKeyHint="search"
        autoComplete="off"
        autoFocus={autoFocus}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter") e.preventDefault();
          if (e.key === "Escape" && value) { e.preventDefault(); e.stopPropagation(); onChange(""); }
        }}
        placeholder={placeholder}
        aria-label={label ?? placeholder}
        className="field-input pl-10 pr-11 [&::-webkit-search-cancel-button]:hidden"
        data-testid={testId}
      />
      {value && (
        <button
          type="button"
          onClick={() => { onChange(""); ref.current?.focus(); }}
          aria-label="Clear search"
          className="absolute right-1.5 top-1/2 flex h-9 w-9 -translate-y-1/2 cursor-pointer items-center justify-center rounded-lg text-lg text-ink-400 hover:bg-stone-100 hover:text-ink-700 active:bg-stone-200"
        >
          ×
        </button>
      )}
    </div>
  );
}

/** "No book matches “gita”." with a Clear button. */
export function NoMatch({ q, what, onClear }: { q: string; what: string; onClear: () => void }) {
  return (
    <div className="rounded-xl bg-stone-50 px-4 py-6 text-center text-sm text-ink-600" data-testid="search-empty">
      <p>No {what} matches “{q}”.</p>
      <button type="button" onClick={onClear} className="mt-2 cursor-pointer font-semibold text-brand-700 underline">Clear search</button>
    </div>
  );
}

/**
 * A paged list with a search box on top. `keys[i]` is the text searched for the i-th child
 * (name, phone, Dham, Book Code…). The box shows once there are more than `minRows` rows.
 */
export function SearchPaged({
  keys,
  placeholder,
  what = "item",
  minRows = 5,
  testId,
  children,
  ...paged
}: {
  keys: string[];
  placeholder: string;
  /** Singular noun for "No devotee matches …". */
  what?: string;
  minRows?: number;
  testId?: string;
  children: ReactNode;
  as?: "div" | "ul" | "ol";
  className?: string;
  pageSize?: number;
  label?: string;
}) {
  const [q, setQ] = useState("");
  const rows = useMemo(() => Children.toArray(children), [children]);
  const shown = useMemo(() => (q.trim() ? rows.filter((_, i) => matches(keys[i] ?? "", q)) : rows), [rows, keys, q]);
  const live = useId();
  return (
    <div className="space-y-2">
      {rows.length > minRows && (
        <>
          <SearchBox value={q} onChange={setQ} placeholder={placeholder} testId={testId ? `${testId}-search` : undefined} />
          {q.trim() && shown.length > 0 && (
            <p id={live} className="text-xs text-ink-500" aria-live="polite">
              {shown.length} of {rows.length} match “{q.trim()}”
            </p>
          )}
        </>
      )}
      {shown.length === 0 ? (
        <NoMatch q={q.trim()} what={what} onClear={() => setQ("")} />
      ) : (
        <Paged {...paged} testId={testId} resetOn={q}>
          {shown}
        </Paged>
      )}
    </div>
  );
}

type PickOpt = { id: string; label: string; sub?: string; search?: string };

/**
 * Type-to-find instead of a long dropdown. Shows matching people as tappable rows (8 at a time,
 * "Show more" below — never an inner scroll box). Tapping one picks it and, with `submitOnPick`,
 * sends the form it sits in. The choice travels in a hidden input called `name`.
 */
export function PersonPicker({
  name,
  options,
  defaultValue,
  placeholder = "Type a name or mobile number",
  what = "devotee",
  submitOnPick = false,
  testId,
}: {
  name: string;
  options: PickOpt[];
  defaultValue?: string;
  placeholder?: string;
  what?: string;
  submitOnPick?: boolean;
  testId?: string;
}) {
  const STEP = 8;
  const [value, setValue] = useState(options.some((o) => o.id === defaultValue) ? defaultValue! : "");
  const [q, setQ] = useState("");
  const [limit, setLimit] = useState(STEP);
  const [changing, setChanging] = useState(!value);
  const hidden = useRef<HTMLInputElement>(null);
  const chosen = options.find((o) => o.id === value);
  const shown = useMemo(() => options.filter((o) => matches(`${o.label} ${o.sub ?? ""} ${o.search ?? ""}`, q)), [options, q]);
  const visible = shown.slice(0, limit);

  const pick = (o: PickOpt) => {
    setValue(o.id);
    setChanging(false);
    setQ("");
    if (submitOnPick && hidden.current) {
      hidden.current.value = o.id;
      hidden.current.form?.requestSubmit();
    }
  };

  return (
    <div className="space-y-2" data-testid={testId}>
      <input ref={hidden} type="hidden" name={name} value={value} />
      {chosen && !changing ? (
        <div className="flex items-center gap-3 rounded-xl border border-brand-300 bg-brand-50 px-3 py-2.5">
          <span aria-hidden className="text-lg">✓</span>
          <div className="min-w-0 flex-1">
            <p className="text-sm font-semibold text-ink-900 [overflow-wrap:anywhere]" data-testid={testId ? `${testId}-chosen` : undefined}>{chosen.label}</p>
            {chosen.sub && <p className="text-xs text-ink-500 [overflow-wrap:anywhere]">{chosen.sub}</p>}
          </div>
          <button type="button" onClick={() => setChanging(true)} className="btn-secondary btn-sm shrink-0">Change</button>
        </div>
      ) : (
        <>
          <SearchBox value={q} onChange={(v) => { setQ(v); setLimit(STEP); }} placeholder={placeholder} autoFocus={!!chosen} testId={testId ? `${testId}-search` : undefined} />
          {shown.length === 0 ? (
            <NoMatch q={q.trim()} what={what} onClear={() => setQ("")} />
          ) : (
            <div className="rounded-xl ring-1 ring-stone-200">
              <ul className="divide-y divide-stone-100">
                {visible.map((o) => (
                  <li key={o.id}>
                    <button
                      type="button"
                      onClick={() => pick(o)}
                      aria-pressed={o.id === value}
                      className={`flex w-full cursor-pointer items-center gap-3 px-3 py-2.5 text-left hover:bg-stone-50 active:bg-stone-100 ${o.id === value ? "bg-brand-50" : ""}`}
                      data-testid={testId ? `${testId}-opt` : undefined}
                    >
                      <span className="min-w-0 flex-1">
                        <span className="block text-sm font-semibold text-ink-900 [overflow-wrap:anywhere]">{o.label}</span>
                        {o.sub && <span className="block text-xs text-ink-500 [overflow-wrap:anywhere]">{o.sub}</span>}
                      </span>
                      <span aria-hidden className="shrink-0 text-ink-400">›</span>
                    </button>
                  </li>
                ))}
              </ul>
              {shown.length > visible.length && (
                <button type="button" onClick={() => setLimit((l) => l + STEP)} className="w-full cursor-pointer border-t border-stone-100 py-2.5 text-sm font-semibold text-brand-700 hover:bg-stone-50">
                  Show {Math.min(STEP, shown.length - visible.length)} more · {shown.length - visible.length} not shown
                </button>
              )}
            </div>
          )}
          {chosen && <button type="button" onClick={() => { setChanging(false); setQ(""); }} className="cursor-pointer text-sm font-semibold text-ink-600 underline">Keep {chosen.label}</button>}
        </>
      )}
    </div>
  );
}
