import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { getAdminSession } from "@/lib/auth";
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


export async function PATCH(req: NextRequest, { params }: { params: { id: string } }) {
  const session = await getAdminSession();
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const body = await req.json();
  const { status, businessName, logoUrl, description, ctaLabel, ctaUrl, category } = body;

  if (typeof description === "string" && description.length > 300) {
    return NextResponse.json({ error: "Description must be 300 characters or less." }, { status: 400 });
  }

  const listing = await prisma.spotlightListing.findUnique({ where: { id: params.id } });
  if (!listing) return NextResponse.json({ error: "Listing not found." }, { status: 404 });

  const data: Record<string, unknown> = {};
  if (status) {
    data.status = status;
    if (status === "approved") data.approvedAt = new Date();
  }
  if (businessName !== undefined) data.businessName = businessName;
  if (logoUrl !== undefined) data.logoUrl = logoUrl;
  if (description !== undefined) data.description = description;
  if (ctaLabel !== undefined) data.ctaLabel = ctaLabel;
  if (ctaUrl !== undefined) data.ctaUrl = ctaUrl;
  if (category !== undefined) data.category = isPartnerCategory(category) ? category : null;

  // Admin edits write the PROFILE (single source of truth) for the
  // business fields and keep the listing's snapshot in sync (legacy
  // columns, see schema). Only status/ctaLabel live on the listing
  // itself.
  const profileData: Record<string, unknown> = {};
  if (businessName !== undefined) profileData.businessName = businessName;
  if (logoUrl !== undefined) profileData.logoUrl = logoUrl;
  if (description !== undefined) profileData.description = description;
  if (ctaUrl !== undefined) profileData.website = ctaUrl;
  if (category !== undefined) profileData.category = isPartnerCategory(category) ? category : null;
  const rich = richProfileData(body);
  if (rich.error) return NextResponse.json({ error: rich.error }, { status: 400 });
  Object.assign(profileData, rich.data);
  if (Object.keys(profileData).length > 0) {
    try {
      await prisma.sponsorProfile.update({ where: { id: listing.sponsorId }, data: profileData });
    } catch (e: any) {
      if (e && e.code === "P2002") return NextResponse.json({ error: "That listing URL is already taken." }, { status: 409 });
      throw e;
    }
  }

  const updated = await prisma.spotlightListing.update({
    where: { id: params.id },
    data,
  });

  return NextResponse.json({ listing: updated });
}

export async function DELETE(req: NextRequest, { params }: { params: { id: string } }) {
  const session = await getAdminSession();
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  await prisma.spotlightListing.delete({ where: { id: params.id } });
  return NextResponse.json({ ok: true });
}
