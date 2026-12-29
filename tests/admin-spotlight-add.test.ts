import { test } from "node:test";
import assert from "node:assert/strict";
import { validateCommunityListingInput } from "../lib/community-listing-input";

// Admin Add business + reader signup share this validation
// (lib/community-listing.ts). DB writes are covered by the preview
// build and Chad's first real add; these pin the input rules.

const VALID = {
  businessName: "  Example Bakery ",
  contactName: "Pat Example",
  email: " Pat@Example.com ",
  website: "examplebakery.com",
  description: "Fresh bread daily.",
  category: "food-drink",
};

test("valid input normalizes name, email, website, defaults", () => {
  const r = validateCommunityListingInput({ ...VALID });
  assert.ok("input" in r);
  if (!("input" in r)) return;
  assert.equal(r.input.businessName, "Example Bakery");
  assert.equal(r.input.email, "pat@example.com");
  assert.equal(r.input.website, "https://examplebakery.com");
  assert.equal(r.input.category, "food-drink");
  assert.equal(r.input.ctaLabel, "Visit Website");
  assert.equal(r.input.logoUrl, null);
  assert.equal(r.input.phone, null);
  assert.equal(r.input.status, null);
});

test("business, contact, and valid email are required", () => {
  for (const patch of [
    { businessName: "" },
    { contactName: "  " },
    { email: "" },
    { email: "not-an-email" },
  ]) {
    const r = validateCommunityListingInput({ ...VALID, ...patch });
    assert.ok("error" in r, JSON.stringify(patch));
  }
});

test("website and description are required, description capped at 300", () => {
  assert.ok("error" in validateCommunityListingInput({ ...VALID, website: "" }));
  assert.ok("error" in validateCommunityListingInput({ ...VALID, description: "" }));
  assert.ok(
    "error" in validateCommunityListingInput({ ...VALID, description: "x".repeat(301) })
  );
  assert.ok(
    "input" in validateCommunityListingInput({ ...VALID, description: "x".repeat(300) })
  );
});

test("unknown category stores null instead of failing the add", () => {
  const r = validateCommunityListingInput({ ...VALID, category: "made-up" });
  assert.ok("input" in r);
  if ("input" in r) assert.equal(r.input.category, null);
});

test("logo must be an http(s) link, anything else drops to null", () => {
  const good = validateCommunityListingInput({
    ...VALID,
    logoUrl: "https://example.com/logo.png",
  });
  assert.ok("input" in good);
  if ("input" in good) assert.equal(good.input.logoUrl, "https://example.com/logo.png");
  const bad = validateCommunityListingInput({ ...VALID, logoUrl: "javascript:alert(1)" });
  assert.ok("input" in bad);
  if ("input" in bad) assert.equal(bad.input.logoUrl, null);
});

test("admin status accepts active/pending and rejects anything else", () => {
  for (const status of ["active", "pending"]) {
    const r = validateCommunityListingInput({ ...VALID, status });
    assert.ok("input" in r);
    if ("input" in r) assert.equal(r.input.status, status);
  }
  assert.ok("error" in validateCommunityListingInput({ ...VALID, status: "approved" }));
  assert.ok("error" in validateCommunityListingInput({ ...VALID, status: "expired" }));
});

test("custom button label and phone pass through trimmed", () => {
  const r = validateCommunityListingInput({
    ...VALID,
    ctaLabel: " Order Ahead ",
    phone: " 217-555-0100 ",
  });
  assert.ok("input" in r);
  if (!("input" in r)) return;
  assert.equal(r.input.ctaLabel, "Order Ahead");
  assert.equal(r.input.phone, "217-555-0100");
});
