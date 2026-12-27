import { basePrisma } from "@/lib/db-base";
import { couponBookPurchaseHasAccess } from "@/lib/coupon-book";
import {
  PLUS_LAUNCHED_SETTING,
  PLUS_FOUNDING_OPEN_SETTING,
  PLUS_DINNER_CODE_SETTING,
  PLUS_DINNER_CODE_MONTH_SETTING,
  prorateCreditCents,
  plusMembershipIsActive,
  plusRollName,
  type PlusPlan,
} from "@/lib/plus";

// Server-only Gist Plus helpers. The launch flag is per city and defaults
// OFF: until Chad flips it in Admin > Plus, every public surface keeps
// selling standalone Deals exactly as before, and Plus checkout refuses.

export async function getPlusSetting(workspaceId: string, key: string): Promise<string | null> {
  const row = await basePrisma.setting.findUnique({
    where: { workspaceId_key: { workspaceId, key } },
    select: { value: true },
  });
  return row?.value ?? null;
}

export async function setPlusSetting(workspaceId: string, key: string, value: string) {
  await basePrisma.setting.upsert({
    where: { workspaceId_key: { workspaceId, key } },
    update: { value },
    create: { workspaceId, key, value },
  });
}

export async function isPlusLaunched(workspaceId: string): Promise<boolean> {
  return (await getPlusSetting(workspaceId, PLUS_LAUNCHED_SETTING)) === "true";
}

// Founding window: open by default. Chad closes it in Admin > Plus when
// the founding year offer ends; annual checkout then refuses until a
// regular annual price is set in code, monthly continues untouched.
export async function isPlusFoundingOpen(workspaceId: string): Promise<boolean> {
  return (await getPlusSetting(workspaceId, PLUS_FOUNDING_OPEN_SETTING)) !== "false";
}

export async function getDinnerCode(workspaceId: string): Promise<{ code: string | null; month: string | null }> {
  const [code, month] = await Promise.all([
    getPlusSetting(workspaceId, PLUS_DINNER_CODE_SETTING),
    getPlusSetting(workspaceId, PLUS_DINNER_CODE_MONTH_SETTING),
  ]);
  return { code: code?.trim() ? code.trim() : null, month };
}

export interface PlusRecognition {
  // Paid lifetime owner, not excluded: $8/month or $75/year.
  liferDiscount: boolean;
  // Standalone annual/prepaid row to pause at upgrade, if any.
  pausedPurchaseId: string | null;
  pausedStripeSubscriptionId: string | null;
  prorateCreditCents: number;
  alreadyPlus: boolean;
  alreadyPlusActive: boolean;
}

// Account recognition by email in one city. No coupon codes: the checkout
// is created at the already-correct price. Comped lifers Chad flagged in
// admin (liferPricingExcluded) pay standard Plus prices and keep their
// lifetime Deals untouched.
export async function recognizePlusBuyer(
  workspaceId: string,
  email: string,
  now: Date = new Date(),
): Promise<PlusRecognition> {
  const normalized = email.trim().toLowerCase();
  const [rows, membership] = await Promise.all([
    basePrisma.couponBookPurchase.findMany({
      where: { workspaceId, email: normalized, active: true },
      orderBy: { createdAt: "asc" },
    }),
    basePrisma.plusMembership.findUnique({
      where: { workspaceId_email: { workspaceId, email: normalized } },
    }),
  ]);

  const standalone = rows.filter((r) => r.source !== "plus");
  const paidLifer = standalone.find((r) => r.isLifetime && !r.liferPricingExcluded);
  const anyLifer = standalone.find((r) => r.isLifetime);

  // Annual or prepaid row with time left: prorate and pause it. A lifetime
  // row (paid or comped) is never paused; it already grants Deals forever.
  let paused: (typeof standalone)[number] | null = null;
  let credit = 0;
  if (!anyLifer) {
    const candidates = standalone
      .filter((r) => !r.isLifetime && couponBookPurchaseHasAccess(r))
      .sort((a, b) => (b.accessUntil?.getTime() ?? 0) - (a.accessUntil?.getTime() ?? 0));
    paused = candidates[0] ?? null;
    if (paused) credit = prorateCreditCents(paused.accessUntil, now);
  }

  return {
    liferDiscount: Boolean(paidLifer),
    pausedPurchaseId: paused?.id ?? null,
    pausedStripeSubscriptionId: paused?.stripeSubscriptionId ?? null,
    prorateCreditCents: credit,
    alreadyPlus: Boolean(membership),
    alreadyPlusActive: membership ? plusMembershipIsActive(membership, now) : false,
  };
}

// Supporter roll names for one city's issue, generated at send time from
// active members who did not opt out. Display name first, subscriber first
// name as fallback, email never.
export async function plusRollNames(workspaceId: string): Promise<string[]> {
  const members = await basePrisma.plusMembership.findMany({
    where: { workspaceId, nameOptOut: false },
    select: {
      email: true,
      displayName: true,
      subscriptionStatus: true,
      currentPeriodEnd: true,
      createdAt: true,
    },
    orderBy: { createdAt: "asc" },
  });
  const active = members.filter((m) => plusMembershipIsActive(m));
  if (active.length === 0) return [];

  const needFallback = active.filter((m) => !plusRollName(m.displayName));
  const firstNames = new Map<string, string>();
  if (needFallback.length > 0) {
    const subs = await basePrisma.subscriber.findMany({
      where: { workspaceId, email: { in: needFallback.map((m) => m.email) } },
      select: { email: true, firstName: true },
    });
    for (const s of subs) {
      if (s.firstName) firstNames.set(s.email.toLowerCase(), s.firstName);
    }
  }

  const names: string[] = [];
  for (const m of active) {
    const name = plusRollName(m.displayName) || plusRollName(firstNames.get(m.email.toLowerCase()));
    if (name) names.push(name);
  }
  return names;
}

export function normalizePlusPlan(value: unknown): PlusPlan {
  return value === "annual" ? "annual" : "monthly";
}
