import { prisma } from "./db";
import type { Block, PackagePlacementItem } from "./template-renderer";

// Package placements for one issue date, from the manual placement
// calendar (Admin > Packages). Featured goes immediately after the
// introduction (first text block) and before the main news; compact
// goes after events and before the Community Board. Blocks are
// auto-inserted at send time, like the Board block, so a promised
// placement can never silently fail to render because a saved
// template lacks the block. A template that already carries the block
// keeps its position.
export interface IssuePlacements {
  featuredAd: PackagePlacementItem | null;
  compactReminder: PackagePlacementItem | null;
  featuredEntryId: string | null;
  compactEntryId: string | null;
}

export async function loadIssuePlacements(date: string): Promise<IssuePlacements> {
  const empty: IssuePlacements = { featuredAd: null, compactReminder: null, featuredEntryId: null, compactEntryId: null };
  try {
    const entries = await prisma.placementEntry.findMany({
      where: { date, status: { in: ["scheduled", "delivered"] } },
      orderBy: { createdAt: "asc" },
    });
    const featured = entries.find((e) => e.format === "featured");
    const compact = entries.find((e) => e.format === "compact");
    const toItem = (e: (typeof entries)[number]): PackagePlacementItem => ({
      businessName: e.businessName,
      headline: e.headline,
      body: e.body,
      ctaLabel: e.ctaLabel,
      ctaUrl: e.ctaUrl,
      imageUrl: e.imageUrl,
    });
    return {
      featuredAd: featured ? toItem(featured) : null,
      compactReminder: compact ? toItem(compact) : null,
      featuredEntryId: featured?.id ?? null,
      compactEntryId: compact?.id ?? null,
    };
  } catch {
    // Placement table may not exist pre-migration; issues still send.
    return empty;
  }
}

export function insertPlacementBlocks(blocks: Block[], placements: IssuePlacements): Block[] {
  const out = [...blocks];
  if (placements.featuredAd && !out.some((b) => b.type === "featured_ad")) {
    const textIdx = out.findIndex((b) => b.type === "text");
    const articlesIdx = out.findIndex((b) => b.type === "articles");
    const at = textIdx >= 0 ? textIdx + 1 : articlesIdx >= 0 ? articlesIdx : out.length;
    out.splice(at, 0, { id: "featured-ad-auto", type: "featured_ad", content: {} });
  }
  if (placements.compactReminder && !out.some((b) => b.type === "compact_reminder")) {
    const boardIdx = out.findIndex((b) => b.type === "board");
    const spotlightIdx = out.findIndex((b) => b.type === "spotlight");
    const eventsIdx = out.findIndex((b) => b.type === "events");
    const at = boardIdx >= 0 ? boardIdx : spotlightIdx >= 0 ? spotlightIdx : eventsIdx >= 0 ? eventsIdx + 1 : out.length;
    out.splice(at, 0, { id: "compact-reminder-auto", type: "compact_reminder", content: {} });
  }
  return out;
}

// After a real send is queued, promised placements for that date count
// as delivered in the ledger. Test sends never call this.
export async function markPlacementsDelivered(placements: IssuePlacements): Promise<void> {
  const ids = [placements.featuredEntryId, placements.compactEntryId].filter(Boolean) as string[];
  if (ids.length === 0) return;
  try {
    await prisma.placementEntry.updateMany({
      where: { id: { in: ids }, status: "scheduled" },
      data: { status: "delivered", deliveredAt: new Date() },
    });
  } catch {
    // Ledger update never blocks a send that already queued.
  }
}
