// Send pacing + provider-failure classification for newsletter sends.
//
// Why this file exists (Dec 29, 2026): PR #169 claimed recipients in
// chunks of 10 and called sendBatch once per chunk. Each call built a
// fresh SMTP pool, so nodemailer's rateLimit reset every chunk and the
// 800ms inter-chunk pause inside sendBatch never fired for a 10-email
// call. Dec 28 sends ran at ~24-26 messages/second against SES's 14/s
// ceiling; SES throttled the excess and 289 Decatur + 48 Effingham
// recipients ended claimed-but-unrecorded. Pacing now lives HERE, in
// one place, enforced by the queue between chunk starts, and a test
// (tests/send-pacing.test.ts) fails if a refactor raises the rate.

// SES SMTP ceiling for this account is 14 messages/second. Target
// ~9/s: chunk of 10, chunk starts at least 1.1s apart, so even if a
// chunk's sends return instantly the rate cannot exceed 10/1.1 = 9.09/s.
export const SES_CEILING_PER_SECOND = 14;
export const SEND_CHUNK_SIZE = 10;
export const SEND_CHUNK_INTERVAL_MS = 1100;
export const MAX_SEND_RATE_PER_SECOND =
  (SEND_CHUNK_SIZE * 1000) / SEND_CHUNK_INTERVAL_MS;

// A recipient whose provider failure is a DEFINITE rejection (the
// provider answered and refused the message: it was not accepted, so
// retrying cannot double-send) may be retried, bounded. Attempts are
// counted across runs on the recipient row.
export const MAX_SEND_ATTEMPTS = 3;
// Backoff before each same-run retry round (round 1, round 2).
export const RETRY_BACKOFF_MS = [10_000, 30_000];

// Milliseconds to wait before starting the next chunk so chunk starts
// stay at least SEND_CHUNK_INTERVAL_MS apart. 0 when already paced.
export function paceDelayMs(lastChunkStartedAt: number | null, now: number): number {
  if (lastChunkStartedAt === null) return 0;
  return Math.max(0, SEND_CHUNK_INTERVAL_MS - (now - lastChunkStartedAt));
}

export interface SendFailureInfo {
  // Human-readable reason, recorded on the recipient row. Never discard.
  message: string;
  // SMTP reply code or HTTP status when the provider answered.
  responseCode?: number;
  // Transport error code (ECONNECTION, ETIMEDOUT, ...) when it did not.
  code?: string;
  // True only when the provider explicitly refused THIS message, so it
  // was definitely not accepted and a retry cannot double-send.
  definite: boolean;
  // True when a definite refusal is transient (throttling, greylisting)
  // and a bounded retry is worthwhile.
  retryable: boolean;
}

// SMTP reply codes that mean "not now, try again": 421 service not
// available / closing, 450 mailbox busy, 451 local error, 452 too many
// recipients / insufficient storage, 454 SES throttling ("Maximum
// sending rate exceeded"). Any other 4xx is also a definite refusal;
// treat it as retryable too, bounded by MAX_SEND_ATTEMPTS.
const SMTP_PERMANENT = (code: number) => code >= 500 && code <= 599;

export function classifySmtpFailure(err: unknown): SendFailureInfo {
  const e = (err ?? {}) as {
    message?: string;
    responseCode?: number;
    code?: string;
    response?: string;
  };
  const message =
    [e.responseCode ? `SMTP ${e.responseCode}` : null, e.response || e.message || String(err)]
      .filter(Boolean)
      .join(": ")
      .slice(0, 500);
  if (typeof e.responseCode === "number" && e.responseCode >= 400 && e.responseCode <= 599) {
    // The server replied to this message with a refusal: not accepted.
    return {
      message,
      responseCode: e.responseCode,
      code: e.code,
      definite: true,
      retryable: !SMTP_PERMANENT(e.responseCode),
    };
  }
  // No reply (connection dropped, timeout, socket error): the message
  // may or may not have been accepted. Ambiguous, never auto-resent.
  return { message, code: e.code, definite: false, retryable: false };
}

export function classifyHttpFailure(status: number, body: string): SendFailureInfo {
  const message = `HTTP ${status}: ${body}`.slice(0, 500);
  if (status === 429) {
    return { message, responseCode: status, definite: true, retryable: true };
  }
  if (status >= 400 && status <= 499) {
    // Provider answered and refused the request: not accepted.
    return { message, responseCode: status, definite: true, retryable: false };
  }
  // 5xx / anything else: conservative. The request may have been
  // processed before the failure, so treat as ambiguous.
  return { message, responseCode: status, definite: false, retryable: false };
}

export function classifyTransportFailure(err: unknown): SendFailureInfo {
  // fetch threw / aborted: no provider answer, outcome unknown.
  return { message: String(err).slice(0, 500), definite: false, retryable: false };
}

export type FailureDisposition =
  // Definite transient refusal, attempts remain: unclaim and retry
  // with backoff. Safe: provider refused, so no double-send possible.
  | "retry"
  // Definite refusal, permanent or attempts exhausted: stays claimed,
  // recorded as failed, never retried automatically.
  | "terminal-definite"
  // Ambiguous: stays claimed-but-unrecorded (unknown outcome), never
  // auto-resent. Chad's eyes before any manual resend.
  | "unknown-claimed";

export function failureDisposition(
  failure: SendFailureInfo,
  attemptsSoFar: number
): FailureDisposition {
  if (!failure.definite) return "unknown-claimed";
  if (failure.retryable && attemptsSoFar + 1 < MAX_SEND_ATTEMPTS) return "retry";
  return "terminal-definite";
}
