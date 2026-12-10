import assert from "node:assert/strict";
import { newDevoteeAccess, qrJoinAccess } from "../src/lib/qr-access";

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
// New-devotee defaults (Chakra Sevak setting) apply only once approved
assert.deepEqual(newDevoteeAccess(true, { dhamSales: true, availability: false }), { canViewDhamSales: true, canSeeAvailability: false });
assert.deepEqual(newDevoteeAccess(true, { dhamSales: false, availability: true }), { canViewDhamSales: false, canSeeAvailability: true });
assert.deepEqual(newDevoteeAccess(false, { dhamSales: true, availability: true }), { canViewDhamSales: false, canSeeAvailability: false });
console.log("qr-access: 8 checks pass");
