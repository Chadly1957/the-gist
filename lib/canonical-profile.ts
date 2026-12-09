// Canonical business record helpers (2026-12-09, Chad): the Directory
// listing record (SponsorProfile) is the single source of truth for a
// business's public info. Every surface writes business identity here
// and reads it from here; instance rows (SpotlightListing snapshot,
// AdBooking creative, Coupon, BoardPost) keep only instance copy.
export const RICH_PROFILE_FIELDS = ["slug","coverUrl","gallery","aboutLong","offerings","hours","address","publicPhone","facebookUrl","instagramUrl","badges","currentOffer"] as const;

// Validate/normalize rich directory fields from a request body. Only
// fields actually sent are returned, so older flows can never wipe a
// business's page content. With nonEmptyOnly, blank values are dropped
// instead of clearing (signup carry-through: never erase existing).
export function richProfileData(
  body: Record<string, unknown>,
  opts?: { nonEmptyOnly?: boolean }
): { data?: Record<string, string | null>; error?: string } {
  const data: Record<string, string | null> = {};
  for (const f of RICH_PROFILE_FIELDS) {
    if (body[f] === undefined) continue;
    const v = typeof body[f] === "string" ? (body[f] as string).trim() : "";
    if (!v && opts?.nonEmptyOnly) continue;
    if (f === "slug" && v && !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(v)) return { error: "Listing URL can only use lowercase letters, numbers, and hyphens." };
    if ((f === "coverUrl" || f === "facebookUrl" || f === "instagramUrl") && v && !/^https?:\/\//.test(v)) return { error: "Links must start with http:// or https://." };
    if (f === "gallery" && v) {
      const urls = v.split(/\n|,/).map((x) => x.trim()).filter(Boolean);
      if (urls.length > 8) return { error: "Gallery holds up to 8 photos." };
      if (urls.some((u) => !/^https?:\/\//.test(u))) return { error: "Gallery photos must be image links." };
      data[f] = JSON.stringify(urls); continue;
    }
    if (f === "badges" && v) {
      const allowed = ["family-owned","woman-owned","veteran-owned","locally-owned"];
      data[f] = v.split(",").map((x) => x.trim()).filter((x) => allowed.indexOf(x) >= 0).join(",") || null; continue;
    }
    const cap = f === "aboutLong" ? 4000 : f === "offerings" || f === "hours" ? 2000 : 500;
    if (v.length > cap) return { error: `${f} is too long.` };
    data[f] = v || null;
  }
  return { data };
}

// Canonical identity read: profile wins, instance snapshot is fallback
// only (legacy rows whose profile field is still empty).
export function canonicalIdentity(
  profile: { businessName: string; logoUrl?: string | null; description?: string | null; website?: string | null; category?: string | null },
  snapshot?: { businessName?: string | null; logoUrl?: string | null; description?: string | null; ctaUrl?: string | null; category?: string | null }
) {
  return {
    businessName: profile.businessName || snapshot?.businessName || "",
    logoUrl: profile.logoUrl ?? snapshot?.logoUrl ?? null,
    description: profile.description ?? snapshot?.description ?? null,
    website: profile.website ?? snapshot?.ctaUrl ?? null,
    category: profile.category ?? snapshot?.category ?? null,
  };
}
