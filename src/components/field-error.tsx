"use client";

import { useEffect, useRef, useState } from "react";

/**
 * A field's error from the last save. Hides as soon as the person edits that field
 * (so "Already registered" doesn't stay after the number is changed), and shows again
 * if the next save still fails.
 */
export function FieldError({ text }: { text: string }) {
  const ref = useRef<HTMLParagraphElement>(null);
  const [hidden, setHidden] = useState(false);
  useEffect(() => {
    setHidden(false);
    const box = ref.current?.parentElement;
    const form = ref.current?.closest("form");
    if (!box) return;
    const hide = () => setHidden(true);
    const show = () => setHidden(false);
    box.addEventListener("input", hide);
    box.addEventListener("change", hide);
    form?.addEventListener("submit", show);
    return () => {
      box.removeEventListener("input", hide);
      box.removeEventListener("change", hide);
      form?.removeEventListener("submit", show);
    };
  }, [text]);
  return (
    <p ref={ref} hidden={hidden} className="text-sm font-medium text-red-700" data-testid="field-error">
      {text}
    </p>
  );
}
