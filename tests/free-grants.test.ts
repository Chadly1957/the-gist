import { test } from "node:test";
import assert from "node:assert/strict";
import { classifyGrant, decideToggle } from "../lib/free-grants";

const freeRow = { id: "free1", status: "active", monthlyAmountCents: 0, stripeSubscriptionId: null, stripeSessionId: null };
const paidRow = { id: "paid1", status: "active", monthlyAmountCents: 4000, stripeSubscriptionId: "sub_x", stripeSessionId: null };
const pkgRow = { id: "pkg1", status: "active", monthlyAmountCents: 0, stripeSubscriptionId: null, stripeSessionId: null };

test("classify: none, free, paid, package", () => {
  assert.equal(classifyGrant(null, []), "none");
  assert.equal(classifyGrant({ ...freeRow, status: "cancelled" }, []), "none");
  assert.equal(classifyGrant(freeRow, []), "free");
  assert.equal(classifyGrant(paidRow, []), "paid");
  assert.equal(classifyGrant(pkgRow, ["pkg1"]), "package");
});

test("toggle on with nothing live creates", () => {
  assert.deepEqual(
    decideToggle({ kind: "starred", on: true, row: null, packageSubscriptionIds: [], starredTaken: 2, starredMax: 5 }),
    { action: "create" }
  );
  assert.deepEqual(
    decideToggle({ kind: "premium", on: true, row: null, packageSubscriptionIds: [], starredTaken: 5, starredMax: 5 }),
    { action: "create" }
  );
});

test("starred cap blocks at 5, premium has no cap", () => {
  const d = decideToggle({ kind: "starred", on: true, row: null, packageSubscriptionIds: [], starredTaken: 5, starredMax: 5 });
  assert.equal(d.action, "blocked");
  if (d.action === "blocked") assert.match(d.reason, /full \(5 of 5/);
});

test("double-toggle is idempotent", () => {
  assert.equal(decideToggle({ kind: "starred", on: true, row: freeRow, packageSubscriptionIds: [], starredTaken: 1, starredMax: 5 }).action, "noop");
  assert.equal(decideToggle({ kind: "starred", on: false, row: null, packageSubscriptionIds: [], starredTaken: 0, starredMax: 5 }).action, "noop");
});

test("toggle off cancels only the free row", () => {
  assert.deepEqual(
    decideToggle({ kind: "premium", on: false, row: freeRow, packageSubscriptionIds: [], starredTaken: 0, starredMax: 5 }),
    { action: "cancel", rowId: "free1" }
  );
});

test("paid rows are never granted over or cancelled by the toggle", () => {
  assert.equal(decideToggle({ kind: "starred", on: true, row: paidRow, packageSubscriptionIds: [], starredTaken: 1, starredMax: 5 }).action, "blocked");
  assert.equal(decideToggle({ kind: "starred", on: false, row: paidRow, packageSubscriptionIds: [], starredTaken: 1, starredMax: 5 }).action, "blocked");
});

test("package rows are never granted over or cancelled by the toggle", () => {
  assert.equal(decideToggle({ kind: "premium", on: true, row: pkgRow, packageSubscriptionIds: ["pkg1"], starredTaken: 0, starredMax: 5 }).action, "blocked");
  assert.equal(decideToggle({ kind: "premium", on: false, row: pkgRow, packageSubscriptionIds: ["pkg1"], starredTaken: 0, starredMax: 5 }).action, "blocked");
});
