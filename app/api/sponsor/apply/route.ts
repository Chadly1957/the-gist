import { getWorkspaceUrl } from "@/lib/workspace";
import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { normalizeUrl } from "@/lib/url";
import { sendSponsorPortalEmail } from "@/lib/sponsor-email";
import { personalCellData } from "@/lib/personal-cell";

export const dynamic = "force-dynamic";

export async function POST(req: NextRequest) {
  const body = await req.json();
  const { businessName, contactName, email, phone, website } = body;

  if (!businessName || !contactName || !email || !email.includes("@")) {
    return NextResponse.json({ error: "Business name, contact name, and valid email are required." }, { status: 400 });
  }

  const normalized = email.trim().toLowerCase();

  // One email can own several businesses: match the exact business.
  const existing = await prisma.sponsorProfile.findFirst({
    where: {
      email: normalized,
      businessName: { equals: businessName.trim(), mode: "insensitive" },
    },
    orderBy: { createdAt: "asc" },
  });
  const cell = personalCellData(body, existing, { preserveBlank: true });
  if (cell.error) return NextResponse.json({ error: cell.error }, { status: 400 });
  if (existing) {
    if (cell.data && Object.keys(cell.data).length > 0) {
      await prisma.sponsorProfile.update({ where: { id: existing.id }, data: cell.data });
    }
    const appUrl = await getWorkspaceUrl();
    const portalUrl = `${appUrl}/sponsor/portal?token=${existing.magicToken}`;
    await sendSponsorPortalEmail(normalized, existing.contactName, portalUrl);
    return NextResponse.json({
      message: "A profile already exists for this email. We've emailed you your portal link.",
      portalUrl,
    });
  }

  const profile = await prisma.sponsorProfile.create({
    data: {
      businessName: businessName.trim(),
      contactName: contactName.trim(),
      email: normalized,
      phone: phone?.trim() || null,
      ...cell.data,
      website: website ? normalizeUrl(website) : null,
    },
  });

  const appUrl = await getWorkspaceUrl();
  const portalUrl = `${appUrl}/sponsor/portal?token=${profile.magicToken}`;
  await sendSponsorPortalEmail(normalized, profile.contactName, portalUrl);

  return NextResponse.json({
    message: "Profile created! We've also emailed you your portal link.",
    portalUrl,
  });
}
