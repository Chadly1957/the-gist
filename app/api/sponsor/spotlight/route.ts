import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { isPartnerCategory } from "@/lib/partner-categories";

export const dynamic = "force-dynamic";

// Rich directory profile fields (Phase 1): only written when the caller
// sends them, so older flows can never wipe a business's page content.
const RICH_FIELDS = ["slug","coverUrl","gallery","aboutLong","offerings","hours","address","publicPhone","facebookUrl","instagramUrl","badges","currentOffer"] as const;
function richProfileData(body: Record<string, unknown>): { data?: Record<string, string | null>; error?: string } {
  const data: Record<string, string | null> = {};
  for (const f of RICH_FIELDS) {
    if (body[f] === undefined) continue;
    const v = typeof body[f] === "string" ? (body[f] as string).trim() : "";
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


export async function POST(req: NextRequest) {
  const body = await req.json();
  const { token, businessName, description, ctaUrl, ctaLabel, logoUrl, category } = body;

  if (!token) return NextResponse.json({ error: "Token required." }, { status: 401 });

  const profile = await prisma.sponsorProfile.findUnique({ where: { magicToken: token } });
  if (!profile) return NextResponse.json({ error: "Invalid token." }, { status: 401 });

  // One live listing per business (added 2026-11-07): if this sponsor
  // already has a listing that is pending or public, never create a
  // second one, because duplicate listings show the business twice in
  // the directory and the newsletter rotation. The portal turns this
  // 409 into an "edit your existing listing" redirect. An expired
  // listing does not block a fresh one.
  const existingListing = await prisma.spotlightListing.findFirst({
    where: { sponsorId: profile.id, status: { in: ["pending", "approved", "active"] } },
    orderBy: { createdAt: "desc" },
  });
  if (existingListing) {
    return NextResponse.json(
      {
        error:
          "You already have a business listing. Edit your existing listing instead of creating a new one.",
        code: "existing_listing",
        listing: existingListing,
      },
      { status: 409 }
    );
  }

  if (!businessName || !description || !ctaUrl) {
    return NextResponse.json({ error: "Business name, description, and CTA URL are required." }, { status: 400 });
  }

  if (description.length > 300) {
    return NextResponse.json({ error: "Description must be 300 characters or less." }, { status: 400 });
  }

  if (category !== undefined && category !== null && !isPartnerCategory(category)) {
    return NextResponse.json({ error: "That category is not on the list." }, { status: 400 });
  }

  // The profile is the single source of truth for the business's public
  // info: the listing creation writes it there, and the listing itself
  // keeps a snapshot of the same values (legacy columns, see schema).
  const rich = richProfileData(body);
  if (rich.error) return NextResponse.json({ error: rich.error }, { status: 400 });
  await prisma.sponsorProfile.update({
    where: { id: profile.id },
    data: {
      ...rich.data,
      businessName: businessName.trim(),
      description: description.trim(),
      logoUrl: logoUrl?.trim() || null,
      website: ctaUrl.trim(),
      category: isPartnerCategory(category) ? category : null,
    },
  });

  const listing = await prisma.spotlightListing.create({
    data: {
      sponsorId: profile.id,
      businessName: businessName.trim(),
      description: description.trim(),
      ctaUrl: ctaUrl.trim(),
      ctaLabel: ctaLabel?.trim() || "Visit Website",
      logoUrl: logoUrl?.trim() || null,
      category: isPartnerCategory(category) ? category : null,
    },
  });

  return NextResponse.json({ listing });
}

export async function PATCH(req: NextRequest) {
  const body = await req.json();
  const { token, id, businessName, description, ctaUrl, ctaLabel, logoUrl, category } = body;

  if (!token || !id) return NextResponse.json({ error: "Token and listing ID required." }, { status: 400 });

  const profile = await prisma.sponsorProfile.findUnique({ where: { magicToken: token } });
  if (!profile) return NextResponse.json({ error: "Invalid token." }, { status: 401 });

  const existing = await prisma.spotlightListing.findFirst({ where: { id, sponsorId: profile.id } });
  if (!existing) return NextResponse.json({ error: "Listing not found." }, { status: 404 });

  if (!businessName || !description || !ctaUrl) {
    return NextResponse.json({ error: "Business name, description, and CTA URL are required." }, { status: 400 });
  }
  if (description.length > 300) {
    return NextResponse.json({ error: "Description must be 300 characters or less." }, { status: 400 });
  }
  if (category !== undefined && category !== null && !isPartnerCategory(category)) {
    return NextResponse.json({ error: "That category is not on the list." }, { status: 400 });
  }

  // Edit writes the PROFILE (single source of truth) and keeps the
  // listing's snapshot in sync (legacy columns, see schema). The
  // category rule is shared: changes only when the caller sends the
  // field, so flows that do not know about it (like the signup logo
  // attach) can never wipe an existing category.
  const profileData: {
    businessName: string;
    description: string;
    website: string;
    logoUrl: string | null;
    category?: string | null;
  } = {
    businessName: businessName.trim(),
    description: description.trim(),
    website: ctaUrl.trim(),
    logoUrl: logoUrl?.trim() || null,
  };
  if (category !== undefined) {
    profileData.category = isPartnerCategory(category) ? category : null;
  }
  const rich = richProfileData(body);
  if (rich.error) return NextResponse.json({ error: rich.error }, { status: 400 });
  Object.assign(profileData, rich.data);
  try {
    await prisma.sponsorProfile.update({ where: { id: profile.id }, data: profileData });
  } catch (e: any) {
    if (e && e.code === "P2002") return NextResponse.json({ error: "That listing URL is already taken." }, { status: 409 });
    throw e;
  }

  const updated = await prisma.spotlightListing.update({
    where: { id },
    data: {
      businessName: businessName.trim(),
      description: description.trim(),
      ctaUrl: ctaUrl.trim(),
      ctaLabel: ctaLabel?.trim() || "Visit Website",
      logoUrl: logoUrl?.trim() || null,
      // Category changes only when the caller sends the field, so flows
      // that do not know about it (like the signup logo attach) can never
      // wipe an existing category.
      ...(category !== undefined
        ? { category: isPartnerCategory(category) ? category : null }
        : {}),
    },
  });

  return NextResponse.json({ listing: updated });
}
