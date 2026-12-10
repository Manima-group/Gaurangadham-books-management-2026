import assert from "node:assert/strict";
import { accessEnded } from "../src/lib/access";
import { ROLE_LABEL } from "../src/lib/terms";

assert.equal(accessEnded(null, "2026-12-10"), false, "no date = never ends");
assert.equal(accessEnded("2026-12-31", "2026-12-10"), false);
assert.equal(accessEnded("2026-12-10", "2026-12-10"), false, "last day still works");
assert.equal(accessEnded("2026-12-09", "2026-12-10"), true, "day after = ended");
assert.equal(ROLE_LABEL.viewer, "Darshan Sevak");
console.log("access: 5 checks pass");
