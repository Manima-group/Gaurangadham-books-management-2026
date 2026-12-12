import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { parsePayload, signatureOk, statusMoves } from "../src/lib/whatsapp-webhook";
import { allParams, DHAM_SLOTS } from "../src/lib/whatsapp-report";

// Signature: only Meta's exact signature on the exact body passes.
const body = '{"a":1}';
const sig = "sha256=" + createHmac("sha256", "s3cret").update(body).digest("hex");
assert.ok(signatureOk(body, sig, "s3cret"), "good signature");
assert.ok(!signatureOk(body + " ", sig, "s3cret"), "changed body");
assert.ok(!signatureOk(body, sig, "other"), "wrong secret");
assert.ok(!signatureOk(body, null, "s3cret"), "no header");
assert.ok(!signatureOk(body, sig, undefined), "no secret set → refuse");
assert.ok(!signatureOk(body, "sha256=abcd", "s3cret"), "short signature");

// Payload: replies + statuses, other phone numbers ignored.
const p = {
  entry: [{ changes: [
    { field: "messages", value: {
      metadata: { phone_number_id: "111" },
      contacts: [{ wa_id: "919666750500", profile: { name: "Srikanth" } }],
      messages: [
        { id: "wamid.A", from: "919666750500", timestamp: "1797072000", type: "text", text: { body: "Hi" } },
        { id: "wamid.B", from: "919666750500", type: "image" },
      ],
      statuses: [
        { id: "wamid.S1", status: "delivered", timestamp: "1797072000" },
        { id: "wamid.S2", status: "failed", errors: [{ code: 131042, title: "Business eligibility payment issue" }] },
        { id: "wamid.S3", status: "deleted" },
      ],
    } },
    { field: "messages", value: { metadata: { phone_number_id: "999" }, messages: [{ id: "wamid.X", from: "1", type: "text", text: { body: "other app" } }] } },
  ] }],
};
const r = parsePayload(p, "111");
assert.equal(r.messages.length, 2);
assert.deepEqual([r.messages[0].from, r.messages[0].name, r.messages[0].body, r.messages[0].kind], ["919666750500", "Srikanth", "Hi", "text"]);
assert.equal(r.messages[1].body, null);
assert.equal(r.messages[0].at.getTime(), 1797072000 * 1000);
assert.deepEqual(r.statuses.map((s) => s.status), ["delivered", "failed"]);
assert.match(r.statuses[1].error!, /131042/);
assert.equal(parsePayload({}, "111").messages.length, 0, "empty body is fine");

// Status never steps back; failed always wins.
assert.ok(statusMoves(null, "sent"));
assert.ok(statusMoves("sent", "delivered"));
assert.ok(statusMoves("delivered", "read"));
assert.ok(!statusMoves("read", "delivered"), "late delivered after read");
assert.ok(statusMoves("read", "failed"));
assert.ok(!statusMoves("failed", "read"));

// Line 6: fewer Dhams than lines → summary, not "-".
const d = (dham: string, books: number) => ({ dham, books, salesPaise: books * 10000 }) as Parameters<typeof allParams>[0][number];
const five = allParams([d("A", 3), d("B", 0), d("C", 1), d("D", 0), d("E", 0)], "2026-12-11", "App");
assert.equal(five.length, 4 + DHAM_SLOTS);
assert.equal(five[4 + 5], "Total: 5 Dhams · 2 with sales");
const two = allParams([d("A", 3), d("B", 0)], "2026-12-11", "App");
assert.equal(two[4 + 2], "Total: 2 Dhams · 1 with sales");
assert.equal(two[4 + 3], "-");
const seven = allParams(["A", "B", "C", "D", "E", "F", "G"].map((n) => d(n, 1)), "2026-12-11", "App");
assert.match(seven[4 + 5], /^Others \(/);
console.log("whatsapp-webhook: all checks pass");
