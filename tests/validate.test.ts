import assert from "node:assert/strict";
import { cleanMobileInput, mobileHint, emailLooksValid } from "../src/lib/validate";

assert.equal(cleanMobileInput("+91 98765 43210"), "9876543210");
assert.equal(cleanMobileInput("09876543210"), "9876543210");
assert.equal(cleanMobileInput("98765-43210"), "9876543210");
assert.equal(cleanMobileInput("919876543210"), "9876543210", "pasted 12-digit 91 number");
assert.equal(cleanMobileInput("91234567890"), "9123456789", "real 91… number with an extra digit keeps its 91");
assert.equal(cleanMobileInput("+91"), "");
// typed key by key
let v = ""; for (const ch of "+91 98765 43210") v = cleanMobileInput(v + ch);
assert.equal(v, "9876543210", "typing +91 key by key");
assert.equal(cleanMobileInput("+9"), "+9");
assert.equal(mobileHint("+9").tone, "info");
assert.equal(cleanMobileInput("abc"), "");
assert.equal(mobileHint("").text, "");
assert.equal(mobileHint("98765").text, "5/10 digits");
assert.equal(mobileHint("9876543210").tone, "ok");
assert.equal(mobileHint("1234567890").tone, "bad");
assert.equal(emailLooksValid(""), true);
assert.equal(emailLooksValid("ram@gmail.com"), true);
assert.equal(emailLooksValid("ram@gmail"), false);
assert.equal(emailLooksValid("ram gmail.com"), false);
assert.equal(emailLooksValid("ram@@x.com"), false);
console.log("validate: 19 checks pass");
