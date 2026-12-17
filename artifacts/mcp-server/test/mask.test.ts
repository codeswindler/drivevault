import { test } from "node:test";
import assert from "node:assert/strict";
import { maskEmail, maskId, maskPhone, maskText } from "../src/mask";

test("phones keep only the country code, first digit and last three", () => {
  assert.equal(maskPhone("+254 733 501 229"), "+254 7** *** 229");
  assert.equal(maskPhone("0712534912"), "0** *** 912");
  assert.equal(maskPhone(null), null);
  assert.equal(maskPhone("123"), "***");
});

test("national IDs and emails are masked", () => {
  assert.equal(maskId("29874115"), "****4115");
  assert.equal(maskId("12"), "****");
  assert.equal(maskEmail("amina.hassan@coastlineimports.co.ke"), "a***@coastlineimports.co.ke");
  assert.equal(maskEmail("not-an-email"), "***");
});

test("phone numbers inside free text are masked", () => {
  assert.equal(maskText("Called +254 733 501 229 about arrears"), "Called +254 7** *** 229 about arrears");
  assert.equal(maskText("Posted KES 664,549 to LN-2026-0089"), "Posted KES 664,549 to LN-2026-0089");
});
