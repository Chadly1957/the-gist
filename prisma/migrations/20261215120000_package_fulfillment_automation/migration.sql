-- Package fulfillment automation (Dec 2026): entitlement ledger,
-- scheduler proposals on the placement ledger, report drafts, and an
-- append-only audit trail. Additive only; no existing rows change.
ALTER TABLE "PlacementEntry" ADD COLUMN "packageClientId" TEXT;
ALTER TABLE "PlacementEntry" ADD COLUMN "cycleMonth" TEXT;
ALTER TABLE "PlacementEntry" ADD COLUMN "source" TEXT NOT NULL DEFAULT 'manual';
CREATE INDEX "PlacementEntry_workspaceId_packageClientId_cycleMonth_idx" ON "PlacementEntry"("workspaceId", "packageClientId", "cycleMonth");

CREATE TABLE "PackageClient" (
    "workspaceId" TEXT NOT NULL DEFAULT 'decatur',
    "id" TEXT NOT NULL,
    "packageKey" TEXT NOT NULL,
    "businessName" TEXT NOT NULL,
    "contactName" TEXT NOT NULL,
    "email" TEXT NOT NULL,
    "category" TEXT,
    "applicationId" TEXT,
    "sponsorId" TEXT,
    "spotlightId" TEXT,
    "status" TEXT NOT NULL DEFAULT 'pending_payment',
    "stripeCustomerId" TEXT,
    "stripeSubscriptionId" TEXT,
    "sponsorInvoiceId" TEXT,
    "currentPeriodStart" TIMESTAMP(3),
    "currentPeriodEnd" TIMESTAMP(3),
    "cancelAtPeriodEnd" BOOLEAN NOT NULL DEFAULT false,
    "holdExpiresAt" TIMESTAMP(3),
    "premiumSubscriptionId" TEXT,
    "premiumGrantedByPackage" BOOLEAN NOT NULL DEFAULT false,
    "starredSubscriptionId" TEXT,
    "starredGrantedByPackage" BOOLEAN NOT NULL DEFAULT false,
    "entitlementNote" TEXT,
    "offerWallStatus" TEXT NOT NULL DEFAULT 'awaiting_offer',
    "offerWallText" TEXT,
    "intakeToken" TEXT NOT NULL,
    "goal" TEXT,
    "offer" TEXT,
    "destinationUrl" TEXT,
    "actionCode" TEXT,
    "imageUrl" TEXT,
    "variationAHeadline" TEXT,
    "variationABody" TEXT,
    "variationBHeadline" TEXT,
    "variationBBody" TEXT,
    "variationCHeadline" TEXT,
    "variationCBody" TEXT,
    "variationDHeadline" TEXT,
    "variationDBody" TEXT,
    "approvalStatus" TEXT NOT NULL DEFAULT 'not_started',
    "approvalRound" INTEGER NOT NULL DEFAULT 0,
    "refreshesUsed" INTEGER NOT NULL DEFAULT 0,
    "assetDeadline" TEXT,
    "reviewStatus" TEXT NOT NULL DEFAULT 'not_included',
    "reviewBookedFor" TEXT,
    "notes" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "PackageClient_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "PackageClient_stripeSubscriptionId_key" ON "PackageClient"("stripeSubscriptionId");
CREATE UNIQUE INDEX "PackageClient_intakeToken_key" ON "PackageClient"("intakeToken");
CREATE UNIQUE INDEX "PackageClient_id_workspaceId_key" ON "PackageClient"("id", "workspaceId");
CREATE INDEX "PackageClient_workspaceId_status_idx" ON "PackageClient"("workspaceId", "status");
CREATE INDEX "PackageClient_workspaceId_packageKey_status_idx" ON "PackageClient"("workspaceId", "packageKey", "status");
CREATE INDEX "PackageClient_workspaceId_sponsorId_idx" ON "PackageClient"("workspaceId", "sponsorId");
ALTER TABLE "PackageClient" ADD CONSTRAINT "PackageClient_workspaceId_fkey" FOREIGN KEY ("workspaceId") REFERENCES "Workspace"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE TABLE "PackageReportDraft" (
    "workspaceId" TEXT NOT NULL DEFAULT 'decatur',
    "id" TEXT NOT NULL,
    "packageClientId" TEXT NOT NULL,
    "businessName" TEXT NOT NULL,
    "cycleMonth" TEXT NOT NULL,
    "body" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'draft',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "PackageReportDraft_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "PackageReportDraft_id_workspaceId_key" ON "PackageReportDraft"("id", "workspaceId");
CREATE UNIQUE INDEX "PackageReportDraft_workspaceId_packageClientId_cycleMonth_key" ON "PackageReportDraft"("workspaceId", "packageClientId", "cycleMonth");
CREATE INDEX "PackageReportDraft_workspaceId_cycleMonth_idx" ON "PackageReportDraft"("workspaceId", "cycleMonth");
ALTER TABLE "PackageReportDraft" ADD CONSTRAINT "PackageReportDraft_workspaceId_fkey" FOREIGN KEY ("workspaceId") REFERENCES "Workspace"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE TABLE "PackageLedgerEvent" (
    "workspaceId" TEXT NOT NULL DEFAULT 'decatur',
    "id" TEXT NOT NULL,
    "packageClientId" TEXT,
    "businessName" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "detail" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "PackageLedgerEvent_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "PackageLedgerEvent_id_workspaceId_key" ON "PackageLedgerEvent"("id", "workspaceId");
CREATE INDEX "PackageLedgerEvent_workspaceId_packageClientId_createdAt_idx" ON "PackageLedgerEvent"("workspaceId", "packageClientId", "createdAt");
ALTER TABLE "PackageLedgerEvent" ADD CONSTRAINT "PackageLedgerEvent_workspaceId_fkey" FOREIGN KEY ("workspaceId") REFERENCES "Workspace"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
