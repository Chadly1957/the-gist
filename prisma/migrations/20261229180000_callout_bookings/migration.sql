-- Callout bookings (Dec 2026): AdBooking type "callout", one per issue
-- date, scheduled ahead in Admin > Sponsors > Bookings and woven between
-- articles at send time. deliveredAt/deliveredSendId stamp fulfillment
-- proof when a real send for the booking date is queued.
-- LinkClick.adBookingId attributes callout CTA clicks to the exact
-- scheduled date (same plain-id pattern as boardPostId).
ALTER TABLE "AdBooking" ADD COLUMN "deliveredAt" TIMESTAMP(3);
ALTER TABLE "AdBooking" ADD COLUMN "deliveredSendId" TEXT;
ALTER TABLE "LinkClick" ADD COLUMN "adBookingId" TEXT;
CREATE INDEX "LinkClick_adBookingId_idx" ON "LinkClick"("adBookingId");
