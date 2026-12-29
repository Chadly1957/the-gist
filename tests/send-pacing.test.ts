import { test } from "node:test";
import assert from "node:assert/strict";
import {
  SES_CEILING_PER_SECOND,
  SEND_CHUNK_SIZE,
  SEND_CHUNK_INTERVAL_MS,
  MAX_SEND_RATE_PER_SECOND,
  MAX_SEND_ATTEMPTS,
  RETRY_BACKOFF_MS,
  paceDelayMs,
  classifySmtpFailure,
  classifyHttpFailure,
  classifyTransportFailure,
  failureDisposition,
} from "../lib/send-pacing";

// --- Rate: the Dec 28, 2026 regression guard ---
// PR #169 called sendBatch once per claimed chunk of 10; each call's
// fresh SMTP pool reset rateLimit and the inter-chunk pause never
// fired, so sends ran ~24-26/s into SES's 14/s ceiling and 337
// recipients were throttled into claimed-but-unrecorded. These tests
// pin the pacing math so a refactor cannot silently raise it again.

test("max send rate stays safely under the SES ceiling", () => {
  assert.ok(
    MAX_SEND_RATE_PER_SECOND < SES_CEILING_PER_SECOND,
    `rate ${MAX_SEND_RATE_PER_SECOND}/s must be under SES ${SES_CEILING_PER_SECOND}/s`
  );
  assert.ok(MAX_SEND_RATE_PER_SECOND <= 10, "target ~9/s with headroom");
  assert.equal(SEND_CHUNK_SIZE, 10);
  assert.ok(SEND_CHUNK_INTERVAL_MS >= 1000);
});

test("paceDelayMs enforces start-to-start chunk spacing", () => {
  assert.equal(paceDelayMs(null, 5000), 0, "first chunk never waits");
  assert.equal(paceDelayMs(1000, 1000), SEND_CHUNK_INTERVAL_MS, "instant chunk waits full interval");
  assert.equal(paceDelayMs(1000, 1000 + SEND_CHUNK_INTERVAL_MS), 0, "already paced");
  assert.equal(paceDelayMs(1000, 1000 + SEND_CHUNK_INTERVAL_MS + 5000), 0, "slow chunk, no extra wait");
  assert.equal(paceDelayMs(1000, 1500), SEND_CHUNK_INTERVAL_MS - 500);
});

test("simulated instant chunks cannot exceed the rate cap", () => {
  // 105 chunks = a full Decatur send, each returning instantly.
  let now = 0;
  let lastStart: number | null = null;
  const starts: number[] = [];
  for (let i = 0; i < 105; i++) {
    now += paceDelayMs(lastStart, now);
    starts.push(now);
    lastStart = now;
  }
  const elapsedSeconds = (starts[starts.length - 1] - starts[0]) / 1000;
  const rate = (105 * SEND_CHUNK_SIZE) / elapsedSeconds;
  assert.ok(rate <= MAX_SEND_RATE_PER_SECOND + 0.5, `simulated rate ${rate}/s`);
  // And a full send still fits the 300s function ceiling with room
  // for a second city serialized behind it.
  assert.ok(elapsedSeconds < 150, `Decatur pacing span ${elapsedSeconds}s`);
});

// --- Failure classification: definite refusal vs ambiguous ---

test("SES throttling (454) is a definite, retryable refusal", () => {
  const f = classifySmtpFailure({
    responseCode: 454,
    response: "454 Throttling failure: Maximum sending rate exceeded",
    message: "Message failed: 454 Throttling failure",
  });
  assert.equal(f.definite, true);
  assert.equal(f.retryable, true);
  assert.match(f.message, /454/);
});

test("SMTP 421/450/451/452 are definite and retryable", () => {
  for (const code of [421, 450, 451, 452]) {
    const f = classifySmtpFailure({ responseCode: code, response: `${code} try later` });
    assert.equal(f.definite, true, `${code} definite`);
    assert.equal(f.retryable, true, `${code} retryable`);
  }
});

test("SMTP 5xx is definite but permanent", () => {
  const f = classifySmtpFailure({ responseCode: 550, response: "550 mailbox unavailable" });
  assert.equal(f.definite, true);
  assert.equal(f.retryable, false);
});

test("dropped connection / timeout is ambiguous, never retryable", () => {
  for (const err of [
    { code: "ECONNECTION", message: "Connection closed" },
    { code: "ETIMEDOUT", message: "Connection timeout" },
    { code: "ESOCKET", message: "Socket error" },
    new Error("boom"),
    null,
    undefined,
  ]) {
    const f = classifySmtpFailure(err);
    assert.equal(f.definite, false);
    assert.equal(f.retryable, false);
    assert.ok(f.message.length > 0, "reason is always recorded");
  }
});

test("HTTP 429 definite+retryable, other 4xx definite, 5xx ambiguous", () => {
  assert.deepEqual(
    (({ definite, retryable }) => ({ definite, retryable }))(classifyHttpFailure(429, "slow down")),
    { definite: true, retryable: true }
  );
  assert.deepEqual(
    (({ definite, retryable }) => ({ definite, retryable }))(classifyHttpFailure(422, "bad email")),
    { definite: true, retryable: false }
  );
  assert.deepEqual(
    (({ definite, retryable }) => ({ definite, retryable }))(classifyHttpFailure(500, "oops")),
    { definite: false, retryable: false }
  );
});

test("transport failure is ambiguous with a recorded reason", () => {
  const f = classifyTransportFailure(new Error("fetch failed"));
  assert.equal(f.definite, false);
  assert.match(f.message, /fetch failed/);
});

// --- Disposition: bounded retries, ambiguity stays claimed ---

test("definite transient refusal retries until attempts exhausted", () => {
  const throttled = classifySmtpFailure({ responseCode: 454, response: "454 throttling" });
  assert.equal(failureDisposition(throttled, 0), "retry");
  assert.equal(failureDisposition(throttled, MAX_SEND_ATTEMPTS - 2), "retry");
  assert.equal(failureDisposition(throttled, MAX_SEND_ATTEMPTS - 1), "terminal-definite");
  assert.equal(failureDisposition(throttled, MAX_SEND_ATTEMPTS), "terminal-definite");
});

test("definite permanent refusal is terminal immediately", () => {
  const permanent = classifySmtpFailure({ responseCode: 550, response: "550 no such user" });
  assert.equal(failureDisposition(permanent, 0), "terminal-definite");
});

test("ambiguous failure always stays claimed, any attempt count", () => {
  const ambiguous = classifySmtpFailure({ code: "ECONNECTION", message: "closed" });
  for (const attempts of [0, 1, 2, 10]) {
    assert.equal(failureDisposition(ambiguous, attempts), "unknown-claimed");
  }
});

test("retry rounds are bounded and backed off", () => {
  assert.ok(RETRY_BACKOFF_MS.length >= 1);
  assert.ok(RETRY_BACKOFF_MS.length < MAX_SEND_ATTEMPTS);
  for (let i = 1; i < RETRY_BACKOFF_MS.length; i++) {
    assert.ok(RETRY_BACKOFF_MS[i] > RETRY_BACKOFF_MS[i - 1], "backoff grows");
  }
});
