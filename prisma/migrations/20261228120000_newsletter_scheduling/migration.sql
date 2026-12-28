-- Newsletter scheduling (Dec 28, 2026). Additive only.
-- ScheduledNewsletter stores the exact compose payload; the issue is
-- rendered fresh at due time through the existing queue pipeline.
-- Idempotency: unique idempotencyKey (double click / retry), unique
-- NewsletterSend.scheduledNewsletterId (one scheduled issue = at most
-- one send row), and recipient claim columns set BEFORE the provider
-- call so an unknown provider result is never auto-resent.
CREATE TABLE "ScheduledNewsletter" (
    "workspaceId" TEXT NOT NULL DEFAULT 'decatur',
    "id" TEXT NOT NULL,
    "subject" TEXT NOT NULL,
    "payload" JSONB NOT NULL,
    "scheduledFor" TIMESTAMP(3) NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'scheduled',
    "idempotencyKey" TEXT,
    "createdBy" TEXT,
    "claimedAt" TIMESTAMP(3),
    "sentNewsletterId" TEXT,
    "error" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ScheduledNewsletter_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "ScheduledNewsletter_idempotencyKey_key" ON "ScheduledNewsletter"("idempotencyKey");
CREATE UNIQUE INDEX "ScheduledNewsletter_id_workspaceId_key" ON "ScheduledNewsletter"("id", "workspaceId");
CREATE INDEX "ScheduledNewsletter_workspaceId_status_scheduledFor_idx" ON "ScheduledNewsletter"("workspaceId", "status", "scheduledFor");
CREATE INDEX "ScheduledNewsletter_status_scheduledFor_idx" ON "ScheduledNewsletter"("status", "scheduledFor");

ALTER TABLE "ScheduledNewsletter" ADD CONSTRAINT "ScheduledNewsletter_workspaceId_fkey"
    FOREIGN KEY ("workspaceId") REFERENCES "Workspace"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "NewsletterSend" ADD COLUMN "scheduledNewsletterId" TEXT;
ALTER TABLE "NewsletterSend" ADD COLUMN "sendError" TEXT;
CREATE UNIQUE INDEX "NewsletterSend_scheduledNewsletterId_key" ON "NewsletterSend"("scheduledNewsletterId");

ALTER TABLE "NewsletterRecipient" ADD COLUMN "claimedAt" TIMESTAMP(3);
ALTER TABLE "NewsletterRecipient" ADD COLUMN "claimToken" TEXT;
CREATE INDEX "NewsletterRecipient_claimToken_idx" ON "NewsletterRecipient"("claimToken");
