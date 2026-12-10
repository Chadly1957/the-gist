-- Private personal cell for texting updates on SponsorProfile.
-- personalCell is never shown publicly (distinct from publicPhone);
-- textingOptInAt is the consent timestamp, set only on explicit opt-in.
-- Both nullable; existing profiles keep working untouched.
ALTER TABLE "SponsorProfile" ADD COLUMN "personalCell" TEXT;
ALTER TABLE "SponsorProfile" ADD COLUMN "textingOptInAt" TIMESTAMP(3);
