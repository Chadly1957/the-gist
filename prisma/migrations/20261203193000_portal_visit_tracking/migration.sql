-- Track sponsor portal visits so the admin dashboard can show portal usage.
ALTER TABLE "SponsorProfile" ADD COLUMN "lastPortalVisitAt" TIMESTAMP(3);
