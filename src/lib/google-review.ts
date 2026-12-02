/**
 * Optional public Google review link for Manima AI-Tech Solutions (GOOGLE_REVIEW_URL, server env).
 * Only a plain https link on an official Google host is accepted; anything else hides the button.
 * Internal app feedback is never sent to Google — this is only a link the user may choose to open.
 */
const GOOGLE_REVIEW_HOSTS = new Set(["g.page", "www.google.com", "google.com", "search.google.com", "maps.google.com", "maps.app.goo.gl"]);

export function validReviewUrl(raw: string | undefined | null): string | null {
  const s = (raw ?? "").trim();
  if (!s || s.length > 500) return null;
  let u: URL;
  try { u = new URL(s); } catch { return null; }
  if (u.protocol !== "https:" || u.username || u.password || u.port) return null;
  if (!GOOGLE_REVIEW_HOSTS.has(u.hostname.toLowerCase())) return null;
  if (u.hostname === "g.page" && !/^\/r\/[A-Za-z0-9_-]+\/review\/?$/.test(u.pathname)) return null;
  return u.toString();
}

/** Server side: the configured link, or null when unset/invalid. */
export const googleReviewUrl = () => validReviewUrl(process.env.GOOGLE_REVIEW_URL);
