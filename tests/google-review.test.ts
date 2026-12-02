import assert from "node:assert/strict";
import { googleReviewUrl, validReviewUrl } from "../src/lib/google-review";

let n = 0;
const t = (name: string, f: () => void) => { f(); n++; console.log("PASS", name); };
const OFFICIAL = "https://g.page/r/CQ6S7dd3B92FECE/review";

t("official g.page review link is accepted unchanged", () => assert.equal(validReviewUrl(OFFICIAL), OFFICIAL));
t("surrounding spaces are trimmed", () => assert.equal(validReviewUrl(`  ${OFFICIAL}\n`), OFFICIAL));
t("other official Google hosts are accepted", () => {
  assert.ok(validReviewUrl("https://search.google.com/local/writereview?placeid=ChIJabc"));
  assert.ok(validReviewUrl("https://maps.app.goo.gl/AbCd123"));
});
t("missing or empty config hides the button", () => {
  for (const v of [undefined, null, "", "   "]) assert.equal(validReviewUrl(v as string | undefined), null);
});
t("non-https is rejected", () => assert.equal(validReviewUrl("http://g.page/r/CQ6S7dd3B92FECE/review"), null));
t("javascript: and data: are rejected", () => {
  assert.equal(validReviewUrl("javascript:alert(1)"), null);
  assert.equal(validReviewUrl("data:text/html,hi"), null);
});
t("look-alike and non-Google hosts are rejected", () => {
  for (const v of ["https://g.page.evil.com/r/X/review", "https://evil.com/?u=https://g.page/r/X/review", "https://google.com.evil.io/review", "https://manima.co.in/review"])
    assert.equal(validReviewUrl(v), null, v);
});
t("credentials or custom port are rejected", () => {
  assert.equal(validReviewUrl("https://user:pw@g.page/r/X/review"), null);
  assert.equal(validReviewUrl("https://g.page:8443/r/X/review"), null);
});
t("g.page must be a /r/<id>/review link", () => assert.equal(validReviewUrl("https://g.page/somebusiness"), null));
t("not a URL is rejected", () => assert.equal(validReviewUrl("g.page/r/X/review"), null));
t("googleReviewUrl reads GOOGLE_REVIEW_URL", () => {
  const old = process.env.GOOGLE_REVIEW_URL;
  process.env.GOOGLE_REVIEW_URL = OFFICIAL; assert.equal(googleReviewUrl(), OFFICIAL);
  process.env.GOOGLE_REVIEW_URL = "https://evil.com/x"; assert.equal(googleReviewUrl(), null);
  delete process.env.GOOGLE_REVIEW_URL; assert.equal(googleReviewUrl(), null);
  if (old !== undefined) process.env.GOOGLE_REVIEW_URL = old;
});
console.log(`${n} passed`);
