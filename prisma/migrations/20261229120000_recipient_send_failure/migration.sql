-- Dec 29, 2026 send pacing fix: record per-recipient provider failure
-- reasons instead of discarding them. Additive only; existing rows
-- default to 0 attempts, no failure, not definite (claimed rows from
-- Dec 28 stay unknown-outcome, exactly as before).
ALTER TABLE "NewsletterRecipient" ADD COLUMN "sendAttempts" INTEGER NOT NULL DEFAULT 0;
ALTER TABLE "NewsletterRecipient" ADD COLUMN "sendFailure" TEXT;
ALTER TABLE "NewsletterRecipient" ADD COLUMN "sendFailureDefinite" BOOLEAN NOT NULL DEFAULT false;
