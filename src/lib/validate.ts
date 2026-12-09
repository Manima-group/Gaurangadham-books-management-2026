/** Shared input rules used on screen (client) and in tests. The server keeps its own checks. */

/**
 * What the mobile box keeps while typing: digits only, at most 10.
 * "+91" typed at the start is dropped; a pasted 12-digit 91… or 11-digit 0… number loses that prefix.
 * (A real number that starts with 91 is never cut.)
 */
export function cleanMobileInput(raw: string): string {
  let t = raw.trim();
  if (t.startsWith("+")) {
    const digits = t.slice(1).replace(/\D/g, "");
    if (digits.startsWith("91")) t = digits.slice(2); // +91 typed: drop it
    else if ("91".startsWith(digits)) return "+" + digits; // still typing "+9"
    else t = digits;
  }
  let d = t.replace(/\D/g, "");
  if (d.length === 12 && d.startsWith("91")) d = d.slice(2);
  else if (d.length === 11 && d.startsWith("0")) d = d.slice(1);
  return d.slice(0, 10);
}

/** Live hint under the mobile box. */
export function mobileHint(v: string): { text: string; tone: "info" | "ok" | "bad" } {
  if (!v) return { text: "", tone: "info" };
  if (v.startsWith("+")) return { text: "No need for +91 — just the 10 digits.", tone: "info" };
  if (!/^[6-9]/.test(v)) return { text: "Indian mobile numbers start with 6, 7, 8 or 9.", tone: "bad" };
  if (v.length < 10) return { text: `${v.length}/10 digits`, tone: "info" };
  return { text: "✓ 10 digits", tone: "ok" };
}

/** Same simple rule the browser uses: something@something.something, no spaces. Empty counts as fine (optional). */
export function emailLooksValid(v: string): boolean {
  const s = v.trim();
  return !s || /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(s);
}
