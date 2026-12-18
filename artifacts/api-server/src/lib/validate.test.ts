import { test } from "node:test";
import assert from "node:assert/strict";
import { isEmail, trimTrailingSlashes } from "./validate";

test("isEmail accepts ordinary addresses", () => {
  for (const e of ["a@b.co", "user@example.com", "first.last@sub.example.co.ke"]) assert.equal(isEmail(e), true, e);
});

test("isEmail rejects malformed addresses", () => {
  for (const e of ["", "bad@", "@b.com", "x y@z.com", "a@@b.com", "a@b", "a@b.", "a@.com"]) assert.equal(isEmail(e), false, e);
});

test("isEmail stays fast on hostile input", () => {
  const t0 = performance.now();
  isEmail("a@" + "a.".repeat(100_000) + "!");
  assert.ok(performance.now() - t0 < 200);
});

test("trimTrailingSlashes removes only trailing slashes", () => {
  assert.equal(trimTrailingSlashes("https://x.test///"), "https://x.test");
  assert.equal(trimTrailingSlashes("https://x.test/path"), "https://x.test/path");
  assert.equal(trimTrailingSlashes("///"), "");
  assert.equal(trimTrailingSlashes(""), "");
});
