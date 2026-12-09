-- Rich public directory profile fields on SponsorProfile (Phase 1).
-- All nullable; existing listings keep working untouched.
ALTER TABLE "SponsorProfile" ADD COLUMN "slug" TEXT;
ALTER TABLE "SponsorProfile" ADD COLUMN "coverUrl" TEXT;
ALTER TABLE "SponsorProfile" ADD COLUMN "gallery" TEXT;
ALTER TABLE "SponsorProfile" ADD COLUMN "aboutLong" TEXT;
ALTER TABLE "SponsorProfile" ADD COLUMN "offerings" TEXT;
ALTER TABLE "SponsorProfile" ADD COLUMN "hours" TEXT;
ALTER TABLE "SponsorProfile" ADD COLUMN "address" TEXT;
ALTER TABLE "SponsorProfile" ADD COLUMN "publicPhone" TEXT;
ALTER TABLE "SponsorProfile" ADD COLUMN "facebookUrl" TEXT;
ALTER TABLE "SponsorProfile" ADD COLUMN "instagramUrl" TEXT;
ALTER TABLE "SponsorProfile" ADD COLUMN "badges" TEXT;
ALTER TABLE "SponsorProfile" ADD COLUMN "currentOffer" TEXT;
CREATE UNIQUE INDEX "SponsorProfile_workspaceId_slug_key" ON "SponsorProfile"("workspaceId", "slug");
