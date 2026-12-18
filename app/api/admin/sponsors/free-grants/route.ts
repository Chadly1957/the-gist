import { NextRequest, NextResponse } from "next/server";
import { getAdminSession } from "@/lib/auth";
import { basePrisma } from "@/lib/db-base";
import { getWorkspace } from "@/lib/workspace";
import { STARRED_LIVE_STATUSES, STARRED_MAX_SPOTS } from "@/lib/starred-board";
import { PREMIUM_LIVE_STATUSES } from "@/lib/premium-directory";
import { classifyGrant, decideToggle, FreeGrantKind } from "@/lib/free-grants";

export const dynamic = "force-dynamic";

// POST /api/admin/sponsors/free-grants { spotlightId, kind, on }
// Free-grant toggles (Chad, Dec 18, 2026): toggle free Starred or free
// Premium Directory on/off per business. No date ranges, no expiry.
// On creates a $0 active subscription row with no Stripe fields and no
// currentPeriodEnd; off cancels that granted row immediately. Paid and
// package-included rows are never created over or cancelled here.
// Starred respects the 5-per-city cap, checked inside a transaction
// holding a row lock on the workspace (same pattern as starred
// checkout), so two toggles cannot both take the last spot.
export async function POST(req: NextRequest) {
  const session = await getAdminSession();
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const body = await req.json().catch(() => ({}));
  const spotlightId = typeof body.spotlightId === "string" ? body.spotlightId : "";
  const kind: FreeGrantKind | null =
    body.kind === "starred" || body.kind === "premium" ? body.kind : null;
  const on = body.on === true;
  if (!spotlightId || !kind) {
    return NextResponse.json({ error: "Listing and grant kind required." }, { status: 400 });
  }

  const workspace = await getWorkspace();
  const workspaceId = workspace.id;
  const label = kind === "starred" ? "Starred" : "Premium Directory";

  try {
    const result = await basePrisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM "Workspace" WHERE id = ${workspaceId} FOR UPDATE`;

      const listing = await tx.spotlightListing.findFirst({
        where: { id: spotlightId, workspaceId },
        include: { sponsor: { select: { id: true, businessName: true } } },
      });
      if (!listing) throw new Error("Listing not found in this city.");

      const liveWhere =
        kind === "starred"
          ? { workspaceId, spotlightId, status: { in: [...STARRED_LIVE_STATUSES] } }
          : { workspaceId, spotlightId, status: { in: [...PREMIUM_LIVE_STATUSES] } };
      const row =
        kind === "starred"
          ? await tx.starredBoardSubscription.findFirst({ where: liveWhere, orderBy: { createdAt: "asc" } })
          : await tx.premiumDirectorySubscription.findFirst({ where: liveWhere, orderBy: { createdAt: "asc" } });

      // Package-included rows are $0 too; identify them so the toggle
      // never cancels a package entitlement.
      const packageClients = await tx.packageClient.findMany({
        where: { workspaceId },
        select: { premiumSubscriptionId: true, starredSubscriptionId: true },
      });
      const packageIds: string[] = [];
      for (const c of packageClients) {
        const id = kind === "starred" ? c.starredSubscriptionId : c.premiumSubscriptionId;
        if (id) packageIds.push(id);
      }

      const starredTaken =
        kind === "starred"
          ? await tx.starredBoardSubscription.count({
              where: { workspaceId, status: { in: [...STARRED_LIVE_STATUSES] } },
            })
          : 0;

      const decision = decideToggle({
        kind,
        on,
        row,
        packageSubscriptionIds: packageIds,
        starredTaken,
        starredMax: STARRED_MAX_SPOTS,
      });

      if (decision.action === "blocked") {
        return { status: 409, payload: { error: decision.reason } };
      }
      if (decision.action === "noop") {
        return {
          status: 200,
          payload: { ok: true, changed: false, source: classifyGrant(row, packageIds), message: decision.reason },
        };
      }

      const now = new Date();
      let rowId: string;
      if (decision.action === "create") {
        const data = {
          workspaceId,
          spotlightId,
          sponsorId: listing.sponsorId,
          status: "active",
          monthlyAmountCents: 0,
          startedAt: now,
          currentPeriodEnd: null,
        };
        const created =
          kind === "starred"
            ? await tx.starredBoardSubscription.create({ data })
            : await tx.premiumDirectorySubscription.create({ data });
        rowId = created.id;
      } else {
        rowId = decision.rowId;
        const data = { status: "cancelled", cancelledAt: now, cancelAtPeriodEnd: false };
        if (kind === "starred") {
          await tx.starredBoardSubscription.update({ where: { id: rowId }, data });
        } else {
          await tx.premiumDirectorySubscription.update({ where: { id: rowId }, data });
        }
      }

      // Audit trail in the existing ledger table (packageClientId null:
      // this grant is not tied to a package).
      await tx.packageLedgerEvent.create({
        data: {
          workspaceId,
          packageClientId: null,
          businessName: listing.sponsor.businessName,
          kind: on ? "free_grant_on" : "free_grant_off",
          detail: `Free ${label} toggled ${on ? "on" : "off"} in Admin > Sponsors for ${listing.sponsor.businessName} (${workspace.name}). Subscription ${rowId}.`,
        },
      });

      return {
        status: 200,
        payload: {
          ok: true,
          changed: true,
          source: on ? "free" : "none",
          message: `Free ${label} is now ${on ? "on" : "off"} for ${listing.sponsor.businessName}.`,
        },
      };
    });

    return NextResponse.json(result.payload, { status: result.status });
  } catch (err) {
    const msg = err instanceof Error ? err.message : "Could not update the free grant.";
    if (msg === "Listing not found in this city.") {
      return NextResponse.json({ error: msg }, { status: 404 });
    }
    console.error("[admin/sponsors/free-grants] failed:", err);
    return NextResponse.json({ error: "Could not update the free grant. Please try again." }, { status: 502 });
  }
}
