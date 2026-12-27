import { getWorkspace, getWorkspaceUrl } from "@/lib/workspace";
import { NextRequest, NextResponse } from "next/server";
import { basePrisma } from "@/lib/db-base";
import QRCode from "qrcode";
import { getPublishedDigestData } from "@/lib/deals/digest";
import { getGasPrices } from "@/lib/deals/gas";
import { intervalStart, isRefreshInterval } from "@/lib/coupons/intervals";
import { couponBookPurchaseHasAccess } from "@/lib/coupon-book";
import { ensureSeedMinis } from "@/lib/minis";
import { isPlusLaunched, recognizePlusBuyer } from "@/lib/plus-server";
import { PLUS_PRICES_CENTS } from "@/lib/plus";

export const dynamic = "force-dynamic";

// Reader dashboard data: the buyer's QR code (encodes the cashier URL),
// the coupon list, and per-coupon usage for one-time coupons.
export async function GET(req: NextRequest) {
  const token = new URL(req.url).searchParams.get("token");
  if (!token) return NextResponse.json({ error: "Token required." }, { status: 400 });

  const workspace = await getWorkspace();
  await ensureSeedMinis(workspace.id, workspace.slug);
  const plusLaunched = await isPlusLaunched(workspace.id);
  // Token-authenticated, so exact recognized Plus pricing is safe to show.
  async function plusPayload(email: string) {
    if (!plusLaunched) return { launched: false, isMember: false };
    const [recognition, membership] = await Promise.all([
      recognizePlusBuyer(workspace.id, email),
      basePrisma.plusMembership.findUnique({
        where: { workspaceId_email: { workspaceId: workspace.id, email: email.trim().toLowerCase() } },
        select: { plan: true, subscriptionStatus: true, currentPeriodEnd: true, cancelAtPeriodEnd: true },
      }),
    ]);
    return {
      launched: true,
      isMember: recognition.alreadyPlusActive,
      plan: membership?.plan ?? null,
      status: membership?.subscriptionStatus ?? null,
      currentPeriodEnd: membership?.currentPeriodEnd ? membership.currentPeriodEnd.toISOString() : null,
      cancelAtPeriodEnd: membership?.cancelAtPeriodEnd ?? false,
      liferDiscount: recognition.liferDiscount,
      monthlyCents: recognition.liferDiscount ? PLUS_PRICES_CENTS.monthlyLifer : PLUS_PRICES_CENTS.monthly,
      annualCents: recognition.liferDiscount ? PLUS_PRICES_CENTS.annualLifer : PLUS_PRICES_CENTS.annual,
      prorateCreditCents: recognition.prorateCreditCents,
    };
  }
  const purchaseSelect = {
    id: true,
    email: true,
    buyerToken: true,
    createdAt: true,
    isLifetime: true,
    accessUntil: true,
    subscriptionStatus: true,
    cancelAtPeriodEnd: true,
    stripeSubscriptionId: true,
    source: true,
  } as const;
  type PurchaseRow = {
    id: string;
    email: string;
    buyerToken: string;
    createdAt: Date;
    isLifetime: boolean;
    accessUntil: Date | null;
    subscriptionStatus: string | null;
    cancelAtPeriodEnd: boolean;
    stripeSubscriptionId: string | null;
    source: string;
  };

  // The stripped portal: owned guides, no book content. Guide-only owners
  // land here normally; a LAPSED annual owner lands here too, flagged
  // expired so the page offers renewal (not the Mini upgrade: their way
  // back is the plain $15/year renewal).
  async function strippedResponse(email: string, lapsed: PurchaseRow | null) {
    const owned = await basePrisma.miniPurchase.findMany({
      where: { workspaceId: workspace.id, email },
      include: { mini: true },
    });
    const seen = new Map<
      string,
      { id: string; slug: string; title: string; question: string; content: unknown; imageUrl: string | null }
    >();
    for (const row of owned) {
      if (row.mini.active) {
        seen.set(row.mini.id, {
          id: row.mini.id,
          slug: row.mini.slug,
          title: row.mini.title,
          question: row.mini.question,
          content: row.mini.content,
          imageUrl: row.mini.imageUrl,
        });
      }
    }
    const minis = Array.from(seen.values());
    return NextResponse.json({
      email,
      dealsLogoUrl: workspace.dealsLogoUrl,
      dealsEmailHeaderUrl: workspace.dealsEmailHeaderUrl,
      coupons: [],
      deals: { topPicks: [], retailers: [], weekLabel: "" },
      minis,
      plus: await plusPayload(email),
      access: {
        hasDeals: false,
        ownedMiniSlugs: minis.map((m) => m.slug),
        upgradePriceCents: lapsed || plusLaunched ? null : 1000,
        ...(lapsed
          ? {
              expired: true,
              accessUntil: lapsed.accessUntil ? lapsed.accessUntil.toISOString() : null,
            }
          : {}),
      },
    });
  }

  const tokenPurchase = await basePrisma.couponBookPurchase.findFirst({
    where: { workspaceId: workspace.id, magicToken: token, active: true },
    select: purchaseSelect,
  });
  // Access rule: lifetime OR paid-through date in the future. A lapsed
  // annual row keeps its token valid for the stripped portal + renewal.
  let purchase: PurchaseRow | null =
    tokenPurchase && couponBookPurchaseHasAccess(tokenPurchase) ? tokenPurchase : null;
  let lapsedPurchase: PurchaseRow | null =
    tokenPurchase && !couponBookPurchaseHasAccess(tokenPurchase) ? tokenPurchase : null;
  if (!purchase) {
    // Guide-only owners have no Deals purchase; their MiniPurchase token
    // opens the stripped portal (owned guides + upgrade card) instead.
    const miniTokenRow = await basePrisma.miniPurchase.findFirst({
      where: { workspaceId: workspace.id, magicToken: token },
      select: { email: true },
    });
    if (!miniTokenRow) {
      if (lapsedPurchase) return strippedResponse(lapsedPurchase.email, lapsedPurchase);
      return NextResponse.json({ error: "Invalid or expired link." }, { status: 404 });
    }
    const byEmail = await basePrisma.couponBookPurchase.findFirst({
      where: { workspaceId: workspace.id, email: miniTokenRow.email, active: true },
      select: purchaseSelect,
    });
    if (byEmail && couponBookPurchaseHasAccess(byEmail)) {
      purchase = byEmail;
    } else {
      if (byEmail && !lapsedPurchase) lapsedPurchase = byEmail;
      return strippedResponse(
        miniTokenRow.email,
        lapsedPurchase && lapsedPurchase.email === miniTokenRow.email ? lapsedPurchase : null,
      );
    }
  }

  const appUrl = await getWorkspaceUrl();

  const coupons = await basePrisma.coupon.findMany({
    where: { workspaceId: workspace.id, active: true },
    orderBy: [{ sortOrder: "asc" }, { createdAt: "asc" }],
    select: {
      id: true,
      businessName: true,
      title: true,
      description: true,
      terms: true,
      maxRedemptions: true,
      refreshInterval: true,
      onlineRedemption: true,
    },
  });

  const timeZone = workspace.timezone || "America/Chicago";
  const redemptionCounts = await basePrisma.couponRedemption.groupBy({
    by: ["couponId"],
    where: { workspaceId: workspace.id, purchaseId: purchase.id },
    _count: { couponId: true },
  });
  const usedCounts = Object.fromEntries(redemptionCounts.map((r) => [r.couponId, r._count.couponId]));

  // Renewing coupons: count only redemptions inside the current interval.
  const intervalCounts: Record<string, number> = {};
  const renewing = coupons.filter((c) => isRefreshInterval(c.refreshInterval));
  for (const c of renewing) {
    const start = intervalStart(c.refreshInterval as "daily" | "weekly" | "monthly", timeZone);
    intervalCounts[c.id] = await basePrisma.couponRedemption.count({
      where: { workspaceId: workspace.id, purchaseId: purchase.id, couponId: c.id, redeemedAt: { gte: start } },
    });
  }

  // This Week's Deals: latest published deal weeks + referral wallet links.
  const digestData = await getPublishedDigestData(workspace.id);
  const settingRows = await basePrisma.setting.findMany({ where: { workspaceId: workspace.id } });
  const settings = Object.fromEntries(settingRows.map((r) => [r.key, r.value]));

  const couponsWithQr = await Promise.all(
    coupons.map(async (c) => {
      const renewingInterval = isRefreshInterval(c.refreshInterval) ? c.refreshInterval : null;
      const usedUp = renewingInterval
        ? (intervalCounts[c.id] ?? 0) >= 1
        : c.maxRedemptions != null && (usedCounts[c.id] ?? 0) >= c.maxRedemptions;
      return {
      ...c,
      redemptionsByMe: usedCounts[c.id] ?? 0,
      usedUp,
      // Unique QR per coupon: scanned in store, or the link shared for email/online booking.
      redeemUrl: `${appUrl}/r/${purchase.buyerToken}/${c.id}`,
      qrDataUrl: await QRCode.toDataURL(`${appUrl}/r/${purchase.buyerToken}/${c.id}`, {
        width: 360,
        margin: 1,
      }),
      };
    })
  );

  const gas = await getGasPrices(workspace.id);

  // Deals owners see every active guide free; the portal renders them in
  // the Guides sections below the existing sections.
  const allMinis = await basePrisma.mini.findMany({
    where: { workspaceId: workspace.id, active: true },
    orderBy: { createdAt: "asc" },
    select: { id: true, slug: true, title: true, question: true, content: true, imageUrl: true },
  });

  return NextResponse.json({
    email: purchase.email,
    dealsLogoUrl: workspace.dealsLogoUrl,
    dealsEmailHeaderUrl: workspace.dealsEmailHeaderUrl,
    gas,
    coupons: couponsWithQr,
    deals: {
      topPicks: digestData.topPicks,
      retailers: digestData.retailers,
      weekLabel: digestData.weekLabel,
    },
    minis: allMinis,
    access: {
      hasDeals: true,
      ownedMiniSlugs: allMinis.map((m) => m.slug),
      upgradePriceCents: null,
    },
    // Plan state for the portal's subscription card: lifetime rows are
    // grandfathered (nothing to manage); annual rows show their
    // paid-through date, and Stripe-backed ones can cancel/resume.
    plus: await plusPayload(purchase.email),
    subscription: {
      source: purchase.source,
      isLifetime: purchase.isLifetime,
      status: purchase.subscriptionStatus,
      accessUntil: purchase.accessUntil ? purchase.accessUntil.toISOString() : null,
      cancelAtPeriodEnd: purchase.cancelAtPeriodEnd,
      managed: !!purchase.stripeSubscriptionId,
    },
    referrals: {
      rakuten: settings["deals_referral_rakuten"] || "",
      ibotta: settings["deals_referral_ibotta"] || "",
      note: settings["deals_referral_note"] || "",
    },
  });
}
