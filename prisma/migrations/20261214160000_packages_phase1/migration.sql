-- Advertising packages Phase 1: applications + manual placement ledger.
CREATE TABLE "PackageApplication" (
    "workspaceId" TEXT NOT NULL DEFAULT 'decatur',
    "id" TEXT NOT NULL,
    "packageKey" TEXT NOT NULL,
    "businessName" TEXT NOT NULL,
    "contactName" TEXT NOT NULL,
    "email" TEXT NOT NULL,
    "category" TEXT,
    "goal" TEXT,
    "offer" TEXT,
    "desiredStart" TEXT,
    "assetsReady" BOOLEAN NOT NULL DEFAULT false,
    "status" TEXT NOT NULL DEFAULT 'new',
    "notes" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "PackageApplication_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "PackageApplication_id_workspaceId_key" ON "PackageApplication"("id", "workspaceId");
CREATE INDEX "PackageApplication_workspaceId_status_idx" ON "PackageApplication"("workspaceId", "status");
CREATE INDEX "PackageApplication_workspaceId_createdAt_idx" ON "PackageApplication"("workspaceId", "createdAt");
ALTER TABLE "PackageApplication" ADD CONSTRAINT "PackageApplication_workspaceId_fkey" FOREIGN KEY ("workspaceId") REFERENCES "Workspace"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE TABLE "PlacementEntry" (
    "workspaceId" TEXT NOT NULL DEFAULT 'decatur',
    "id" TEXT NOT NULL,
    "businessName" TEXT NOT NULL,
    "packageKey" TEXT,
    "format" TEXT NOT NULL,
    "date" TEXT NOT NULL,
    "headline" TEXT,
    "body" TEXT NOT NULL,
    "ctaLabel" TEXT,
    "ctaUrl" TEXT,
    "imageUrl" TEXT,
    "status" TEXT NOT NULL DEFAULT 'scheduled',
    "deliveredAt" TIMESTAMP(3),
    "actionCode" TEXT,
    "actionCount" INTEGER NOT NULL DEFAULT 0,
    "notes" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "PlacementEntry_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "PlacementEntry_id_workspaceId_key" ON "PlacementEntry"("id", "workspaceId");
CREATE INDEX "PlacementEntry_workspaceId_date_format_idx" ON "PlacementEntry"("workspaceId", "date", "format");
CREATE INDEX "PlacementEntry_workspaceId_businessName_idx" ON "PlacementEntry"("workspaceId", "businessName");
ALTER TABLE "PlacementEntry" ADD CONSTRAINT "PlacementEntry_workspaceId_fkey" FOREIGN KEY ("workspaceId") REFERENCES "Workspace"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Rounded new-sale prices: Premium $20, Starred $40. Existing
-- subscriptions keep their own monthlyAmountCents and Stripe price.
ALTER TABLE "StarredBoardSubscription" ALTER COLUMN "monthlyAmountCents" SET DEFAULT 4000;
ALTER TABLE "PremiumDirectorySubscription" ALTER COLUMN "monthlyAmountCents" SET DEFAULT 2000;
