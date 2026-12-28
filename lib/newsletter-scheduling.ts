// Pure scheduling / idempotency helpers, shared by the schedule API, the
// queue cron, and tests. The database claim statements live in the cron
// route; these helpers define who is allowed to transition, so the rules
// are testable without a database.
//
// No-double-send contract (Chad, Dec 28, 2026: never again):
// 1. A scheduled issue is claimed by ONE atomic status transition
//    (scheduled -> sending). Overlapping crons: exactly one wins.
// 2. A scheduled issue creates at most ONE NewsletterSend row
//    (NewsletterSend.scheduledNewsletterId is unique). A crash after the
//    send row exists recovers by linking to it, never by queueing again.
// 3. Recipients are claimed BEFORE the provider is called
//    (NewsletterRecipient.claimedAt/claimToken). A recipient whose
//    provider result is unknown (crash mid-batch, ambiguous failure)
//    stays claimed and is NEVER auto-resent. A few possibly-missed
//    emails beat one double send; the count is surfaced for Chad.
// 4. Recipient rows are created from a deduped email list, so duplicate
//    Subscriber rows never become duplicate emails.
// 5. Schedule creation carries a client idempotency key (unique), so a
//    double click or retried request returns the existing schedule.

export interface ComposePayload {
  subject: string;
  preheader?: string;
  templateId: string;
  articleIds: string[];
  blurb?: string;
  newsletterDate?: string;
}

export type ScheduledStatus =
  | "scheduled"
  | "sending"
  | "sent"
  | "failed"
  | "cancelled";

export function validateComposePayload(
  raw: unknown
): { ok: true; payload: ComposePayload } | { ok: false; error: string } {
  const body = (raw ?? {}) as Record<string, unknown>;
  const subject = typeof body.subject === "string" ? body.subject.trim() : "";
  const templateId = typeof body.templateId === "string" ? body.templateId.trim() : "";
  if (!subject || !templateId) {
    return { ok: false, error: "Subject and template are required." };
  }
  const articleIds = Array.isArray(body.articleIds)
    ? body.articleIds.filter((id): id is string => typeof id === "string" && id.length > 0)
    : [];
  return {
    ok: true,
    payload: {
      subject,
      preheader: typeof body.preheader === "string" ? body.preheader : "",
      templateId,
      articleIds: Array.from(new Set(articleIds)),
      blurb: typeof body.blurb === "string" ? body.blurb : "",
      newsletterDate:
        typeof body.newsletterDate === "string" && /^\d{4}-\d{2}-\d{2}$/.test(body.newsletterDate)
          ? body.newsletterDate
          : undefined,
    },
  };
}

/** A scheduled row may be claimed only while scheduled and due. */
export function canClaimScheduled(
  row: { status: string; scheduledFor: Date },
  now: Date
): boolean {
  return row.status === "scheduled" && row.scheduledFor.getTime() <= now.getTime();
}

/** Cancel/reschedule/edit are only safe before the claim. */
export function canModifyScheduled(row: { status: string }): boolean {
  return row.status === "scheduled";
}

/**
 * Stale-claim recovery: a row stuck in "sending" past the lease may be
 * returned to "scheduled" ONLY when no NewsletterSend was ever created
 * for it. If a send row exists, recovery links to it instead of
 * queueing a second send.
 */
export function scheduledRecoveryAction(
  row: { status: string; claimedAt: Date | null; sentNewsletterId: string | null },
  hasSendRow: boolean,
  now: Date,
  leaseMs: number
): "none" | "link-existing-send" | "return-to-scheduled" {
  if (row.status !== "sending") return "none";
  if (hasSendRow || row.sentNewsletterId) return "link-existing-send";
  if (row.claimedAt && now.getTime() - row.claimedAt.getTime() > leaseMs) {
    return "return-to-scheduled";
  }
  return "none";
}

export interface RecipientRowLike {
  id: string;
  email: string;
  resendEmailId: string | null;
  claimedAt: Date | null;
}

/**
 * Recipients still safe to send to: never recorded as sent AND never
 * claimed. Claimed-but-unrecorded recipients are excluded forever from
 * automatic sending (their provider result is unknown).
 */
export function sendableRecipients<T extends RecipientRowLike>(rows: T[]): T[] {
  return rows.filter((r) => !r.resendEmailId && !r.claimedAt);
}

export function unknownOutcomeCount(rows: RecipientRowLike[]): number {
  return rows.filter((r) => !r.resendEmailId && r.claimedAt).length;
}

/** Dedupe subscriber rows by normalized email, first row wins. */
export function dedupeSubscribersByEmail<T extends { email: string }>(rows: T[]): T[] {
  const seen = new Set<string>();
  return rows.filter((row) => {
    const email = row.email.trim().toLowerCase();
    if (seen.has(email)) return false;
    seen.add(email);
    return true;
  });
}
