// Free-grant toggles (Chad, Dec 18, 2026): admin can toggle free
// Starred / Premium Directory on and off per business. No date ranges,
// no expiry: a granted row is a $0 active subscription with no Stripe
// fields and no currentPeriodEnd, and it stays on until toggled off.
//
// Pure decision logic lives here so it can be unit-tested without a
// database. The admin route (app/api/admin/sponsors/free-grants)
// applies the decision inside a transaction.

export type FreeGrantKind = "starred" | "premium";

// How a live subscription row got there.
export type GrantSource = "paid" | "package" | "free" | "none";

export interface GrantRowLike {
  id: string;
  status: string;
  monthlyAmountCents: number;
  stripeSubscriptionId: string | null;
  stripeSessionId: string | null;
}

export const LIVE_STATUSES = ["pending_payment", "active", "past_due"] as const;

export function isLiveStatus(status: string): boolean {
  return (LIVE_STATUSES as readonly string[]).indexOf(status) >= 0;
}

// Classify a live row. A row referenced by a PackageClient entitlement
// is package-included even though it is $0. A row with Stripe ids or a
// nonzero amount is paid. Anything else live is a free grant.
export function classifyGrant(
  row: GrantRowLike | null | undefined,
  packageSubscriptionIds: string[]
): GrantSource {
  if (!row || !isLiveStatus(row.status)) return "none";
  if (packageSubscriptionIds.indexOf(row.id) >= 0) return "package";
  if (row.stripeSubscriptionId || row.stripeSessionId || row.monthlyAmountCents > 0) {
    return "paid";
  }
  return "free";
}

export type ToggleDecision =
  | { action: "create" }
  | { action: "cancel"; rowId: string }
  | { action: "noop"; reason: string }
  | { action: "blocked"; reason: string };

// Decide what a toggle request does. Idempotent: toggling on when a
// free grant is already on, or off when nothing is on, is a noop.
// Paid and package rows are never created over or cancelled here.
export function decideToggle(args: {
  kind: FreeGrantKind;
  on: boolean;
  row: GrantRowLike | null | undefined;
  packageSubscriptionIds: string[];
  starredTaken: number;
  starredMax: number;
}): ToggleDecision {
  const source = classifyGrant(args.row, args.packageSubscriptionIds);
  const label = args.kind === "starred" ? "Starred" : "Premium Directory";

  if (args.on) {
    if (source === "free") return { action: "noop", reason: `Free ${label} is already on.` };
    if (source === "paid") {
      return { action: "blocked", reason: `${label} is already paid for this business. Nothing to grant.` };
    }
    if (source === "package") {
      return { action: "blocked", reason: `${label} is already included in this business's package.` };
    }
    if (args.kind === "starred" && args.starredTaken >= args.starredMax) {
      return {
        action: "blocked",
        reason: `Starred is full (${args.starredTaken} of ${args.starredMax} in this city). Toggle one off or wait for a spot to open before granting another.`,
      };
    }
    return { action: "create" };
  }

  // Toggle off.
  if (source === "none") return { action: "noop", reason: `Free ${label} is already off.` };
  if (source === "paid") {
    return {
      action: "blocked",
      reason: `${label} here is a paid subscription, so the free toggle cannot cancel it. Use Cancel ${label} if it should end.`,
    };
  }
  if (source === "package") {
    return {
      action: "blocked",
      reason: `${label} here comes with the business's package, so the free toggle cannot cancel it. Manage it in Admin > Packages.`,
    };
  }
  return { action: "cancel", rowId: (args.row as GrantRowLike).id };
}
