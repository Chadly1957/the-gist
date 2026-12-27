-- Gist Plus (Dec 22, 2026). Additive only: new PlusMembership table, plus
-- source and lifer-pricing-exclusion columns on CouponBookPurchase with
-- defaults that preserve every existing row's meaning. Grandfathered
-- lifetime and $15/year Deals rows are untouched.
ALTER TABLE "CouponBookPurchase" ADD COLUMN "source" TEXT NOT NULL DEFAULT 'purchase';
ALTER TABLE "CouponBookPurchase" ADD COLUMN "liferPricingExcluded" BOOLEAN NOT NULL DEFAULT false;

CREATE TABLE "PlusMembership" (
    "workspaceId" TEXT NOT NULL DEFAULT 'decatur',
    "id" TEXT NOT NULL,
    "email" TEXT NOT NULL,
    "displayName" TEXT,
    "nameOptOut" BOOLEAN NOT NULL DEFAULT false,
    "plan" TEXT NOT NULL DEFAULT 'monthly',
    "founding" BOOLEAN NOT NULL DEFAULT true,
    "liferDiscount" BOOLEAN NOT NULL DEFAULT false,
    "prorateCreditCents" INTEGER NOT NULL DEFAULT 0,
    "stripeCustomerId" TEXT,
    "stripeSubscriptionId" TEXT,
    "stripeSessionId" TEXT,
    "subscriptionStatus" TEXT,
    "currentPeriodEnd" TIMESTAMP(3),
    "cancelAtPeriodEnd" BOOLEAN NOT NULL DEFAULT false,
    "pausedDealsPurchaseId" TEXT,
    "dealsPausedDaysRemaining" INTEGER,
    "plusDealsPurchaseId" TEXT,
    "shipName" TEXT,
    "shipLine1" TEXT,
    "shipLine2" TEXT,
    "shipCity" TEXT,
    "shipState" TEXT,
    "shipZip" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "PlusMembership_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "PlusMembership_stripeSubscriptionId_key" ON "PlusMembership"("stripeSubscriptionId");
CREATE UNIQUE INDEX "PlusMembership_stripeSessionId_key" ON "PlusMembership"("stripeSessionId");
CREATE UNIQUE INDEX "PlusMembership_workspaceId_email_key" ON "PlusMembership"("workspaceId", "email");
CREATE UNIQUE INDEX "PlusMembership_id_workspaceId_key" ON "PlusMembership"("id", "workspaceId");
CREATE INDEX "PlusMembership_workspaceId_subscriptionStatus_idx" ON "PlusMembership"("workspaceId", "subscriptionStatus");
CREATE INDEX "PlusMembership_workspaceId_idx" ON "PlusMembership"("workspaceId");

ALTER TABLE "PlusMembership" ADD CONSTRAINT "PlusMembership_workspaceId_fkey"
    FOREIGN KEY ("workspaceId") REFERENCES "Workspace"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
