import { basePrisma } from "./db-base";
import type { NurtureAudience, NurtureRecipient } from "./sponsor-nurture-shared";

// Server-only audience resolution for sponsor nurture emails. The pure
// types/helpers live in lib/sponsor-nurture-shared.ts (client-safe).
export * from "./sponsor-nurture-shared";

/**
 * Do-not-pitch exclusion (Chad, Dec 14, 2026).
 *
 * These businesses and people are personal relationships, free-ad
 * arrangements, or a nonprofit. They must never receive nurture emails,
 * which are paid sponsorship pitches. The exclusion applies to every
 * audience (free, all, past), in every workspace, both in the audience
 * counts Chad sees in Admin and in recipient resolution at send time,
 * so the count he confirms is the count that sends.
 *
 * Matching is deliberately redundant so a rename or a new profile for
 * the same business still gets caught: normalized business name,
 * normalized contact name, and alphanumeric email patterns are all
 * checked. Contact-name patterns are full names only (never a bare
 * first name), so an unrelated business with a contact named Tammy is
 * not excluded. To add someone, add one entry here; the Admin nurture
 * screen lists who was excluded from the current workspace.
 */
export interface DoNotPitchEntry {
  /** Human-readable label shown in Admin next to the excluded profile. */
  label: string;
  /** Normalized business-name fragments (lowercase, punctuation removed). */
  businessPatterns: string[];
  /** Normalized full contact names. */
  contactPatterns: string[];
  /** Alphanumeric fragments matched against the stripped email address. */
  emailPatterns: string[];
}

export const DO_NOT_PITCH: DoNotPitchEntry[] = [
  {
    label: "Bryan Smith",
    businessPatterns: ["bryan smith"],
    contactPatterns: ["bryan smith"],
    emailPatterns: ["bryansmith"],
  },
  {
    label: "Lincoln Square Theater",
    businessPatterns: ["lincoln square theater", "lincoln square theatre"],
    contactPatterns: [],
    emailPatterns: ["lincolnsquaretheater", "lincolnsquaretheatre"],
  },
  {
    label: "Margaret Faye",
    businessPatterns: ["margaret faye"],
    contactPatterns: ["margaret roberts", "margaret faye"],
    emailPatterns: ["margaretfaye", "margaretroberts"],
  },
  {
    label: "217 Law LLC",
    businessPatterns: ["217 law"],
    contactPatterns: ["zach anderson", "zachary anderson"],
    emailPatterns: ["217law"],
  },
  {
    label: "Special Little Whiskers Sanctuary",
    businessPatterns: ["special little whiskers"],
    contactPatterns: [],
    emailPatterns: ["speciallittlewhiskers"],
  },
  {
    label: "Silk Purse Thrift",
    businessPatterns: ["silk purse"],
    contactPatterns: [],
    emailPatterns: ["silkpurse"],
  },
];

