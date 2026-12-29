-- Custom admin invoices (Dec 2026): SponsorInvoice kind "custom" carries
-- Chad's own title, details, and due date so Admin > Sponsors > Invoices
-- and the sponsor portal can show what was billed. Additive only.
ALTER TABLE "SponsorInvoice" ADD COLUMN "title" TEXT;
ALTER TABLE "SponsorInvoice" ADD COLUMN "description" TEXT;
ALTER TABLE "SponsorInvoice" ADD COLUMN "dueAt" TIMESTAMP(3);
