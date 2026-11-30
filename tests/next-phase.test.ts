import assert from "node:assert/strict";
import { rankSankalp, points } from "../src/lib/sankalp-math";
import { canAuthorEdit } from "../src/lib/report-edit";
let n = 0; const t = (name: string, f: () => void) => { f(); n++; console.log("PASS", name); };
t("points: big = 2, small = 1", () => assert.equal(points(3, 4), 10));
t("rank by %, ties by points then big", () => {
  const r = rankSankalp([
    { dhamId: 1, name: "A", bigTarget: 10, smallTarget: 20, big: 5, small: 10 },   // 20/40 = 50%
    { dhamId: 2, name: "B", bigTarget: 5, smallTarget: 10, big: 5, small: 10 },    // 20/20 = 100%
    { dhamId: 3, name: "C", bigTarget: null, smallTarget: null, big: 9, small: 0 }, // no sankalp
  ]);
  assert.deepEqual(r.map((x) => [x.name, x.rank, x.pct]), [["B", 1, 100], ["A", 2, 50], ["C", null, null]]);
  assert.deepEqual(r[0].badges, ["leader", "purna"]);
  assert.deepEqual(r[2].badges, ["bigbooks"]);
});
t("edit window OFF: until next day", () => {
  assert.ok(canAuthorEdit({ reportDate: "2026-11-30", today: "2026-12-01", sevakChecks: false, dayClosed: true }));
  assert.ok(!canAuthorEdit({ reportDate: "2026-11-30", today: "2026-12-02", sevakChecks: false, dayClosed: false }));
});
t("edit window ON: until Day Closing", () => {
  assert.ok(canAuthorEdit({ reportDate: "2026-11-25", today: "2026-11-30", sevakChecks: true, dayClosed: false }));
  assert.ok(!canAuthorEdit({ reportDate: "2026-11-30", today: "2026-11-30", sevakChecks: true, dayClosed: true }));
});
console.log(`${n}/${n} next-phase unit tests passed`);