/** Lowercase, drop punctuation, collapse whitespace. "217 Law LLC" -> "217 law llc". */
function normalizeName(value: string | null | undefined): string {
  return (value || "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim()
    .replace(/\s+/g, " ");
}

/** Lowercase alphanumeric only, so "info@217-law.com" -> "info217lawcom". */
function normalizeEmail(value: string | null | undefined): string {
  return (value || "").toLowerCase().replace(/[^a-z0-9]+/g, "");
}

/**
 * Returns the do-not-pitch entry a profile matches, or null. Business
 * patterns match as a fragment of the normalized business name, contact
 * patterns must appear as a whole-name fragment (tolerating middle
 * initials), and email patterns match as a fragment of the stripped
 * email address.
 */
export function matchDoNotPitch(profile: {
  businessName: string;
  contactName?: string | null;
  email?: string | null;
}): DoNotPitchEntry | null {
  const business = normalizeName(profile.businessName);
  const contact = normalizeName(profile.contactName);
  const email = normalizeEmail(profile.email);
  for (const entry of DO_NOT_PITCH) {
    if (entry.businessPatterns.some((p) => business.includes(p))) return entry;
    if (
      contact &&
      entry.contactPatterns.some(
        (p) => contact === p || ` ${contact} `.includes(` ${p} `)
      )
    ) {
      return entry;
    }
    if (email && entry.emailPatterns.some((p) => email.includes(p))) return entry;
  }
  return null;
}

export interface ExcludedRecipient {
  businessName: string;
  contactName: string;
  /** Label of the do-not-pitch entry that matched. */
  matchedLabel: string;
  /** Audiences this profile would have been in without the exclusion. */
  audiences: NurtureAudience[];
}

interface Classified {
  free: NurtureRecipient[];
  all: NurtureRecipient[];
  past: NurtureRecipient[];
  excluded: ExcludedRecipient[];
}

/**
 * Classify the workspace's sponsor profiles once, then serve any segment.
 * "Paid" means a paid/comped/completed week campaign or a partnership in
 * a live-ish state. Opted-out profiles never appear in any segment, and
 * do-not-pitch profiles are held out of every segment and reported in
 * `excluded` so Admin can show exactly who was left out.
 */
async function classifyProfiles(workspaceId: string): Promise<Classified> {
  const profiles = await basePrisma.sponsorProfile.findMany({
    where: { workspaceId, nurtureOptOut: false },
    select: {
      id: true,
      businessName: true,
      contactName: true,
      email: true,
      magicToken: true,
      spotlights: {
        where: { status: { in: ["approved", "active"] } },
        select: { id: true },
        take: 1,
      },
      weekBookings: {
        where: { status: { in: ["paid", "comped", "completed"] } },
        select: { id: true },
        take: 1,
      },
    },
    orderBy: { createdAt: "asc" },
  });

  const partnerProfileIds = new Set(
    (
      await basePrisma.presentingPartnership.findMany({
        where: {
          sponsorProfileId: { not: null },
          status: { in: ["pending_payment", "active", "past_due"] },
        },
        select: { sponsorProfileId: true },
      })
    ).map((p) => p.sponsorProfileId as string)
  );

  const out: Classified = { free: [], all: [], past: [], excluded: [] };
  const seen = new Set<string>();
  for (const p of profiles) {
    if (!p.email || !p.email.includes("@")) continue;
    const key = `${p.email.toLowerCase()}|${p.businessName.trim().toLowerCase()}`;
    if (seen.has(key)) continue;
    seen.add(key);
    const hasPaid = p.weekBookings.length > 0 || partnerProfileIds.has(p.id);
    const segment: NurtureAudience | null = hasPaid
      ? "past"
      : p.spotlights.length > 0
        ? "free"
        : null;
    const excludedBy = matchDoNotPitch(p);
    if (excludedBy) {
      out.excluded.push({
        businessName: p.businessName,
        contactName: p.contactName,
        matchedLabel: excludedBy.label,
        audiences: segment ? ["all", segment] : ["all"],
      });
      continue;
    }
    const recipient: NurtureRecipient = {
      id: p.id,
      businessName: p.businessName,
      contactName: p.contactName,
      email: p.email,
      magicToken: p.magicToken,
    };
    out.all.push(recipient);
    if (segment) out[segment].push(recipient);
  }
  return out;
}

export async function resolveNurtureRecipients(
  workspaceId: string,
  audience: NurtureAudience
): Promise<NurtureRecipient[]> {
  const classified = await classifyProfiles(workspaceId);
  return classified[audience];
}

export interface NurtureAudienceSummary {
  counts: Record<NurtureAudience, number>;
  /** Do-not-pitch profiles held out of this workspace's audiences. */
  excluded: ExcludedRecipient[];
  /** How many profiles the exclusion removed from each audience. */
  excludedCounts: Record<NurtureAudience, number>;
}

export async function nurtureAudienceSummary(
  workspaceId: string
): Promise<NurtureAudienceSummary> {
  const classified = await classifyProfiles(workspaceId);
  const excludedCounts: Record<NurtureAudience, number> = { free: 0, all: 0, past: 0 };
  for (const e of classified.excluded) {
    for (const a of e.audiences) excludedCounts[a]++;
  }
  return {
    counts: {
      free: classified.free.length,
      all: classified.all.length,
      past: classified.past.length,
    },
    excluded: classified.excluded,
    excludedCounts,
  };
}

export async function nurtureAudienceCounts(
  workspaceId: string
): Promise<Record<NurtureAudience, number>> {
  const summary = await nurtureAudienceSummary(workspaceId);
  return summary.counts;
}
