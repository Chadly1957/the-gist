-- Portal package cohesion (Dec 15, 2026): link portal applications to
-- their SponsorProfile, and store client-proposed placement edits as
-- pending fields that only render after Chad approves them.
ALTER TABLE "PackageApplication" ADD COLUMN "sponsorId" TEXT;
ALTER TABLE "PlacementEntry" ADD COLUMN "pendingHeadline" TEXT;
ALTER TABLE "PlacementEntry" ADD COLUMN "pendingBody" TEXT;
ALTER TABLE "PlacementEntry" ADD COLUMN "pendingCtaLabel" TEXT;
ALTER TABLE "PlacementEntry" ADD COLUMN "pendingCtaUrl" TEXT;
ALTER TABLE "PlacementEntry" ADD COLUMN "pendingImageUrl" TEXT;
ALTER TABLE "PlacementEntry" ADD COLUMN "editStatus" TEXT NOT NULL DEFAULT 'none';
ALTER TABLE "PlacementEntry" ADD COLUMN "editSubmittedAt" TIMESTAMP(3);
