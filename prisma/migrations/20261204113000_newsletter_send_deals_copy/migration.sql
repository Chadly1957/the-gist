-- Store the non-buyer Deals block copy with the queued send so the
-- background queue processor can resolve the {{DEALS_*}} placeholders per
-- recipient without the template. Nullable: sends queued before this
-- migration have no value and the processor falls back to the defaults.
ALTER TABLE "NewsletterSend" ADD COLUMN "dealsCopy" JSONB;
