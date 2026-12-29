import { test } from "node:test";
import assert from "node:assert/strict";
import {
  EMPTY_AUTOFILL_RICH,
  mergeAutofillFields,
} from "../lib/autofill-merge";

// Admin Add business smart fill (2026-12-29): same extraction as the
// reader signup, blank-only merge so Chad's typed values always win.

const slugify = (name: string) =>
  name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");

const BLANK_FORM = {
  businessName: "",
  description: "",
  category: "",
  logoUrl: "",
  phone: "",
};

test("fills blanks across form and rich fields, derives slug", () => {
  const r = mergeAutofillFields(BLANK_FORM, { ...EMPTY_AUTOFILL_RICH }, {
    businessName: "Example Bakery",
    description: "Fresh bread daily.",
    category: "food-drink",
    logoUrl: "https://example.com/logo.png",
    publicPhone: "217-555-0100",
    aboutLong: "A long story.",
    hours: "Monday: 9 AM - 5 PM",
    address: "1 Main St, Decatur, IL 62521",
    facebookUrl: "https://facebook.com/examplebakery",
    badges: "family-owned",
    logoSource: "website",
    ctaUrl: "https://examplebakery.com/",
  }, slugify);
  assert.equal(r.form.businessName, "Example Bakery");
  assert.equal(r.form.phone, "217-555-0100");
  assert.equal(r.rich.publicPhone, "217-555-0100");
  assert.equal(r.rich.slug, "example-bakery");
  assert.equal(r.rich.hours, "Monday: 9 AM - 5 PM");
  assert.ok(r.filled.includes("business name"));
  assert.ok(r.filled.includes("logo"));
  assert.equal(r.kept.length, 0);
});

test("never overwrites typed values, reports them as kept", () => {
  const r = mergeAutofillFields(
    { ...BLANK_FORM, businessName: "Typed Name", description: "Typed copy.", phone: "217-555-9999" },
    { ...EMPTY_AUTOFILL_RICH, slug: "typed-slug", hours: "Tuesday: 10 AM - 4 PM" },
    {
      businessName: "Site Name",
      description: "Site copy.",
      publicPhone: "217-555-0100",
      hours: "Monday: 9 AM - 5 PM",
      category: "food-drink",
    },
    slugify
  );
  assert.equal(r.form.businessName, "Typed Name");
  assert.equal(r.form.description, "Typed copy.");
  assert.equal(r.form.phone, "217-555-9999");
  assert.equal(r.rich.slug, "typed-slug");
  assert.equal(r.rich.hours, "Tuesday: 10 AM - 4 PM");
  assert.equal(r.form.category, "food-drink");
  assert.ok(r.kept.includes("business name"));
  assert.ok(r.kept.includes("hours"));
});

test("empty or missing fields fill nothing and invent nothing", () => {
  const r = mergeAutofillFields(BLANK_FORM, { ...EMPTY_AUTOFILL_RICH }, {
    businessName: "  ",
    description: "",
  }, slugify);
  assert.deepEqual(r.form, BLANK_FORM);
  assert.deepEqual(r.rich, EMPTY_AUTOFILL_RICH);
  assert.equal(r.filled.length, 0);
});

test("description is capped at 300 for the form", () => {
  const r = mergeAutofillFields(BLANK_FORM, { ...EMPTY_AUTOFILL_RICH }, {
    description: "x".repeat(400),
  }, slugify);
  assert.equal(r.form.description.length, 300);
});
