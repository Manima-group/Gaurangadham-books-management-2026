import assert from "node:assert/strict";
import { roleChangeBlock } from "../src/lib/role-change";

const none = { books: 0, moneyPaise: 0, openTransfers: 0 };
const busy = { books: 12, moneyPaise: 200000, openTransfers: 1 };
assert.equal(roleChangeBlock("Govinda", "devotee", "manager", busy), null, "devotee → Sector Sevak keeps book access");
assert.equal(roleChangeBlock("Govinda", "manager", "devotee", busy), null, "Sector Sevak → devotee keeps book access");
assert.equal(roleChangeBlock("Govinda", "devotee", "admin", none), null, "nothing in hand → allowed");
assert.equal(roleChangeBlock("Govinda", "devotee", "devotee", busy), null, "no change");
assert.equal(roleChangeBlock("Govinda", "admin", "viewer", busy), null, "Chakra Sevak never holds books");
const b = roleChangeBlock("Govinda", "devotee", "viewer", busy)!;
assert.match(b.title, /12 books in hand/);
assert.match(b.title, /₹2,000 not yet handed over/);
assert.match(b.title, /1 open book transfer/);
assert.ok(roleChangeBlock("Gopal", "manager", "contact", { books: 1, moneyPaise: 0, openTransfers: 0 })!.title.includes("1 book in hand"));
assert.ok(roleChangeBlock("Gopal", "devotee", "admin", { books: 0, moneyPaise: 5000, openTransfers: 0 }));
console.log("role-change: 10 checks pass");
