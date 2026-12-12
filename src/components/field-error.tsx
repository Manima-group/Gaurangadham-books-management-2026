"use client";

import { useEffect, useRef, useState } from "react";

/**
 * A field's error from the last save. Hides as soon as the person edits that field
 * (so "Already registered" doesn't stay after the number is changed), and shows again
 * if the next save still fails.
 */
export function FieldError({ text, alsoClearOn = [] }: { text: string; alsoClearOn?: string[] }) {
  const ref = useRef<HTMLParagraphElement>(null);
  const [hidden, setHidden] = useState(false);
  useEffect(() => {
    setHidden(false);
    const box = ref.current?.parentElement;
    const form = ref.current?.closest("form");
    if (!box) return;
    const hide = () => setHidden(true);
    const show = () => setHidden(false);
    // Other inputs that make this error out of date (e.g. the first password box for "not the same").
    const others = alsoClearOn.map((id) => document.getElementById(id)).filter((el): el is HTMLElement => !!el);
    for (const el of [box, ...others]) {
      el.addEventListener("input", hide);
      el.addEventListener("change", hide);
    }
    form?.addEventListener("submit", show);
    return () => {
      for (const el of [box, ...others]) {
        el.removeEventListener("input", hide);
        el.removeEventListener("change", hide);
      }
      form?.removeEventListener("submit", show);
    };
  }, [text, alsoClearOn.join(",")]);
  return (
    <p ref={ref} hidden={hidden} className="text-sm font-medium text-red-700" data-testid="field-error">
      {text}
    </p>
  );
}
