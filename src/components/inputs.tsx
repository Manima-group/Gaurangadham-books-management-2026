"use client";

import { useEffect, useRef, useState, type InputHTMLAttributes } from "react";
import { cleanMobileInput, mobileHint, emailLooksValid } from "@/lib/validate";

type Base = Omit<InputHTMLAttributes<HTMLInputElement>, "type">;

/** Clears local hint state when the parent form is reset (ActionForm resets on success). */
function useFormReset(ref: React.RefObject<HTMLInputElement | null>, onReset: () => void) {
  useEffect(() => {
    const form = ref.current?.form;
    if (!form) return;
    const h = () => onReset();
    form.addEventListener("reset", h);
    return () => form.removeEventListener("reset", h);
  }, [ref, onReset]);
}

/** Password box with an eye button to show / hide what was typed. */
export function PasswordInput({ className = "field-input", ...rest }: Base) {
  const [show, setShow] = useState(false);
  return (
    <div className="relative">
      <input {...rest} type={show ? "text" : "password"} className={`${className} pr-12`} />
      <button
        type="button"
        onClick={() => setShow((v) => !v)}
        aria-label={show ? "Hide password" : "Show password"}
        aria-pressed={show}
        title={show ? "Hide password" : "Show password"}
        className="absolute inset-y-0 right-0 flex w-12 items-center justify-center rounded-r-xl text-ink-500 hover:text-ink-900 focus-visible:outline focus-visible:outline-2 focus-visible:outline-brand-500"
        data-testid="pw-eye"
      >
        {show ? (
          <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
            <path d="M17.94 17.94A10.07 10.07 0 0 1 12 20c-7 0-11-8-11-8a18.45 18.45 0 0 1 5.06-5.94" />
            <path d="M9.9 4.24A9.12 9.12 0 0 1 12 4c7 0 11 8 11 8a18.5 18.5 0 0 1-2.16 3.19" />
            <path d="M14.12 14.12a3 3 0 1 1-4.24-4.24" />
            <line x1="1" y1="1" x2="23" y2="23" />
          </svg>
        ) : (
          <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
            <path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z" />
            <circle cx="12" cy="12" r="3" />
          </svg>
        )}
      </button>
    </div>
  );
}

/**
 * Indian mobile number: digits only, +91 / 0 removed, at most 10 digits, live hint.
 * The server checks again — this only helps people type it right.
 */
export function MobileInput({ className = "field-input", defaultValue, ...rest }: Base) {
  const ref = useRef<HTMLInputElement>(null);
  const [val, setVal] = useState(String(defaultValue ?? ""));
  const reset = useRef(() => setVal(String(defaultValue ?? ""))).current;
  useFormReset(ref, reset);
  const hint = mobileHint(val);
  return (
    <div>
      <input
        {...rest}
        ref={ref}
        type="tel"
        inputMode="numeric"
        autoComplete={rest.autoComplete ?? "tel-national"}
        defaultValue={defaultValue}
        onInput={(e) => {
          const clean = cleanMobileInput(e.currentTarget.value);
          if (clean !== e.currentTarget.value) e.currentTarget.value = clean;
          setVal(clean);
        }}
        aria-invalid={hint.tone === "bad" || undefined}
        className={className}
      />
      {hint.text && (
        <p className={`mt-1 text-xs ${hint.tone === "bad" ? "font-medium text-red-700" : hint.tone === "ok" ? "text-emerald-700" : "text-ink-500"}`} data-testid="mobile-hint" aria-live="polite">
          {hint.text}
        </p>
      )}
    </div>
  );
}

/** Email box that says "not valid" when you leave it, if it is filled wrongly. Empty is fine (it is optional everywhere). */
export function EmailInput({ className = "field-input", ...rest }: Base) {
  const ref = useRef<HTMLInputElement>(null);
  const [bad, setBad] = useState(false);
  const reset = useRef(() => setBad(false)).current;
  useFormReset(ref, reset);
  return (
    <div>
      <input
        {...rest}
        ref={ref}
        type="email"
        inputMode="email"
        autoCapitalize="none"
        spellCheck={false}
        onBlur={(e) => setBad(!emailLooksValid(e.currentTarget.value))}
        onInput={(e) => bad && setBad(!emailLooksValid(e.currentTarget.value))}
        aria-invalid={bad || undefined}
        className={className}
      />
      {bad && <p className="mt-1 text-xs font-medium text-red-700" data-testid="email-hint" aria-live="polite">This email does not look right — e.g. name@gmail.com</p>}
    </div>
  );
}

/** Live "passwords match" line under a confirm box. Watches two inputs by id. */
export function PasswordMatch({ a, b }: { a: string; b: string }) {
  const [state, setState] = useState<"" | "ok" | "bad">("");
  useEffect(() => {
    const x = document.getElementById(a) as HTMLInputElement | null;
    const y = document.getElementById(b) as HTMLInputElement | null;
    if (!x || !y) return;
    const check = () => setState(!y.value ? "" : x.value === y.value ? "ok" : "bad");
    x.addEventListener("input", check);
    y.addEventListener("input", check);
    const form = y.form;
    const clear = () => setState("");
    form?.addEventListener("reset", clear);
    return () => {
      x.removeEventListener("input", check);
      y.removeEventListener("input", check);
      form?.removeEventListener("reset", clear);
    };
  }, [a, b]);
  if (!state) return null;
  return (
    <p className={`text-xs font-medium ${state === "ok" ? "text-emerald-700" : "text-red-700"}`} data-testid="pw-match" aria-live="polite">
      {state === "ok" ? "✓ Both passwords are the same" : "The two passwords are not the same yet"}
    </p>
  );
}
