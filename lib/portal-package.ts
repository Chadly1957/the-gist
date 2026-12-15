// Portal package cohesion (Dec 2026): pure helpers shared by the sponsor
// portal API and its synthetic tests. A package client may propose edits
// to ads assigned to them; edits are stored as pending and only render
// after Chad approves them in Admin > Packages. Dates, counts, and other
// clients' ads are never client-editable.
import { COMPACT_WORD_LIMIT, FEATURED_WORD_LIMIT, wordCount } from "./packages";

export interface PlacementEditFields {
  headline: string;
  body: string;
  ctaLabel: string;
  ctaUrl: string;
  imageUrl: string;
}

export function placementWordLimit(format: string): number {
  return format === "featured" ? FEATURED_WORD_LIMIT : COMPACT_WORD_LIMIT;
}

export function readPlacementEdit(body: Record<string, unknown>): PlacementEditFields {
  const str = (v: unknown, max: number) =>
    typeof v === "string" ? v.trim().slice(0, max) : "";
  return {
    headline: str(body.headline, 120),
    body: str(body.body, 2000),
    ctaLabel: str(body.ctaLabel, 60),
    ctaUrl: str(body.ctaUrl, 500),
    imageUrl: str(body.imageUrl, 500),
  };
}

export function validatePlacementEdit(
  format: string,
  fields: PlacementEditFields
): string | null {
  if (!fields.body) return "Ad copy is required.";
  const limit = placementWordLimit(format);
  const words = wordCount(fields.body);
  if (words > limit) {
    const label = format === "featured" ? "Featured ads are" : "Solo spotlight listings are";
    return `${label} up to ${limit} words. This copy is ${words} words.`;
  }
  if (fields.ctaUrl && !/^https?:\/\//i.test(fields.ctaUrl)) {
    return "The button link must start with http:// or https://";
  }
  if (fields.imageUrl && !/^https?:\/\//i.test(fields.imageUrl)) {
    return "The image link must start with http:// or https://";
  }
  return null;
}

// Only upcoming, not-yet-delivered placements can be edited. Proposed
// placements are editable too, so copy can be fixed before Chad accepts
// the schedule. Delivered/missed/credited/cancelled rows are history.
export function placementEditable(status: string, date: string, today: string): boolean {
  return (status === "scheduled" || status === "proposed") && date >= today;
}

// Ownership: a placement belongs to the portal profile when it is linked
// to one of their package clients, or when Chad assigned it manually
// under their exact business name in the same workspace. Anything else
// is another client's ad and is never exposed or editable.
export function placementBelongsToProfile(
  placement: { workspaceId: string; businessName: string; packageClientId: string | null },
  profile: { workspaceId: string; businessName: string },
  ownClientIds: string[]
): boolean {
  if (placement.workspaceId !== profile.workspaceId) return false;
  if (placement.packageClientId && ownClientIds.indexOf(placement.packageClientId) >= 0) {
    return true;
  }
  return placement.businessName === profile.businessName;
}
