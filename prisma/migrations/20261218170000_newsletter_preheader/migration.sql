-- Compose preheader (Dec 18, 2026): the deliberate inbox preview line
-- Chad writes (or AI-drafts and edits) in the compose tab. Nullable;
-- empty means the old behavior, preview falls back to body text.
ALTER TABLE "NewsletterSend" ADD COLUMN "preheader" TEXT;
