// Gist Plus shared constants and pure rules (Dec 22, 2026).
// Chad's locked terms: $10/month, $99 founding year, paid lifetime Deals
// owners $8/month or $75/year, comped lifers excluded, Dinner Club $7.50
// via a rotating monthly code, Deals included, quarterly goodie drop at
// quarter end (Mar/Jun/Sep/Dec) with a join-by-the-15th cutoff, name roll
// in every issue, no cap in either city. Plus launches behind a per-city
// admin toggle (Setting key below) defaulting OFF, so merging this code
// changes nothing public until Chad flips it in January.

export const PLUS_STRIPE_KIND = "gist_plus";

// Setting keys (workspace-scoped rows in the Setting table).
export const PLUS_LAUNCHED_SETTING = "gist_plus_launched";
export const PLUS_FOUNDING_OPEN_SETTING = "gist_plus_founding_open";
export const PLUS_DINNER_CODE_SETTING = "gist_plus_dinner_code";
export const PLUS_DINNER_CODE_MONTH_SETTING = "gist_plus_dinner_code_month";

export type PlusPlan = "monthly" | "annual";

export const PLUS_PRICES_CENTS = {
  monthly: 1000,
  annual: 9900,
  monthlyLifer: 800,
  annualLifer: 7500,
} as const;

export function plusPriceCents(plan: PlusPlan, liferDiscount: boolean): number {
  if (plan === "annual") {
    return liferDiscount ? PLUS_PRICES_CENTS.annualLifer : PLUS_PRICES_CENTS.annual;
  }
  return liferDiscount ? PLUS_PRICES_CENTS.monthlyLifer : PLUS_PRICES_CENTS.monthly;
}

export function plusPriceLabel(plan: PlusPlan, liferDiscount: boolean): string {
  const dollars = plusPriceCents(plan, liferDiscount) / 100;
  return plan === "annual" ? `$${dollars} for the year` : `$${dollars} a month`;
}

// Prorate: $1.25 per FULL calendar month of standalone Deals remaining.
// $15/year divided by 12. Capped at a full year of credit so a long gift
// or stacked grant can never mint more than the product ever cost.
export const PLUS_PRORATE_PER_MONTH_CENTS = 125;

export function fullMonthsRemaining(accessUntil: Date | null, now: Date): number {
  if (!accessUntil || accessUntil.getTime() <= now.getTime()) return 0;
  let months = 0;
  const cursor = new Date(now);
  for (let i = 0; i < 24; i++) {
    const next = new Date(cursor);
    next.setMonth(next.getMonth() + 1);
    if (next.getTime() <= accessUntil.getTime()) {
      months += 1;
      cursor.setTime(next.getTime());
    } else {
      break;
    }
  }
  return Math.min(months, 12);
}

export function prorateCreditCents(accessUntil: Date | null, now: Date): number {
  return fullMonthsRemaining(accessUntil, now) * PLUS_PRORATE_PER_MONTH_CENTS;
}

export function remainingDays(accessUntil: Date | null, now: Date): number {
  if (!accessUntil || accessUntil.getTime() <= now.getTime()) return 0;
  return Math.ceil((accessUntil.getTime() - now.getTime()) / (24 * 60 * 60 * 1000));
}

// A Plus membership grants perks while its paid period runs, including
// after a cancel-at-period-end and through a past-due grace that ends at
// the paid-through date. Same shape as the Deals access rule.
export function plusMembershipIsActive(member: {
  subscriptionStatus: string | null;
  currentPeriodEnd: Date | null;
}, now: Date = new Date()): boolean {
  if (member.subscriptionStatus === "canceled") {
    return member.currentPeriodEnd != null && member.currentPeriodEnd.getTime() > now.getTime();
  }
  if (member.currentPeriodEnd != null) {
    return member.currentPeriodEnd.getTime() > now.getTime();
  }
  return member.subscriptionStatus === "active" || member.subscriptionStatus === "trialing";
}

// Goodie drops ship at quarter end: March, June, September, December.
// Join by the 15th of a drop month to make that drop; after the 15th, the
// first drop is the next quarter.
export const PLUS_DROP_MONTHS = [3, 6, 9, 12];
export const PLUS_DROP_CUTOFF_DAY = 15;

export interface PlusDrop {
  year: number;
  month: number; // 1-12
  label: string; // e.g. "March 2027"
}

const MONTH_NAMES = [
  "January", "February", "March", "April", "May", "June",
  "July", "August", "September", "October", "November", "December",
];

export function nextPlusDrop(now: Date): PlusDrop {
  const year = now.getFullYear();
  const month = now.getMonth() + 1;
  for (const dropMonth of PLUS_DROP_MONTHS) {
    if (month < dropMonth || (month === dropMonth && now.getDate() <= PLUS_DROP_CUTOFF_DAY)) {
      return { year, month: dropMonth, label: `${MONTH_NAMES[dropMonth - 1]} ${year}` };
    }
  }
  return { year: year + 1, month: 3, label: `March ${year + 1}` };
}

// Is a member who joined on joinedAt in the drop that ships in
// dropYear/dropMonth? Active members who joined by the 15th are in.
export function inPlusDrop(joinedAt: Date, dropYear: number, dropMonth: number): boolean {
  const cutoff = new Date(dropYear, dropMonth - 1, PLUS_DROP_CUTOFF_DAY, 23, 59, 59);
  return joinedAt.getTime() <= cutoff.getTime();
}

// Supporter roll display: first name plus last initial when a full name is
// given, so the roll reads warm without printing full identities by
// default. A single name prints as-is. Never returns an email address.
export function plusRollName(displayName: string | null | undefined): string | null {
  const clean = (displayName || "").trim().replace(/\s+/g, " ");
  if (!clean || clean.includes("@")) return null;
  const parts = clean.split(" ");
  if (parts.length === 1) return parts[0];
  const lastInitial = parts[parts.length - 1].charAt(0).toUpperCase();
  return `${parts[0]} ${lastInitial}.`;
}

export function plusRollLine(names: string[]): string {
  return names.join(", ");
}
