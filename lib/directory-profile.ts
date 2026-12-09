// Rich public directory profile helpers (Phase 1). The business copy
// lives on SponsorProfile; these parse the optional UGC text fields and
// derive a stable listing slug when the business has not set one.
export const DIRECTORY_BADGES = [
  { slug: "family-owned", label: "Family Owned" },
  { slug: "woman-owned", label: "Woman Owned" },
  { slug: "veteran-owned", label: "Veteran Owned" },
  { slug: "locally-owned", label: "Locally Owned" },
] as const;

export function slugifyBusiness(name: string): string {
  const slug = name.toLowerCase().normalize("NFKD").replace(/[\u0300-\u036f]/g, "")
    .replace(/&/g, " and ").replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 80);
  return slug || "business";
}
export function listingSlug(p: { slug?: string | null; businessName: string }): string {
  return p.slug && /^[a-z0-9-]+$/.test(p.slug) ? p.slug : slugifyBusiness(p.businessName);
}
export function parseGallery(raw: string | null | undefined): string[] {
  if (!raw) return [];
  try {
    const v = JSON.parse(raw);
    if (Array.isArray(v)) return v.filter((x) => typeof x === "string" && x.startsWith("http")).slice(0, 8);
  } catch { /* fall through to line list */ }
  return raw.split(/\n|,/).map((x) => x.trim()).filter((x) => x.startsWith("http")).slice(0, 8);
}
export function parseLines(raw: string | null | undefined): string[] {
  if (!raw) return [];
  return raw.split(/\n/).map((x) => x.trim()).filter(Boolean).slice(0, 30);
}
export function parseBadges(raw: string | null | undefined): string[] {
  if (!raw) return [];
  const allowed = DIRECTORY_BADGES.map((b) => b.slug as string);
  return raw.split(",").map((x) => x.trim()).filter((x) => allowed.indexOf(x) >= 0);
}
export function badgeLabel(slug: string): string {
  const b = DIRECTORY_BADGES.filter((x) => x.slug === slug)[0];
  return b ? b.label : slug;
}
