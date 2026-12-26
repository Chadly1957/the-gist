import { test } from "node:test";
import assert from "node:assert/strict";
import {
  fullMonthsRemaining,
  prorateCreditCents,
  remainingDays,
  plusPriceCents,
  plusMembershipIsActive,
  nextPlusDrop,
  inPlusDrop,
  plusRollName,
} from "../lib/plus";

const NOW = new Date(2026, 11, 22, 12, 0, 0); // Dec 22, 2026

test("prorate: 11 full months remaining is $13.75", () => {
  const until = new Date(2027, 10, 30); // Nov 30, 2027, 11+ months out
  assert.equal(fullMonthsRemaining(until, NOW), 11);
  assert.equal(prorateCreditCents(until, NOW), 1375);
});

test("prorate: 10 full months remaining is $12.50", () => {
  const until = new Date(2027, 10, 6); // Nov 6, 2027
  assert.equal(fullMonthsRemaining(until, NOW), 10);
  assert.equal(prorateCreditCents(until, NOW), 1250);
});

test("prorate: 1 full month, and under a month is zero", () => {
  assert.equal(prorateCreditCents(new Date(2027, 0, 25), NOW), 125);
  assert.equal(prorateCreditCents(new Date(2027, 0, 10), NOW), 0);
  assert.equal(prorateCreditCents(new Date(2026, 11, 20), NOW), 0);
  assert.equal(prorateCreditCents(null, NOW), 0);
});

test("prorate: capped at 12 months of credit", () => {
  assert.equal(prorateCreditCents(new Date(2029, 0, 1), NOW), 1500);
});

test("remaining days rounds up and floors at zero", () => {
  assert.equal(remainingDays(new Date(2026, 11, 23, 12), NOW), 1);
  assert.equal(remainingDays(new Date(2026, 11, 22, 13), NOW), 1);
  assert.equal(remainingDays(new Date(2026, 11, 1), NOW), 0);
  assert.equal(remainingDays(null, NOW), 0);
});

test("prices: standard and lifer, monthly and annual", () => {
  assert.equal(plusPriceCents("monthly", false), 1000);
  assert.equal(plusPriceCents("annual", false), 9900);
  assert.equal(plusPriceCents("monthly", true), 800);
  assert.equal(plusPriceCents("annual", true), 7500);
});

test("active: paid period governs, canceled keeps paid time", () => {
  const future = new Date(2027, 0, 22);
  const past = new Date(2026, 11, 1);
  assert.equal(plusMembershipIsActive({ subscriptionStatus: "active", currentPeriodEnd: future }, NOW), true);
  assert.equal(plusMembershipIsActive({ subscriptionStatus: "canceled", currentPeriodEnd: future }, NOW), true);
  assert.equal(plusMembershipIsActive({ subscriptionStatus: "canceled", currentPeriodEnd: past }, NOW), false);
  assert.equal(plusMembershipIsActive({ subscriptionStatus: "past_due", currentPeriodEnd: future }, NOW), true);
  assert.equal(plusMembershipIsActive({ subscriptionStatus: "past_due", currentPeriodEnd: past }, NOW), false);
  assert.equal(plusMembershipIsActive({ subscriptionStatus: null, currentPeriodEnd: null }, NOW), false);
});

test("next drop: January joiner makes March, March 16 joiner waits for June", () => {
  assert.deepEqual(nextPlusDrop(new Date(2027, 0, 10)), { year: 2027, month: 3, label: "March 2027" });
  assert.deepEqual(nextPlusDrop(new Date(2027, 2, 15)), { year: 2027, month: 3, label: "March 2027" });
  assert.deepEqual(nextPlusDrop(new Date(2027, 2, 16)), { year: 2027, month: 6, label: "June 2027" });
  assert.deepEqual(nextPlusDrop(new Date(2027, 11, 20)), { year: 2028, month: 3, label: "March 2028" });
});

test("drop eligibility cutoff is the 15th", () => {
  assert.equal(inPlusDrop(new Date(2027, 2, 15, 20), 2027, 3), true);
  assert.equal(inPlusDrop(new Date(2027, 2, 16, 1), 2027, 3), false);
  assert.equal(inPlusDrop(new Date(2027, 0, 5), 2027, 3), true);
});

test("roll name: first name plus last initial, never an email", () => {
  assert.equal(plusRollName("Jane Smith"), "Jane S.");
  assert.equal(plusRollName("Jane"), "Jane");
  assert.equal(plusRollName("  Jane   Mary  Smith "), "Jane S.");
  assert.equal(plusRollName("jane@example.com"), null);
  assert.equal(plusRollName(""), null);
  assert.equal(plusRollName(null), null);
});
