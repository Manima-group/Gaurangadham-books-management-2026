import assert from "node:assert/strict";
import ExcelJS from "exceljs";
import { checkRows, currentBooksWorkbook, nameScore, readBookFile, type Existing } from "../src/lib/book-import";

const existing: Existing[] = [
  { id: 1, sku: "KT-TE", title: "KRISHNA (T)", language: "Telugu", pricePaise: 35000, size: "big" },
  { id: 2, sku: "K-EN", title: "KRISHNA (E)", language: "English", pricePaise: 35000, size: "big" },
  { id: 3, sku: "RT", title: "RAMAYAN (T)", language: "Telugu", pricePaise: 35000, size: "big" },
  { id: 4, sku: "MT", title: "MAHABHAARAT (T)", language: "Telugu", pricePaise: 60000, size: "big" },
  { id: 5, sku: "BGT", title: "Bhagavad Gita As It Is BG (T)", language: "Telugu", pricePaise: 32000, size: "big" },
  { id: 6, sku: "BGPT", title: "BG POCKET (T)", language: "Telugu", pricePaise: 25000, size: "small" },
  { id: 7, sku: "SBT", title: "SRIMAD BHAGAVATHAM SET TELUGU", language: "Telugu", pricePaise: 850000, size: "big" },
];
const base = { price: "300", size: "Big" };
const one = (row: Record<string, string>) => checkRows([{ row: 2, ...base, ...row }], existing)[0];

// Fuzzy names: same book written differently scores high, different books low.
assert.ok(nameScore("Ramayana / రామాయణం", "RAMAYAN (T)") >= 0.99);
assert.ok(nameScore("Mahabharata", "MAHABHAARAT (T)") >= 0.99);
assert.ok(nameScore("RAMAYANA TELUGU", "RAMAYAN (T)") >= 0.99);
assert.ok(nameScore("Bhagavad Gita As It Is / భగవద్గీత యథాతథం", "Bhagavad Gita As It Is BG (T)") >= 0.99);
assert.ok(nameScore("Srimad Bhagavatam Set", "SRIMAD BHAGAVATHAM SET TELUGU") >= 0.99);
assert.ok(nameScore("Srimad Bhagavatham Canto 1", "SRIMAD BHAGAVATHAM SET TELUGU") < 0.5);
assert.ok(nameScore("Krishna", "RAMAYAN (T)") === 0);

// A renamed book without code must be chosen, never silently added; the best guess is first.
let r = one({ title: "Krishna / కృష్ణ", language: "Telugu" });
assert.equal(r.action, "choose");
assert.equal(r.suggestions?.[0].id, 1);
assert.ok(r.sameLanguage!.every((b) => b.language === "Telugu"));

// Bhagavad Gita: the full BG is suggested ahead of the pocket one.
r = one({ title: "Bhagavad Gita As It Is / భగవద్గీత యథాతథం", language: "Telugu" });
assert.equal(r.suggestions?.[0].id, 5);

// Picking a book updates it, keeps its code, and shows the old name and price.
r = one({ title: "Krishna / కృష్ణ", language: "Telugu", pick: "1" });
assert.equal(r.action, "update");
assert.equal(r.sku, "KT-TE");
assert.equal(r.oldTitle, "KRISHNA (T)");
assert.equal(r.oldPricePaise, 35000);

// Picking "new" adds it.
r = one({ title: "Krishna / కృష్ణ", language: "Telugu", pick: "new" });
assert.equal(r.action, "new");

// A picked book that no longer exists is a problem.
r = one({ title: "Krishna / కృష్ణ", language: "Telugu", pick: "999" });
assert.equal(r.action, "error");

// Two rows updating the same book are refused on the server too.
const two = checkRows([{ row: 2, ...base, title: "Krishna / కృష్ణ", language: "Telugu", pick: "1" }, { row: 3, ...base, title: "Krishna", language: "Telugu", pick: "1" }], existing);
assert.equal(two[1].action, "error");

// A really new book is just new (no question asked).
r = one({ title: "Srimad Bhagavatham Canto 1 / శ్రీమద్భాగవతం ప్రథమ స్కంధం", language: "Telugu" });
assert.equal(r.action, "new");

// Book Code and exact name still match directly.
assert.equal(one({ title: "Anything", language: "Telugu", sku: "kt-te" }).bookId, 1);
assert.equal(one({ title: "krishna (e)", language: "English" }).bookId, 2);

void (async () => {
// "Download books for editing" round-trips: every row comes back as an update of the same book.
const full = existing.map((b) => ({ ...b, coverUrl: null }));
const buf = await currentBooksWorkbook(full);
const wb = new ExcelJS.Workbook();
await wb.xlsx.load(buf as unknown as ArrayBuffer);
const ws = wb.getWorksheet("Books")!;
assert.notEqual(ws.getCell("D2").protection?.locked, false, "codes of existing books are locked");
assert.equal(ws.getCell("A2").protection?.locked, false, "names can be edited");
assert.equal(ws.getCell(`D${existing.length + 2}`).protection?.locked, false, "new rows can get a code");
const raw = await readBookFile("books.xlsx", buf);
const back = checkRows(raw, existing);
assert.equal(back.length, existing.length);
assert.ok(back.every((x) => x.action === "update"), JSON.stringify(back.filter((x) => x.action !== "update")));
assert.ok(back.every((x) => x.oldPricePaise === x.pricePaise), "prices unchanged");

console.log("book-import ok");
})().catch((e) => { console.error(e); process.exit(1); });
