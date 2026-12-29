import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { getAdminSession } from "@/lib/auth";
import { extractListingFromWebsite } from "@/lib/listing-autofill";

export const dynamic = "force-dynamic";

// Magic auto-fill: reads the business's own website and returns
// suggested listing fields. Nothing is saved here; the form fills and
// the business reviews/edits before saving as usual.
// Three callers, one shared extraction: the sponsor portal (magic
// token, 20/hour per business), the public /sponsor signup form (no
// account yet, stricter 5/hour per IP), and the admin Add business
// form (Admin > Sponsors > Spotlights, admin session, 60/hour so a
// batch of manual adds never hits the public cap). Returns fields
// only, writes nothing server-side. SSRF guards live in
// lib/listing-autofill.ts.

const hits = new Map<string, number[]>();
const TOKEN_MAX_PER_HOUR = 20;
const IP_MAX_PER_HOUR = 5;
const ADMIN_MAX_PER_HOUR = 60;

function rateLimited(key: string, max: number): boolean {
  const now = Date.now();
  const recent = (hits.get(key) || []).filter((t) => now - t < 3600000);
  if (recent.length >= max) return true;
  recent.push(now);
  hits.set(key, recent);
  return false;
}

export async function POST(req: NextRequest) {
  const body = await req.json().catch(() => ({}));
  const token = typeof body.token === "string" ? body.token : "";
  const website = typeof body.website === "string" ? body.website.trim() : "";
  const facebookUrl = typeof body.facebookUrl === "string" ? body.facebookUrl.trim() : "";
  if (!website) {
    return NextResponse.json({ error: "Enter your website first." }, { status: 400 });
  }

  // Admin session wins over token/IP limits: Chad adding businesses
  // by hand is trusted, just capped against a runaway loop.
  const adminSession = await getAdminSession().catch(() => null);
  if (adminSession) {
    if (rateLimited("admin", ADMIN_MAX_PER_HOUR)) {
      return NextResponse.json(
        { error: "Auto-fill limit reached for this hour. Try again later." },
        { status: 429 }
      );
    }
  } else if (token) {
    const profile = await prisma.sponsorProfile.findUnique({
      where: { magicToken: token },
      select: { id: true },
    });
    if (!profile) return NextResponse.json({ error: "Invalid token." }, { status: 401 });
    if (rateLimited(`profile:${profile.id}`, TOKEN_MAX_PER_HOUR)) {
      return NextResponse.json(
        { error: "Auto-fill limit reached for this hour. Try again later." },
        { status: 429 }
      );
    }
  } else {
    const ip =
      req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ||
      req.headers.get("x-real-ip") ||
      "unknown";
    if (rateLimited(`ip:${ip}`, IP_MAX_PER_HOUR)) {
      return NextResponse.json(
        { error: "Auto-fill limit reached for this hour. Try again later, or fill the form in by hand." },
        { status: 429 }
      );
    }
  }

  try {
    const result = await extractListingFromWebsite(website, { facebookUrl });
    const filled = Object.keys(result.fields).filter((k) => k !== "logoSource");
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
