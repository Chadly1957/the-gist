import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { extractListingFromWebsite } from "@/lib/listing-autofill";

export const dynamic = "force-dynamic";

// Magic auto-fill: reads the business's own website and returns
// suggested listing fields. Nothing is saved here; the portal fills
// the form and the business reviews/edits before saving as usual.
// Auth is the same sponsor magic token as the rest of the portal.

const hits = new Map<string, number[]>();
const MAX_PER_HOUR = 20;

export async function POST(req: NextRequest) {
  const body = await req.json().catch(() => ({}));
  const token = typeof body.token === "string" ? body.token : "";
  const website = typeof body.website === "string" ? body.website.trim() : "";
  if (!token) return NextResponse.json({ error: "Token required." }, { status: 401 });
  if (!website) {
    return NextResponse.json({ error: "Enter your website first." }, { status: 400 });
  }
  const profile = await prisma.sponsorProfile.findUnique({
    where: { magicToken: token },
    select: { id: true },
  });
  if (!profile) return NextResponse.json({ error: "Invalid token." }, { status: 401 });

  const now = Date.now();
  const recent = (hits.get(profile.id) || []).filter((t) => now - t < 3600000);
  if (recent.length >= MAX_PER_HOUR) {
    return NextResponse.json(
      { error: "Auto-fill limit reached for this hour. Try again later." },
      { status: 429 }
    );
  }
  recent.push(now);
  hits.set(profile.id, recent);

  try {
    const result = await extractListingFromWebsite(website);
    const filled = Object.keys(result.fields);
    if (!filled.length) {
      return NextResponse.json(
        { error: "We could not find listing details on that website." },
        { status: 422 }
      );
    }
    return NextResponse.json({
      fields: result.fields,
      filled,
      sources: result.sources,
      aiUsed: result.aiUsed,
      aiStatus: result.aiStatus,
    });
  } catch (err) {
    const message =
      err instanceof Error ? err.message : "Auto-fill could not read that website.";
    return NextResponse.json({ error: message }, { status: 422 });
  }
}
