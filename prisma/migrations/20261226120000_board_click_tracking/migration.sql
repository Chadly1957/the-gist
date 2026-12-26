-- Board listing click tracking (Dec 26, 2026). Newsletter board clicks were
-- already recorded in LinkClick (linkType 'board', label = post title) but
-- never shown in admin; public Board page clicks were not tracked at all.
-- boardPostId ties a click to its post for per-listing reporting, and
-- newsletterRecipientId becomes nullable so Board page clicks (no
-- recipient) can be recorded. Additive: existing rows keep their meaning.
ALTER TABLE "LinkClick" ALTER COLUMN "newsletterRecipientId" DROP NOT NULL;
ALTER TABLE "LinkClick" ADD COLUMN "boardPostId" TEXT;
CREATE INDEX "LinkClick_boardPostId_idx" ON "LinkClick"("boardPostId");
