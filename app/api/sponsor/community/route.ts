import { getWorkspaceUrl } from "@/lib/workspace";
import { NextRequest, NextResponse } from "next/server";
import { sendCommunityBoardConfirmation } from "@/lib/sponsor-week-email";
import { optInSponsorToNewsletter } from "@/lib/sponsor-newsletter-optin";
import { createOrUpdateCommunityListing } from "@/lib/community-listing";

export const dynamic = "force-dynamic";

// Free Community Board signup: instant acceptance, immediately in
// rotation. Creation itself is shared with the admin Add business
// form (lib/community-listing.ts); this route owns only the reader
// side effects: newsletter opt-in and the confirmation email with the
// portal link. Status is never taken from the public body.
export async function POST(req: NextRequest) {
  const body = await req.json();
  const { status: _ignoredStatus, ...signupBody } = body ?? {};

  const result = await createOrUpdateCommunityListing(signupBody);
  if ("error" in result) {
    return NextResponse.json({ error: result.error }, { status: 400 });
  }
  const { profile, listing } = result;

  const appUrl = await getWorkspaceUrl();
  const portalUrl = `${appUrl}/sponsor/portal?token=${profile.magicToken}`;

  // Newsletter opt-in is explicit consent from the checkbox. It must
  // never fail the signup.
  if (body.subscribeNewsletter === true) {
    try {
      await optInSponsorToNewsletter(String(body.email).trim().toLowerCase(), String(body.contactName).trim());
    } catch (err) {
      console.error("sponsor newsletter opt-in error:", err);
    }
  }

  await sendCommunityBoardConfirmation({
    to: profile.email,
    contactName: profile.contactName,
    businessName: profile.businessName,
    portalUrl,
  });

  return NextResponse.json({ listingId: listing.id, token: profile.magicToken, portalUrl });
}
