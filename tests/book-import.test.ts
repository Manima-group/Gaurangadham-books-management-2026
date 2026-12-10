import assert from "node:assert/strict";
import { checkRows, type Existing } from "../src/lib/book-import";

const existing: Existing[] = [
  { id: 1, sku: "KT-TE", title: "KRISHNA (T)", language: "Telugu", pricePaise: 35000, size: "big" },
  { id: 2, sku: "K-EN", title: "KRISHNA (E)", language: "English", pricePaise: 35000, size: "big" },
];
const base = { price: "300", size: "Big" };

// Rename by Old Book Name: updates the same book, keeps its code, no duplicate.
let [r] = checkRows([{ row: 2, title: "Krishna / కృష్ణ", language: "Telugu", oldTitle: "krishna (t)", ...base }], existing);
assert.equal(r.action, "update");
assert.equal(r.bookId, 1);
assert.equal(r.sku, "KT-TE");
assert.equal(r.oldTitle, "KRISHNA (T)");
assert.equal(r.oldPricePaise, 35000);

// Old name must be in the same language.
[r] = checkRows([{ row: 2, title: "Krishna", language: "Hindi", oldTitle: "KRISHNA (T)", ...base }], existing);
assert.equal(r.action, "error");
assert.match(r.errors.join(" "), /No book named/);

// A row already renamed (re-import of the same file) still updates and does not complain.
[r] = checkRows([{ row: 2, title: "KRISHNA (E)", language: "English", oldTitle: "Old name gone", ...base }], existing);
assert.equal(r.action, "update");
assert.equal(r.bookId, 2);

// Book Code wins over Old Book Name.
[r] = checkRows([{ row: 2, title: "Krishna", language: "English", sku: "K-EN", oldTitle: "KRISHNA (T)", ...base }], existing);
assert.equal(r.bookId, 2);

// Without Old Book Name a new name is still a new book.
[r] = checkRows([{ row: 2, title: "Srimad Bhagavatham Canto 1", language: "English", price: "650", size: "Big" }], existing);
assert.equal(r.action, "new");
assert.equal(r.oldTitle, undefined);

console.log("book-import ok");
