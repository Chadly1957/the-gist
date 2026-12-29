import { test } from "node:test";
import assert from "node:assert/strict";
import { parseAmountToCents, parseCustomInvoiceInput } from "../lib/custom-invoice-input";

test("amount parsing is exact cents", () => {
  assert.equal(parseAmountToCents("300"), 30000);
  assert.equal(parseAmountToCents("300.00"), 30000);
  assert.equal(parseAmountToCents("$1,250.50"), 125050);
  assert.equal(parseAmountToCents("0.01"), 1);
  assert.equal(parseAmountToCents(149.99), 14999);
  assert.equal(parseAmountToCents(" 42.5 "), 4250);
});

test("amount parsing rejects junk and over-precision", () => {
  assert.equal(parseAmountToCents(""), null);
  assert.equal(parseAmountToCents("abc"), null);
  assert.equal(parseAmountToCents("-50"), null);
  assert.equal(parseAmountToCents("10.999"), null);
  assert.equal(parseAmountToCents(null), null);
  assert.equal(parseAmountToCents(undefined), null);
  assert.equal(parseAmountToCents(Number.NaN), null);
});

test("valid custom invoice with defaults", () => {
  const r = parseCustomInvoiceInput({ title: "  Expo sponsorship  ", amount: "300" });
  assert.equal(r.ok, true);
  if (r.ok) {
    assert.equal(r.value.title, "Expo sponsorship");
    assert.equal(r.value.amountCents, 30000);
    assert.equal(r.value.details, null);
    assert.equal(r.value.daysUntilDue, 7);
    assert.equal(r.value.idempotencyKey, null);
  }
});

test("valid custom invoice with every field", () => {
  const r = parseCustomInvoiceInput({
    title: "Presenting sponsor, January",
    amount: "$1,250.50",
    details: "16 placements plus a Starred listing.",
    daysUntilDue: "14",
    idempotencyKey: "abc12345-uuid_like",
  });
  assert.equal(r.ok, true);
  if (r.ok) {
    assert.equal(r.value.amountCents, 125050);
    assert.equal(r.value.details, "16 placements plus a Starred listing.");
    assert.equal(r.value.daysUntilDue, 14);
    assert.equal(r.value.idempotencyKey, "abc12345-uuid_like");
  }
});

test("title required and capped", () => {
  assert.equal(parseCustomInvoiceInput({ amount: "10" }).ok, false);
  assert.equal(parseCustomInvoiceInput({ title: "   ", amount: "10" }).ok, false);
  assert.equal(parseCustomInvoiceInput({ title: "x".repeat(201), amount: "10" }).ok, false);
  assert.equal(parseCustomInvoiceInput({ title: "x".repeat(200), amount: "10" }).ok, true);
});

test("amount must be over zero and under the sanity cap", () => {
  assert.equal(parseCustomInvoiceInput({ title: "T", amount: "0" }).ok, false);
  assert.equal(parseCustomInvoiceInput({ title: "T", amount: "0.00" }).ok, false);
  assert.equal(parseCustomInvoiceInput({ title: "T", amount: "100000" }).ok, true);
  assert.equal(parseCustomInvoiceInput({ title: "T", amount: "100000.01" }).ok, false);
});

test("details capped, blank details become null", () => {
  const blank = parseCustomInvoiceInput({ title: "T", amount: "10", details: "  " });
  assert.equal(blank.ok, true);
  if (blank.ok) assert.equal(blank.value.details, null);
  assert.equal(
    parseCustomInvoiceInput({ title: "T", amount: "10", details: "x".repeat(2001) }).ok,
    false
  );
});

test("days to pay bounds", () => {
  assert.equal(parseCustomInvoiceInput({ title: "T", amount: "10", daysUntilDue: 1 }).ok, true);
  assert.equal(parseCustomInvoiceInput({ title: "T", amount: "10", daysUntilDue: 90 }).ok, true);
  assert.equal(parseCustomInvoiceInput({ title: "T", amount: "10", daysUntilDue: 0 }).ok, false);
  assert.equal(parseCustomInvoiceInput({ title: "T", amount: "10", daysUntilDue: 91 }).ok, false);
  assert.equal(parseCustomInvoiceInput({ title: "T", amount: "10", daysUntilDue: 7.5 }).ok, false);
  assert.equal(parseCustomInvoiceInput({ title: "T", amount: "10", daysUntilDue: "soon" }).ok, false);
});

test("idempotency key shape", () => {
  assert.equal(
    parseCustomInvoiceInput({ title: "T", amount: "10", idempotencyKey: "short" }).ok,
    false
  );
  assert.equal(
    parseCustomInvoiceInput({ title: "T", amount: "10", idempotencyKey: "has spaces in it ok" }).ok,
    false
  );
  assert.equal(
    parseCustomInvoiceInput({ title: "T", amount: "10", idempotencyKey: "" }).ok,
    true
  );
});
