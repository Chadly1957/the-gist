import { NextRequest, NextResponse } from "next/server";
import { getAdminSession } from "@/lib/auth";
import { getWorkspaceUrl } from "@/lib/workspace";
import { sendCommunityBoardConfirmation } from "@/lib/sponsor-week-email";
import { createOrUpdateCommunityListing } from "@/lib/community-listing";

export const dynamic = "force-dynamic";

// Admin Add business (Admin > Sponsors > Spotlights, 2026-12-29):
// Chad creates a free Community Partner listing by hand instead of
// using the reader-facing signup page. Same creation path as that
// signup (lib/community-listing.ts), in whichever workspace the admin
// panel is switched to. Differences are deliberate: Chad picks the
// status (active default, pending to hold it back), and no email goes
// to the business unless he checks the box.
export async function POST(req: NextRequest) {
  const session = await getAdminSession();
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const body = await req.json().catch(() => null);
  if (!body || typeof body !== "object") {
    return NextResponse.json({ error: "Invalid request." }, { status: 400 });
  }

  const result = await createOrUpdateCommunityListing(body);
  if ("error" in result) {
    return NextResponse.json({ error: result.error }, { status: 400 });
  }
  const { profile, listing, profileCreated, listingCreated } = result;

  let confirmationSent = false;
  if (body.sendConfirmationEmail === true) {
    const appUrl = await getWorkspaceUrl();
    await sendCommunityBoardConfirmation({
      to: profile.email,
      contactName: profile.contactName,
      businessName: profile.businessName,
      portalUrl: `${appUrl}/sponsor/portal?token=${profile.magicToken}`,
    });
    confirmationSent = true;
  }

  return NextResponse.json({
    listing: {
      id: listing.id,
      businessName: listing.businessName,
      status: listing.status,
      category: listing.category,
    },
    profileId: profile.id,
    profileCreated,
    listingCreated,
    confirmationSent,
  });
}
