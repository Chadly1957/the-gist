import { NextRequest, NextResponse } from "next/server";
import { basePrisma } from "@/lib/db-base";
import { getAdminSession } from "@/lib/auth";
import { getWorkspace } from "@/lib/workspace";
import {
  PLUS_LAUNCHED_SETTING,
  PLUS_FOUNDING_OPEN_SETTING,
  PLUS_DINNER_CODE_SETTING,
  PLUS_DINNER_CODE_MONTH_SETTING,
  plusMembershipIsActive,
  nextPlusDrop,
  inPlusDrop,
} from "@/lib/plus";
import { getDinnerCode, isPlusFoundingOpen, isPlusLaunched, setPlusSetting } from "@/lib/plus-server";

export const dynamic = "force-dynamic";

// Admin > Plus for the current city: launch toggle, rotating Dinner Club
// code, member list, packing and email exports, and the comped-lifer
// exclusion flags Chad sets by hand. Nothing here emails anyone; Chad
// sends the monthly code email himself from the exported list.

function csvCell(value: string | null | undefined): string {
  const v = (value || "").replace(/"/g, '""');
  return `"${v}"`;
}

export async function GET(req: NextRequest) {
  const session = await getAdminSession();
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const workspace = await getWorkspace();
  const members = await basePrisma.plusMembership.findMany({
    where: { workspaceId: workspace.id },
    orderBy: { createdAt: "asc" },
  });
  const active = members.filter((m) => plusMembershipIsActive(m));

  const exportKind = req.nextUrl.searchParams.get("export");
  if (exportKind === "emails") {
    const csv = ["email,plan,joined", ...active.map((m) =>
      [csvCell(m.email), csvCell(m.plan), csvCell(m.createdAt.toISOString().slice(0, 10))].join(","),
    )].join("\n");
    return new NextResponse(csv, {
      headers: {
        "Content-Type": "text/csv",
        "Content-Disposition": `attachment; filename="gist-plus-members-${workspace.slug}.csv"`,
      },
    });
  }
  if (exportKind === "packing") {
    const drop = nextPlusDrop(new Date());
    const inDrop = active.filter((m) => inPlusDrop(m.createdAt, drop.year, drop.month));
    const csv = [
      "email,ship_name,ship_line1,ship_line2,ship_city,ship_state,ship_zip,plan,joined,drop",
      ...inDrop.map((m) =>
        [
          csvCell(m.email), csvCell(m.shipName), csvCell(m.shipLine1), csvCell(m.shipLine2),
          csvCell(m.shipCity), csvCell(m.shipState), csvCell(m.shipZip), csvCell(m.plan),
          csvCell(m.createdAt.toISOString().slice(0, 10)), csvCell(drop.label),
        ].join(","),
      ),
    ].join("\n");
    return new NextResponse(csv, {
      headers: {
        "Content-Type": "text/csv",
        "Content-Disposition": `attachment; filename="gist-plus-packing-${workspace.slug}.csv"`,
      },
    });
  }

  const [launched, foundingOpen, dinner, lifers] = await Promise.all([
    isPlusLaunched(workspace.id),
    isPlusFoundingOpen(workspace.id),
    getDinnerCode(workspace.id),
    basePrisma.couponBookPurchase.findMany({
      where: { workspaceId: workspace.id, isLifetime: true, active: true, source: { not: "plus" } },
      select: {
        id: true, email: true, stripeSessionId: true, pointsApplied: true,
        liferPricingExcluded: true, createdAt: true,
      },
      orderBy: { createdAt: "asc" },
    }),
  ]);
  const drop = nextPlusDrop(new Date());
  return NextResponse.json({
    city: workspace.area,
    launched,
    foundingOpen,
    dinnerCode: dinner.code,
    dinnerCodeMonth: dinner.month,
    nextDropLabel: drop.label,
    memberCount: members.length,
    activeCount: active.length,
    inNextDropCount: active.filter((m) => inPlusDrop(m.createdAt, drop.year, drop.month)).length,
    missingAddressCount: active.filter((m) => !m.shipLine1 || !m.shipZip).length,
    members: members.map((m) => ({
      id: m.id,
      email: m.email,
      displayName: m.displayName,
      nameOptOut: m.nameOptOut,
      plan: m.plan,
      liferDiscount: m.liferDiscount,
      prorateCreditCents: m.prorateCreditCents,
      status: m.subscriptionStatus,
      active: plusMembershipIsActive(m),
      currentPeriodEnd: m.currentPeriodEnd?.toISOString() ?? null,
      cancelAtPeriodEnd: m.cancelAtPeriodEnd,
      hasAddress: Boolean(m.shipLine1 && m.shipZip),
      joinedAt: m.createdAt.toISOString(),
    })),
    lifers: lifers.map((l) => ({
      id: l.id,
      email: l.email,
      // No Stripe session and no points usually means an admin comp.
      looksComped: !l.stripeSessionId && !l.pointsApplied,
      liferPricingExcluded: l.liferPricingExcluded,
      createdAt: l.createdAt.toISOString(),
    })),
  });
}

export async function POST(req: NextRequest) {
  const session = await getAdminSession();
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const workspace = await getWorkspace();
  const body = await req.json().catch(() => ({}));

  if (body.action === "setLaunched") {
    await setPlusSetting(workspace.id, PLUS_LAUNCHED_SETTING, body.launched ? "true" : "false");
    return NextResponse.json({ ok: true, launched: Boolean(body.launched) });
  }
  if (body.action === "setFoundingOpen") {
    await setPlusSetting(workspace.id, PLUS_FOUNDING_OPEN_SETTING, body.open ? "true" : "false");
    return NextResponse.json({ ok: true, foundingOpen: Boolean(body.open) });
  }
  if (body.action === "setDinnerCode") {
    const code = String(body.code || "").trim().slice(0, 60);
    const month = String(body.month || "").trim().slice(0, 40);
    await setPlusSetting(workspace.id, PLUS_DINNER_CODE_SETTING, code);
    await setPlusSetting(workspace.id, PLUS_DINNER_CODE_MONTH_SETTING, month);
    return NextResponse.json({ ok: true, code, month });
  }
  if (body.action === "setLiferExclusion") {
    const purchaseId = String(body.purchaseId || "");
    const purchase = await basePrisma.couponBookPurchase.findFirst({
      where: { id: purchaseId, workspaceId: workspace.id, isLifetime: true },
      select: { id: true },
    });
    if (!purchase) return NextResponse.json({ error: "Lifetime row not found." }, { status: 404 });
    await basePrisma.couponBookPurchase.update({
      where: { id: purchase.id },
      data: { liferPricingExcluded: body.excluded === true },
    });
    return NextResponse.json({ ok: true, excluded: body.excluded === true });
  }
  return NextResponse.json({ error: "Unknown action." }, { status: 400 });
}
