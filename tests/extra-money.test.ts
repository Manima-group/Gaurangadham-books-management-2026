import assert from "node:assert/strict";
import { extraShort, extraHint } from "../src/lib/extra-math";

assert.deepEqual(extraShort(65000, 100000), { extra: 35000, short: 0 });
assert.deepEqual(extraShort(65000, 50000), { extra: 0, short: 15000 });
assert.deepEqual(extraShort(65000, 65000), { extra: 0, short: 0 });
assert.match(extraHint(65000, 100000)!.text, /₹350 more than the book value/);
assert.equal(extraHint(65000, 100000)!.tone, "extra");
assert.equal(extraHint(65000, 60000)!.tone, "short");
assert.equal(extraHint(65000, 65000), null);
assert.equal(extraHint(65000, null), null);
console.log("extra-money: 8 checks pass");
