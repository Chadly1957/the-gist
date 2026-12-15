import { NextRequest, NextResponse } from "next/server";
import { basePrisma } from "@/lib/db-base";
import { getEmailClient } from "@/lib/email";
import { escapeHtml } from "@/lib/html";
import { packageByKey } from "@/lib/packages";
import {
  placementBelongsToProfile,
  placementEditable,
  readPlacementEdit,
  validatePlacementEdit,
} from "@/lib/portal-package";
import { ownPackageClients } from "@/lib/portal-package-data";

export const dynamic = "force-dynamic";

// Portal package actions (Dec 2026). Identity is the sponsor magic
// token; every query is scoped to that profile's workspace and either
// their sponsorId or their exact business name for manually assigned
// placements. Two actions:
// - apply: an existing business applies for a Decatur package from its
//   portal. Application only, never self-serve checkout; Chad checks
//   capacity and category, then invoices. Nothing is charged here.
// - edit_placement: propose new copy/link/image for an ad assigned to
//   them. Stored as pending; the live ad does not change until Chad
//   approves in Admin > Packages. Dates and counts are not editable.
const OWNER_EMAIL = "chad@thegistdecatur.com";

function str(v: unknown, max: number): string {
  return typeof v === "string" ? v.trim().slice(0, max) : "";
}

export async function POST(req: NextRequest) {
  const body = await req.json().catch(() => ({}));
  const token = str(body.token, 200);
  if (!token) return NextResponse.json({ error: "Token required." }, { status: 401 });
  const profile = await basePrisma.sponsorProfile.findUnique({
    where: { magicToken: token },
  });
  if (!profile) return NextResponse.json({ error: "Invalid or expired link." }, { status: 404 });
  const workspace = await basePrisma.workspace.findUnique({
    where: { id: profile.workspaceId },
    select: { slug: true },
  });
  const action = str(body.action, 40);

  if (action === "apply") {
    if (workspace?.slug !== "decatur") {
      return NextResponse.json(
        { error: "Advertising packages are launching in Decatur first. Effingham packages are not open yet." },
        { status: 400 }
      );
    }
    const def = packageByKey(str(body.packageKey, 40));
    if (!def) return NextResponse.json({ error: "Pick a package." }, { status: 400 });

    // One open application per business per package: re-applying returns
    // the existing one instead of stacking duplicates for Chad.
    const existing = await basePrisma.packageApplication.findFirst({
      where: {
        workspaceId: profile.workspaceId,
        sponsorId: profile.id,
        packageKey: def.key,
        status: { in: ["new", "approved"] },
      },
      orderBy: { createdAt: "desc" },
    });
    if (existing) {
      return NextResponse.json({ ok: true, id: existing.id, alreadyApplied: true });
    }
    // Already on this package? Applying again is an upgrade conversation,
    // not a duplicate client. Surface it instead of creating noise.
    const clients = await ownPackageClients(profile);
    const liveSame = clients.find(
      (c) => c.packageKey === def.key && ["pending_payment", "active", "past_due"].includes(c.status)
    );
    if (liveSame) {
      return NextResponse.json(
        { error: `You are already on ${def.name}. Message Chad if you want to change anything about it.` },
        { status: 400 }
      );
    }

    const application = await basePrisma.packageApplication.create({
      data: {
        workspaceId: profile.workspaceId,
        sponsorId: profile.id,
        packageKey: def.key,
        businessName: profile.businessName,
        contactName: profile.contactName,
        email: profile.email.toLowerCase(),
        category: str(body.category, 80) || profile.category || null,
        goal: str(body.goal, 1000) || null,
        offer: str(body.offer, 1000) || null,
        desiredStart: str(body.desiredStart, 40) || null,
        assetsReady: body.assetsReady === true,
        notes: "Applied from sponsor portal.",
      },
      select: { id: true },
    });

    try {
      const rows = await basePrisma.setting.findMany({
        where: { workspaceId: profile.workspaceId },
      });
      const settings = Object.fromEntries(rows.map((r) => [r.key, r.value]));
      const client = await getEmailClient(settings);
      if (client) {
        await client.sendEmail({
          to: OWNER_EMAIL,
          subject: `Package application: ${profile.businessName} (${def.name})`,
          htmlBody: `
            <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif; max-width: 560px; margin: 0 auto; padding: 24px;">
              <h2 style="margin: 0 0 12px; color: #111827;">New package application from the sponsor portal</h2>
              <p style="color: #374151; font-size: 14px; line-height: 1.6;">
                <strong>Package:</strong> ${escapeHtml(def.name)}<br/>
                <strong>Business:</strong> ${escapeHtml(profile.businessName)}<br/>
                <strong>Contact:</strong> ${escapeHtml(profile.contactName)} (${escapeHtml(profile.email)})<br/>
                <strong>Category:</strong> ${escapeHtml(str(body.category, 80) || profile.category || "Not provided")}<br/>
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
      console.error("Failed to send portal package application email:", err);
    }
    return NextResponse.json({ ok: true, id: application.id });
  }

  if (action === "edit_placement") {
    const placementId = str(body.placementId, 80);
    if (!placementId) return NextResponse.json({ error: "Pick an ad to edit." }, { status: 400 });
    const placement = await basePrisma.placementEntry.findUnique({
      where: { id: placementId },
    });
    const clients = await ownPackageClients(profile);
    if (
      !placement ||
      !placementBelongsToProfile(placement, profile, clients.map((c) => c.id))
    ) {
      return NextResponse.json({ error: "That ad is not assigned to your business." }, { status: 404 });
    }
    const today = new Date().toISOString().slice(0, 10);
    if (!placementEditable(placement.status, placement.date, today)) {
      return NextResponse.json(
        { error: "This ad has already run or been closed, so it can no longer be edited." },
        { status: 400 }
      );
    }
    const fields = readPlacementEdit(body);
    const error = validatePlacementEdit(placement.format, fields);
    if (error) return NextResponse.json({ error }, { status: 400 });

    await basePrisma.placementEntry.update({
      where: { id: placement.id },
      data: {
        pendingHeadline: fields.headline || null,
        pendingBody: fields.body,
        pendingCtaLabel: fields.ctaLabel || null,
        pendingCtaUrl: fields.ctaUrl || null,
        pendingImageUrl: fields.imageUrl || null,
        editStatus: "pending",
        editSubmittedAt: new Date(),
      },
    });
    if (placement.packageClientId) {
      await basePrisma.packageLedgerEvent.create({
        data: {
          workspaceId: profile.workspaceId,
          packageClientId: placement.packageClientId,
          businessName: profile.businessName,
          kind: "placement_edit_submitted",
          detail: `Client proposed an edit to their ${placement.format} placement on ${placement.date} from the portal. Awaiting Chad approval.`,
        },
      }).catch(() => {});
    }
    return NextResponse.json({ ok: true, editStatus: "pending" });
  }

  return NextResponse.json({ error: "Unknown action." }, { status: 400 });
}
