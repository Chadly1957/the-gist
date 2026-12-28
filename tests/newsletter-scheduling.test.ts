import { test } from "node:test";
import assert from "node:assert/strict";
import {
  centralWallTimeToUtc,
  centralDateString,
  centralWallTimeValue,
  formatCentral,
} from "../lib/schedule-time";
import {
  validateComposePayload,
  canClaimScheduled,
  canModifyScheduled,
  scheduledRecoveryAction,
  sendableRecipients,
  unknownOutcomeCount,
  dedupeSubscribersByEmail,
} from "../lib/newsletter-scheduling";

// --- Timezone: Central wall time -> UTC, DST-safe ---

test("tz: winter Central (CST, UTC-6) 10 AM = 16:00 UTC", () => {
  assert.equal(
    centralWallTimeToUtc("2026-12-29T10:00")?.toISOString(),
    "2026-12-29T16:00:00.000Z"
  );
});

test("tz: summer Central (CDT, UTC-5) 10 AM = 15:00 UTC", () => {
  assert.equal(
    centralWallTimeToUtc("2026-07-15T10:00")?.toISOString(),
    "2026-07-15T15:00:00.000Z"
  );
});

test("tz: spring-forward day uses daylight offset after transition", () => {
  // DST 2026 starts Sun Mar 8, 2 AM -> 3 AM. 10 AM that day is CDT.
  assert.equal(
    centralWallTimeToUtc("2026-03-08T10:00")?.toISOString(),
    "2026-03-08T15:00:00.000Z"
  );
  // Day before is still CST.
  assert.equal(
    centralWallTimeToUtc("2026-03-07T10:00")?.toISOString(),
    "2026-03-07T16:00:00.000Z"
  );
});

test("tz: fall-back day uses standard offset after transition", () => {
  // DST 2026 ends Sun Nov 1. 10 AM that day is CST.
  assert.equal(
    centralWallTimeToUtc("2026-11-01T10:00")?.toISOString(),
    "2026-11-01T16:00:00.000Z"
  );
  assert.equal(
    centralWallTimeToUtc("2026-10-31T10:00")?.toISOString(),
    "2026-10-31T15:00:00.000Z"
  );
});

test("tz: malformed and impossible values are rejected", () => {
  assert.equal(centralWallTimeToUtc(""), null);
  assert.equal(centralWallTimeToUtc("tomorrow 10am"), null);
  assert.equal(centralWallTimeToUtc("2026-13-01T10:00"), null);
  assert.equal(centralWallTimeToUtc("2026-02-30T10:00"), null);
  assert.equal(centralWallTimeToUtc("2026-12-29T25:00"), null);
});

test("tz: round trip wall -> UTC -> wall, and Central date", () => {
  const utc = centralWallTimeToUtc("2026-12-29T10:00")!;
  assert.equal(centralWallTimeValue(utc), "2026-12-29T10:00");
  assert.equal(centralDateString(utc), "2026-12-29");
  assert.match(formatCentral(utc), /10:00 AM CT/);
  // 1 AM UTC Jan 1 is still Dec 31 in Central.
  assert.equal(centralDateString(new Date("2027-01-01T01:00:00Z")), "2026-12-31");
});

// --- Validation ---

test("validation: subject and template required, article ids deduped", () => {
  assert.equal(validateComposePayload({ templateId: "t" }).ok, false);
  assert.equal(validateComposePayload({ subject: "Hi" }).ok, false);
  const ok = validateComposePayload({
    subject: " Hi ",
    templateId: "t1",
    articleIds: ["a", "a", "b", 42, ""],
    newsletterDate: "2026-12-29",
  });
  assert.equal(ok.ok, true);
  if (ok.ok) {
    assert.equal(ok.payload.subject, "Hi");
    assert.deepEqual(ok.payload.articleIds, ["a", "b"]);
  }
});

// --- No-double-send guards ---

test("claim: only scheduled + due rows can be claimed, exactly the atomic transition guard", () => {
  const now = new Date("2026-12-29T16:00:00Z");
  assert.equal(canClaimScheduled({ status: "scheduled", scheduledFor: now }, now), true);
  assert.equal(
    canClaimScheduled({ status: "scheduled", scheduledFor: new Date(now.getTime() + 60000) }, now),
    false
  );
  // A second cron invocation sees status "sending" (first claim won) and
  // its conditional update matches zero rows: no second queue, ever.
  for (const status of ["sending", "sent", "failed", "cancelled"]) {
    assert.equal(canClaimScheduled({ status, scheduledFor: now }, now), false, status);
  }
});

test("cancel/reschedule/edit: only before the claim", () => {
  assert.equal(canModifyScheduled({ status: "scheduled" }), true);
  for (const status of ["sending", "sent", "failed", "cancelled"]) {
    assert.equal(canModifyScheduled({ status }), false, status);
  }
});

test("crash recovery: existing send row always links, never re-queues", () => {
  const now = new Date("2026-12-29T17:00:00Z");
  const claimedAt = new Date(now.getTime() - 60 * 60 * 1000);
  // Crash after NewsletterSend created: link, even past lease.
  assert.equal(
    scheduledRecoveryAction(
      { status: "sending", claimedAt, sentNewsletterId: null },
      true,
      now,
      10 * 60 * 1000
    ),
    "link-existing-send"
  );
  // Crash before any send row, past lease: safe to schedule again.
  assert.equal(
    scheduledRecoveryAction(
      { status: "sending", claimedAt, sentNewsletterId: null },
      false,
      now,
      10 * 60 * 1000
    ),
    "return-to-scheduled"
  );
  // Live claim inside lease: untouched.
  assert.equal(
    scheduledRecoveryAction(
      { status: "sending", claimedAt: now, sentNewsletterId: null },
      false,
      now,
      10 * 60 * 1000
    ),
    "none"
  );
});

test("recipients: claimed-but-unrecorded are never resent; recorded never resent", () => {
  const rows = [
    { id: "1", email: "a@x.com", resendEmailId: null, claimedAt: null },
    { id: "2", email: "b@x.com", resendEmailId: "ses-1", claimedAt: new Date() },
    // Crash mid-batch: claimed, provider result unknown. Excluded forever.
    { id: "3", email: "c@x.com", resendEmailId: null, claimedAt: new Date() },
    { id: "4", email: "d@x.com", resendEmailId: null, claimedAt: null },
  ];
  assert.deepEqual(
    sendableRecipients(rows).map((r) => r.id),
    ["1", "4"]
  );
  assert.equal(unknownOutcomeCount(rows), 1);
});

test("recipients: duplicate subscriber rows dedupe by normalized email", () => {
  const rows = [
    { id: "1", email: "Chad@Example.com" },
    { id: "2", email: " chad@example.com " },
    { id: "3", email: "other@example.com" },
  ];
  assert.deepEqual(
    dedupeSubscribersByEmail(rows).map((r) => r.id),
    ["1", "3"]
  );
});

test("multi-city: same instant, independent rows, independent claims", () => {
  const when = centralWallTimeToUtc("2026-12-29T10:00")!;
  const decatur = { status: "scheduled", scheduledFor: when };
  const effingham = { status: "scheduled", scheduledFor: when };
  assert.equal(canClaimScheduled(decatur, when), true);
  assert.equal(canClaimScheduled(effingham, when), true);
  // Claiming Decatur does not touch Effingham's row.
  decatur.status = "sending";
  assert.equal(canClaimScheduled(decatur, when), false);
  assert.equal(canClaimScheduled(effingham, when), true);
});
