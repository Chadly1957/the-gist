-- Canonical directory record backfill (2026-12-09): SponsorProfile is
-- the single source of truth for business info. Fill any empty profile
-- identity fields from the newest SpotlightListing snapshot so no
-- surface needs the legacy snapshot fallback. Additive data only;
-- existing profile values are never overwritten.
UPDATE "SponsorProfile" p SET
  "description" = COALESCE(NULLIF(p."description", ''), s."description"),
  "logoUrl" = COALESCE(NULLIF(p."logoUrl", ''), s."logoUrl"),
  "category" = COALESCE(NULLIF(p."category", ''), s."category"),
  "website" = COALESCE(NULLIF(p."website", ''), s."ctaUrl")
FROM (
  SELECT DISTINCT ON ("sponsorId") "sponsorId", "description", "logoUrl", "category", "ctaUrl"
  FROM "SpotlightListing"
  ORDER BY "sponsorId", "createdAt" DESC
) s
WHERE s."sponsorId" = p."id"
  AND (p."description" IS NULL OR p."description" = ''
    OR p."logoUrl" IS NULL OR p."logoUrl" = ''
    OR p."category" IS NULL OR p."category" = ''
    OR p."website" IS NULL OR p."website" = '');
