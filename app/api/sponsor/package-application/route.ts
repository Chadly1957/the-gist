import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { getWorkspace } from "@/lib/workspace";
import { getEmailClient } from "@/lib/email";
import { escapeHtml } from "@/lib/html";
import { PACKAGES } from "@/lib/packages";

export const dynamic = "force-dynamic";

// Package application (Decatur packages Phase 1). Packages are sold by
// application, not self-serve checkout: the application is stored for
// Chad in Admin > Packages and emailed to him, and he checks the
// placement calendar and category before sending an invoice through
// the existing admin invoicing. Decatur only; Effingham gets a clear
// not-yet answer instead of Decatur pricing.
const OWNER_EMAIL = "chad@thegistdecatur.com";
const ALLOWED_KEYS: Record<string, string> = {
  ...Object.fromEntries(PACKAGES.map((p) => [p.key, p.name])),
  compact_single: "Solo Community Partner Spotlight (single issue)",
  featured_single: "Single Featured Ad",
  offer_wall: "Welcome Offer Wall",
};

function str(v: unknown, max: number): string {
  return typeof v === "string" ? v.trim().slice(0, max) : "";
}

export async function POST(req: NextRequest) {
  const workspace = await getWorkspace();
  if (workspace.slug !== "decatur") {
    return NextResponse.json(
      { error: "Advertising packages are launching in Decatur first. Effingham packages are not open yet." },
      { status: 400 }
    );
  }
  const body = await req.json().catch(() => ({}));
  const packageKey = str(body.packageKey, 40);
  const businessName = str(body.businessName, 120);
  const contactName = str(body.contactName, 120);
  const email = str(body.email, 200).toLowerCase();
  if (!ALLOWED_KEYS[packageKey]) {
    return NextResponse.json({ error: "Pick a package." }, { status: 400 });
  }
  if (!businessName || !contactName || !email.includes("@")) {
    return NextResponse.json({ error: "Business name, your name, and a valid email are required." }, { status: 400 });
  }

  const application = await prisma.packageApplication.create({
    data: {
      workspaceId: workspace.id,
      packageKey,
      businessName,
      contactName,
      email,
      category: str(body.category, 80) || null,
      goal: str(body.goal, 1000) || null,
      offer: str(body.offer, 1000) || null,
      desiredStart: str(body.desiredStart, 40) || null,
      assetsReady: body.assetsReady === true,
    },
    select: { id: true },
  });

  // Notify Chad. A mail failure never loses the application; it is
  // already stored and visible in Admin > Packages.
  try {
    const rows = await prisma.setting.findMany();
    const settings = Object.fromEntries(rows.map((r) => [r.key, r.value]));
    const client = await getEmailClient(settings);
    if (client) {
      await client.sendEmail({
        to: OWNER_EMAIL,
        subject: `Package application: ${businessName} (${ALLOWED_KEYS[packageKey]})`,
        htmlBody: `
          <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif; max-width: 560px; margin: 0 auto; padding: 24px;">
            <h2 style="margin: 0 0 12px; color: #111827;">New package application</h2>
            <p style="color: #374151; font-size: 14px; line-height: 1.6;">
              <strong>Package:</strong> ${escapeHtml(ALLOWED_KEYS[packageKey])}<br/>
              <strong>Business:</strong> ${escapeHtml(businessName)}<br/>
              <strong>Contact:</strong> ${escapeHtml(contactName)} (${escapeHtml(email)})<br/>
              <strong>Category:</strong> ${escapeHtml(str(body.category, 80) || "Not provided")}<br/>
              <strong>Desired start:</strong> ${escapeHtml(str(body.desiredStart, 40) || "Not provided")}<br/>
              <strong>Assets ready:</strong> ${body.assetsReady === true ? "Yes" : "Not yet"}<br/>
              <strong>Goal:</strong> ${escapeHtml(str(body.goal, 1000) || "Not provided")}<br/>
              <strong>Offer:</strong> ${escapeHtml(str(body.offer, 1000) || "Not provided")}
            </p>
            <p style="color: #6b7280; font-size: 13px;">Check the placement calendar and category in Admin, Packages, then invoice through Admin, Sponsors if it fits. Nothing has been charged.</p>
          </div>`,
      });
    }
  } catch (err) {
    console.error("Failed to send package application email:", err);
  }

  return NextResponse.json({ ok: true, id: application.id });
}
