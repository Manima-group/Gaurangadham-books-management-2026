import assert from "node:assert/strict";
import { qrJoinAccess } from "../src/lib/qr-access";

const now = new Date("2026-12-09T10:00:00Z");
const off = qrJoinAccess(false, now);
assert.equal(off.approvalStatus, "approved");
assert.equal(off.canDistributeBooks, true);
assert.equal(off.reviewedAt, now);
const on = qrJoinAccess(true, now);
assert.equal(on.approvalStatus, "pending");
assert.equal(on.canDistributeBooks, false);
assert.equal(on.reviewedAt, null);
assert.ok(!("canViewDhamSales" in off), "Dham Sales View is never given automatically");
console.log("qr-access: 5 checks pass");
