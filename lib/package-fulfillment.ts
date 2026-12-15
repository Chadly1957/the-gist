import type Stripe from "stripe";
import { basePrisma } from "./db-base";
import {
  ASSET_LEAD_BUSINESS_DAYS,
  PACKAGE_HOLD_DAYS,
  PRESENTING_PACKAGE_CAP,
  packageByKey,
} from "./packages";
import { PREMIUM_LIVE_STATUSES } from "./premium-directory";
import { STARRED_LIVE_STATUSES, STARRED_MAX_SPOTS } from "./starred-board";
import { businessDaysBefore, proposeSchedule } from "./package-scheduler";
import { COPY_PENDING_BODY, placementCopyFor, type IntakeFields } from "./package-intake";
import { subscriptionPeriodEnd } from "./stripe-subscriptions";

// Package fulfillment automation (Dec 2026). The entitlement ledger:
// a PackageClient row is created when Chad sends a package invoice,
// holds the scarce inventory while payment is pending (Presenting cap,
// category, Starred pool spot), and the Stripe subscription lifecycle
// drives grants from there. invoice.paid grants Premium Directory for
// every tier and Starred for Presenting (consuming one of the five
// pool spots), opens the Offer Wall queue entry, and auto-proposes the
// cycle's placement dates for Chad to accept in Admin > Packages.
// Past-due and cancelled clients keep benefits through the paid
// period; after it, package-granted rows stop and holds release.
// Standalone paid Premium/Starred rows are linked, never revoked.
//
// Everything here is idempotent: re-delivered webhook events and
// repeated admin syncs converge on the same state.

export class PackageFulfillmentError extends Error {
  status: number;
  constructor(message: string, status = 409) {
    super(message);
    this.status = status;
  }
}

const HOLD_STATUSES = ["pending_payment", "active", "past_due"];
const LIVE_STATUSES = ["active", "past_due"];

export async function logPackageEvent(
  workspaceId: string,
  packageClientId: string | null,
  businessName: string,
  kind: string,
  detail: string
): Promise<void> {
  try {
    await basePrisma.packageLedgerEvent.create({
      data: { workspaceId, packageClientId, businessName, kind, detail: detail.slice(0, 1000) },
    });
  } catch {
    // Audit logging never blocks fulfillment.
  }
}

function intakeFieldsOf(client: {
  goal: string | null;
  offer: string | null;
  destinationUrl: string | null;
  actionCode: string | null;
  imageUrl: string | null;
  offerWallText: string | null;
  variationAHeadline: string | null;
  variationABody: string | null;
  variationBHeadline: string | null;
  variationBBody: string | null;
  variationCHeadline: string | null;
  variationCBody: string | null;
  variationDHeadline: string | null;
  variationDBody: string | null;
}): IntakeFields {
  return {
    goal: client.goal || "",
    offer: client.offer || "",
    destinationUrl: client.destinationUrl || "",
    actionCode: client.actionCode || "",
    imageUrl: client.imageUrl || "",
    offerWallText: client.offerWallText || "",
    variationAHeadline: client.variationAHeadline || "",
    variationABody: client.variationABody || "",
    variationBHeadline: client.variationBHeadline || "",
    variationBBody: client.variationBBody || "",
    variationCHeadline: client.variationCHeadline || "",
    variationCBody: client.variationCBody || "",
    variationDHeadline: client.variationDHeadline || "",
    variationDBody: client.variationDBody || "",
  };
}

// Expired pending holds release their inventory. The Stripe invoice may
// still be paid later; the grant path re-checks caps at that point.
export async function expireStalePackageHolds(workspaceId: string): Promise<void> {
  const stale = await basePrisma.packageClient.findMany({
    where: {
      workspaceId,
      status: "pending_payment",
      holdExpiresAt: { lt: new Date() },
    },
    select: { id: true, businessName: true },
  });
  for (const client of stale) {
    await basePrisma.packageClient.update({
      where: { id: client.id },
      data: { status: "hold_expired", entitlementNote: "Invoice hold expired before payment. Inventory released; if the invoice is paid, caps are re-checked at grant time." },
    });
    await logPackageEvent(workspaceId, client.id, client.businessName, "hold_expired", "Pending invoice hold expired; Presenting position, category, and Starred pool spot released.");
  }
}

// Clients whose paid period has ended (cancelled at period end, or
// past-due beyond the paid-through date) lose package benefits.
export async function expireEndedPackageClients(workspaceId: string): Promise<void> {
  const ended = await basePrisma.packageClient.findMany({
    where: {
      workspaceId,
      status: { in: ["cancelled", "past_due"] },
      currentPeriodEnd: { lt: new Date() },
    },
    select: { id: true },
  });
  for (const client of ended) {
    await endPackageClient(client.id, "Paid period ended.");
  }
}

export interface PendingPackageClientArgs {
  workspaceId: string;
  packageKey: string;
  sponsorId: string;
  businessName: string;
  contactName: string;
  email: string;
  category: string | null;
}

// Create (or reuse) the pending entitlement row before the Stripe
// subscription exists, checking scarce inventory under the workspace
// row lock so two invoices can never promise the same Presenting
// position, category, or Starred pool spot. Throws
// PackageFulfillmentError with a Chad-readable message when sold out.
export async function createPendingPackageClient(args: PendingPackageClientArgs) {
  const def = packageByKey(args.packageKey);
  if (!def) throw new PackageFulfillmentError("Unknown package.", 400);
  await expireStalePackageHolds(args.workspaceId);

  const client = await basePrisma.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT id FROM "Workspace" WHERE id = ${args.workspaceId} FOR UPDATE`;

    const existing = await tx.packageClient.findFirst({
      where: {
        workspaceId: args.workspaceId,
        sponsorId: args.sponsorId,
        status: { in: HOLD_STATUSES },
      },
      orderBy: { createdAt: "desc" },
    });
    if (existing) {
      if (existing.packageKey !== args.packageKey) {
        throw new PackageFulfillmentError(
          `${args.businessName} already has a ${packageByKey(existing.packageKey)?.name || existing.packageKey} package ${existing.status === "pending_payment" ? "invoice pending" : "running"}. End that before invoicing a different package.`
        );
      }
      if (existing.status !== "pending_payment") {
        throw new PackageFulfillmentError(
          `${args.businessName} already has an active ${def.name} package. Renewals bill on the existing subscription; no new invoice is needed.`
        );
      }
      // Reuse the pending row: a second invoice for the same package
      // replaces the first instead of double-holding inventory.
      return tx.packageClient.update({
        where: { id: existing.id },
        data: {
          businessName: args.businessName,
          contactName: args.contactName,
          email: args.email,
          category: args.category || existing.category,
          holdExpiresAt: new Date(Date.now() + PACKAGE_HOLD_DAYS * 24 * 60 * 60 * 1000),
        },
      });
    }

    const listing = await tx.spotlightListing.findFirst({
      where: { workspaceId: args.workspaceId, sponsorId: args.sponsorId },
      orderBy: [{ status: "asc" }, { createdAt: "asc" }],
      select: { id: true, status: true, category: true },
    });
    const application = await tx.packageApplication.findFirst({
      where: {
        workspaceId: args.workspaceId,
        packageKey: args.packageKey,
        email: { equals: args.email, mode: "insensitive" },
        status: { in: ["approved", "invoiced", "new"] },
      },
      orderBy: { createdAt: "desc" },
      select: { id: true, category: true, goal: true, offer: true },
    });
    const effectiveCategory =
      args.category || application?.category || listing?.category || null;

    if (def.key === "presenting_partner") {
      const presenting = await tx.packageClient.findMany({
        where: {
          workspaceId: args.workspaceId,
          packageKey: "presenting_partner",
          status: { in: HOLD_STATUSES },
        },
        select: { businessName: true, category: true },
      });
      if (presenting.length >= PRESENTING_PACKAGE_CAP) {
        throw new PackageFulfillmentError(
          `Presenting Partner is capped at ${PRESENTING_PACKAGE_CAP} and both positions are taken or held by a pending invoice.`
        );
      }
      if (effectiveCategory) {
        const clash = presenting.find(
          (p) => p.category && p.category.toLowerCase() === effectiveCategory.toLowerCase()
        );
        if (clash) {
          throw new PackageFulfillmentError(
            `Category exclusivity: ${clash.businessName} already holds the ${effectiveCategory} category in the Presenting Partner program.`
          );
        }
      }
      const starredLive = await tx.starredBoardSubscription.count({
        where: { workspaceId: args.workspaceId, status: { in: [...STARRED_LIVE_STATUSES] } },
      });
      const starredHolds = presenting.length; // each held Presenting spot reserves one pool spot
      if (starredLive + starredHolds >= STARRED_MAX_SPOTS) {
        throw new PackageFulfillmentError(
          "All five Starred Community Partners spots are taken or held, and a Presenting Partner consumes one."
        );
      }
    }

    return tx.packageClient.create({
      data: {
        workspaceId: args.workspaceId,
        packageKey: args.packageKey,
        businessName: args.businessName,
        contactName: args.contactName,
        email: args.email,
        category: effectiveCategory,
        applicationId: application?.id || null,
        sponsorId: args.sponsorId,
        spotlightId: listing?.id || null,
        status: "pending_payment",
        holdExpiresAt: new Date(Date.now() + PACKAGE_HOLD_DAYS * 24 * 60 * 60 * 1000),
        goal: application?.goal || null,
        offer: application?.offer || null,
        reviewStatus: def.monthlyReview ? "not_booked" : "not_included",
        entitlementNote: listing
          ? null
          : "No directory listing yet. Premium (and Starred for Presenting) grant automatically once the business has a listing and the invoice is paid.",
      },
    });
  });

  if (client.applicationId) {
    await basePrisma.packageApplication
      .update({ where: { id: client.applicationId }, data: { status: "invoiced" } })
      .catch(() => {});
  }
  await logPackageEvent(
    args.workspaceId,
    client.id,
    client.businessName,
    "hold_created",
    `${def.name} invoice hold created. Inventory reserved for ${PACKAGE_HOLD_DAYS} days while payment is pending.`
  );
  return client;
}

export async function attachPackageInvoice(args: {
  packageClientId: string;
  stripeCustomerId: string;
  stripeSubscriptionId: string;
  sponsorInvoiceId: string;
}): Promise<void> {
  await basePrisma.packageClient.update({
    where: { id: args.packageClientId },
    data: {
      stripeCustomerId: args.stripeCustomerId,
      stripeSubscriptionId: args.stripeSubscriptionId,
      sponsorInvoiceId: args.sponsorInvoiceId,
    },
  });
}

export async function discardPendingPackageClient(packageClientId: string): Promise<void> {
  const client = await basePrisma.packageClient.findUnique({
    where: { id: packageClientId },
    select: { id: true, workspaceId: true, businessName: true, status: true },
  });
  if (!client || client.status !== "pending_payment") return;
  await basePrisma.packageClient.delete({ where: { id: client.id } }).catch(() => {});
  await logPackageEvent(client.workspaceId, null, client.businessName, "hold_discarded", "Package invoice creation failed; pending hold removed.");
}

// Grant or refresh entitlements for an active/past-due client. Safe to
// call repeatedly (webhook redelivery, admin sync button).
export async function grantPackageEntitlements(packageClientId: string): Promise<void> {
  const client = await basePrisma.packageClient.findUnique({ where: { id: packageClientId } });
  if (!client) return;
  const def = packageByKey(client.packageKey);
  if (!def) return;
  const workspaceId = client.workspaceId;

  // Resolve the listing late: the business may create its free listing
  // after applying. Premium/Starred attach to the listing.
  let spotlightId = client.spotlightId;
  if (!spotlightId && client.sponsorId) {
    const listing = await basePrisma.spotlightListing.findFirst({
      where: { workspaceId, sponsorId: client.sponsorId },
      orderBy: { createdAt: "asc" },
      select: { id: true },
    });
    spotlightId = listing?.id || null;
  }
  const listingRow = spotlightId
    ? await basePrisma.spotlightListing.findFirst({
        where: { id: spotlightId, workspaceId },
        select: { status: true },
      })
    : null;
  if (spotlightId && listingRow && listingRow.status !== "approved" && listingRow.status !== "active") {
    await basePrisma.packageClient.update({
      where: { id: client.id },
      data: {
        spotlightId,
        entitlementNote:
          "Paid, but the directory listing is not approved yet, so Premium and Starred are not showing. Approve the listing, then use Sync entitlements in Admin > Packages.",
      },
    });
    return;
  }
  if (!spotlightId || !client.sponsorId) {
    await basePrisma.packageClient.update({
      where: { id: client.id },
      data: {
        entitlementNote:
          "Paid, but no directory listing to attach Premium to yet. Once the business creates its free listing, use Sync entitlements in Admin > Packages.",
      },
    });
    return;
  }

  const periodEnd = client.currentPeriodEnd;
  const notes: string[] = [];
  const updates: Record<string, unknown> = { spotlightId };

  await basePrisma.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT id FROM "Workspace" WHERE id = ${workspaceId} FOR UPDATE`;

    // Premium Directory: link a standalone paid row if one exists,
    // otherwise create the package-granted row (amount 0).
    const premiumLive = await tx.premiumDirectorySubscription.findFirst({
      where: { workspaceId, spotlightId: spotlightId!, status: { in: [...PREMIUM_LIVE_STATUSES] } },
      orderBy: { createdAt: "asc" },
    });
    if (premiumLive) {
      updates.premiumSubscriptionId = premiumLive.id;
      updates.premiumGrantedByPackage =
        client.premiumSubscriptionId === premiumLive.id ? client.premiumGrantedByPackage : premiumLive.monthlyAmountCents === 0;
      if (updates.premiumGrantedByPackage && premiumLive.status !== "cancelled") {
        await tx.premiumDirectorySubscription.update({
          where: { id: premiumLive.id },
          data: {
            status: client.status === "past_due" ? "past_due" : "active",
            startedAt: premiumLive.startedAt || new Date(),
            ...(periodEnd ? { currentPeriodEnd: periodEnd } : {}),
          },
        });
      }
    } else {
      const row = await tx.premiumDirectorySubscription.create({
        data: {
          workspaceId,
          spotlightId: spotlightId!,
          sponsorId: client.sponsorId!,
          status: client.status === "past_due" ? "past_due" : "active",
          monthlyAmountCents: 0,
          startedAt: new Date(),
          currentPeriodEnd: periodEnd,
        },
      });
      updates.premiumSubscriptionId = row.id;
      updates.premiumGrantedByPackage = true;
    }

    // Starred for Presenting, consuming one of the five pool spots.
    if (def.starred) {
      const starredLive = await tx.starredBoardSubscription.findFirst({
        where: { workspaceId, spotlightId: spotlightId!, status: { in: [...STARRED_LIVE_STATUSES] } },
        orderBy: { createdAt: "asc" },
      });
      if (starredLive) {
        updates.starredSubscriptionId = starredLive.id;
        updates.starredGrantedByPackage =
          client.starredSubscriptionId === starredLive.id ? client.starredGrantedByPackage : starredLive.monthlyAmountCents === 0;
        if (updates.starredGrantedByPackage) {
          await tx.starredBoardSubscription.update({
            where: { id: starredLive.id },
            data: {
              status: client.status === "past_due" ? "past_due" : "active",
              startedAt: starredLive.startedAt || new Date(),
              ...(periodEnd ? { currentPeriodEnd: periodEnd } : {}),
            },
          });
        }
      } else {
        const taken = await tx.starredBoardSubscription.count({
          where: { workspaceId, status: { in: [...STARRED_LIVE_STATUSES] } },
        });
        if (taken >= STARRED_MAX_SPOTS) {
          notes.push("Starred pool is full (5 of 5). Presenting Starred could not be granted; resolve in Admin > Packages before the next issue.");
        } else {
          const row = await tx.starredBoardSubscription.create({
            data: {
              workspaceId,
              spotlightId: spotlightId!,
              sponsorId: client.sponsorId!,
              status: client.status === "past_due" ? "past_due" : "active",
              monthlyAmountCents: 0,
              startedAt: new Date(),
              currentPeriodEnd: periodEnd,
            },
          });
          updates.starredSubscriptionId = row.id;
          updates.starredGrantedByPackage = true;
        }
      }
    }

    if (def.key === "presenting_partner") {
      const others = await tx.packageClient.findMany({
        where: {
          workspaceId,
          packageKey: "presenting_partner",
          status: { in: HOLD_STATUSES },
          id: { not: client.id },
        },
        select: { businessName: true, category: true },
      });
      if (others.length >= PRESENTING_PACKAGE_CAP) {
        notes.push("Presenting cap warning: two other Presenting Partners are held or active. This client paid after a hold expired; Chad needs to resolve the overlap.");
      } else if (client.category) {
        const clash = others.find(
          (o) => o.category && o.category.toLowerCase() === client.category!.toLowerCase()
        );
        if (clash) {
          notes.push(`Category warning: ${clash.businessName} also holds ${client.category} among Presenting Partners. Chad needs to resolve the overlap.`);
        }
      }
    }
    updates.entitlementNote = notes.length ? notes.join(" ") : null;
    await tx.packageClient.update({ where: { id: client.id }, data: updates });
  });

  await logPackageEvent(
    workspaceId,
    client.id,
    client.businessName,
    "entitlements_granted",
    `${def.name} entitlements synced: Premium Directory${def.starred ? ", Starred Community Partners" : ""}, ${def.featuredPerMonth} featured and ${def.compactPerMonth} solo spotlight credits per calendar month, Offer Wall queue ${client.offerWallStatus}.`
  );
}

// End a package: revoke package-granted Premium/Starred, expire the
// Offer Wall entry, cancel future package placements beyond the paid
// period, release the category hold. Standalone paid rows keep running.
export async function endPackageClient(packageClientId: string, reason: string): Promise<void> {
  const client = await basePrisma.packageClient.findUnique({ where: { id: packageClientId } });
  if (!client || client.status === "ended") return;
  const now = new Date();
  if (client.premiumGrantedByPackage && client.premiumSubscriptionId) {
    await basePrisma.premiumDirectorySubscription
      .update({ where: { id: client.premiumSubscriptionId }, data: { status: "cancelled", cancelledAt: now, cancelAtPeriodEnd: false } })
      .catch(() => {});
  }
  if (client.starredGrantedByPackage && client.starredSubscriptionId) {
    await basePrisma.starredBoardSubscription
      .update({ where: { id: client.starredSubscriptionId }, data: { status: "cancelled", cancelledAt: now, cancelAtPeriodEnd: false } })
      .catch(() => {});
  }
  const throughDate = client.currentPeriodEnd
    ? client.currentPeriodEnd.toISOString().slice(0, 10)
    : now.toISOString().slice(0, 10);
  const cancelled = await basePrisma.placementEntry.updateMany({
    where: {
      workspaceId: client.workspaceId,
      packageClientId: client.id,
      status: { in: ["proposed", "scheduled"] },
      date: { gt: throughDate },
    },
    data: { status: "cancelled" },
  });
  await basePrisma.packageClient.update({
    where: { id: client.id },
    data: {
      status: "ended",
      cancelAtPeriodEnd: false,
      offerWallStatus: client.offerWallStatus === "declined" ? "declined" : "expired",
      entitlementNote: reason,
    },
  });
  if (client.applicationId) {
    await basePrisma.packageApplication
      .update({ where: { id: client.applicationId }, data: { status: "ended" } })
      .catch(() => {});
  }
  await logPackageEvent(
    client.workspaceId,
    client.id,
    client.businessName,
    "package_ended",
    `${reason} Package-granted Premium/Starred stopped, Offer Wall entry expired, category hold released, ${cancelled.count} future placement(s) cancelled.`
  );
}

// Auto-propose one cycle month of placements for a client. Existing
// proposed rows for the cycle are replaced; scheduled, delivered, and
// credited rows count against the monthly allowance. Proposals never
// render until Chad accepts them in Admin > Packages.
export async function proposeCycleSchedule(
  packageClientId: string,
  month: string,
  earliestDate?: string
): Promise<{ featuredDates: string[]; compactDates: string[]; featuredShortfall: number; compactShortfall: number }> {
  const client = await basePrisma.packageClient.findUnique({ where: { id: packageClientId } });
  if (!client) throw new PackageFulfillmentError("Package client not found.", 404);
  const def = packageByKey(client.packageKey);
  if (!def) throw new PackageFulfillmentError("Unknown package.", 400);
  const workspaceId = client.workspaceId;

  await basePrisma.placementEntry.deleteMany({
    where: { workspaceId, packageClientId: client.id, cycleMonth: month, status: "proposed" },
  });

  const [monthEntries, campaignDays] = await Promise.all([
    basePrisma.placementEntry.findMany({
      where: {
        workspaceId,
        date: { startsWith: month },
        status: { in: ["proposed", "scheduled", "delivered", "credited"] },
      },
      select: { businessName: true, packageClientId: true, format: true, date: true, status: true },
    }),
    basePrisma.adBooking.findMany({
      where: {
        workspaceId,
        date: { startsWith: month },
        type: "in_article",
        status: { in: ["approved", "pending_review", "pending_payment"] },
      },
      select: { date: true },
    }),
  ]);

  const own = monthEntries.filter(
    (e) => e.packageClientId === client.id && e.status !== "proposed"
  );
  const proposal = proposeSchedule({
    month,
    featuredTotal: def.featuredPerMonth,
    compactTotal: def.compactPerMonth,
    ownFeaturedDates: own.filter((e) => e.format === "featured").map((e) => e.date),
    ownCompactDates: own.filter((e) => e.format === "compact").map((e) => e.date),
    occupiedFeaturedDates: monthEntries.filter((e) => e.format === "featured").map((e) => e.date),
    occupiedCompactDates: monthEntries.filter((e) => e.format === "compact").map((e) => e.date),
    campaignDates: campaignDays.map((c) => c.date),
    earliestDate,
  });

  const fields = intakeFieldsOf(client);
  const rows: {
    workspaceId: string;
    businessName: string;
    packageKey: string;
    format: string;
    date: string;
    headline: string | null;
    body: string;
    ctaLabel: string | null;
    ctaUrl: string | null;
    imageUrl: string | null;
    status: string;
    actionCode: string | null;
    packageClientId: string;
    cycleMonth: string;
    source: string;
    notes: string | null;
  }[] = [];
  proposal.featuredDates.forEach((date, i) => {
    const copy = placementCopyFor(client.packageKey, "featured", i, fields, client.businessName);
    rows.push({
      workspaceId,
      businessName: client.businessName,
      packageKey: client.packageKey,
      format: "featured",
      date,
      headline: copy?.headline || client.businessName,
      body: copy?.body || COPY_PENDING_BODY,
      ctaLabel: "Learn More",
      ctaUrl: fields.destinationUrl || null,
      imageUrl: fields.imageUrl || null,
      status: "proposed",
      actionCode: fields.actionCode || null,
      packageClientId: client.id,
      cycleMonth: month,
      source: "auto_proposed",
      notes: copy ? null : "Waiting on approved creative from intake.",
    });
  });
  proposal.compactDates.forEach((date, i) => {
    const copy = placementCopyFor(client.packageKey, "compact", i, fields, client.businessName);
    rows.push({
      workspaceId,
      businessName: client.businessName,
      packageKey: client.packageKey,
      format: "compact",
      date,
      headline: copy?.headline || null,
      body: copy?.body || COPY_PENDING_BODY,
      ctaLabel: "Learn More",
      ctaUrl: fields.destinationUrl || null,
      imageUrl: null,
      status: "proposed",
      actionCode: fields.actionCode || null,
      packageClientId: client.id,
      cycleMonth: month,
      source: "auto_proposed",
      notes: copy ? null : "Waiting on approved creative from intake.",
    });
  });
  if (rows.length > 0) {
    await basePrisma.placementEntry.createMany({ data: rows });
  }

  const firstDate = [...proposal.featuredDates, ...proposal.compactDates].sort()[0];
  if (firstDate) {
    await basePrisma.packageClient.update({
      where: { id: client.id },
      data: { assetDeadline: businessDaysBefore(firstDate, ASSET_LEAD_BUSINESS_DAYS) },
    });
  }
  const shortfall = proposal.featuredShortfall + proposal.compactShortfall;
  await logPackageEvent(
    workspaceId,
    client.id,
    client.businessName,
    "schedule_proposed",
    `${month}: proposed ${proposal.featuredDates.length} featured and ${proposal.compactDates.length} solo spotlight date(s)${shortfall ? `, ${shortfall} could not fit and need a make-good or credit decision` : ""}. Waiting for Chad to accept in Admin > Packages.`
  );
  return proposal;
}

// Stripe lifecycle for package subscriptions. Matched by the
// subscription id stamped on the PackageClient at invoice creation.
// Returns true when the event belonged to a package subscription.
export async function handlePackageSubscriptionEvent(
  event: Stripe.Event,
  stripe: Stripe
): Promise<boolean> {
  const obj = event.data.object as unknown as Record<string, unknown>;
  let subscriptionId: string | null = null;
  if (event.type.startsWith("customer.subscription")) {
    subscriptionId = typeof obj.id === "string" ? obj.id : null;
  } else {
    if (typeof obj.subscription === "string") subscriptionId = obj.subscription;
    const parent = obj.parent as
      | { subscription_details?: { subscription?: string } }
      | undefined;
    if (!subscriptionId && typeof parent?.subscription_details?.subscription === "string") {
      subscriptionId = parent.subscription_details.subscription;
    }
  }
  if (!subscriptionId) return false;

  const client = await basePrisma.packageClient.findUnique({
    where: { stripeSubscriptionId: subscriptionId },
  });
  if (!client) return false;

  if (event.type === "invoice.paid") {
    let periodStart: Date | null = null;
    let periodEnd: Date | null = null;
    let cancelAtPeriodEnd = client.cancelAtPeriodEnd;
    try {
      const stripeSub = await stripe.subscriptions.retrieve(subscriptionId);
      periodEnd = subscriptionPeriodEnd(stripeSub);
      const loose = stripeSub as unknown as {
        current_period_start?: number;
        items?: { data?: Array<{ current_period_start?: number }> };
      };
      const startTs = loose.current_period_start ?? loose.items?.data?.[0]?.current_period_start;
      periodStart = typeof startTs === "number" && startTs > 0 ? new Date(startTs * 1000) : null;
      cancelAtPeriodEnd = stripeSub.cancel_at_period_end;
    } catch (err) {
      console.error(`Package invoice paid for subscription ${subscriptionId} but its state could not be loaded.`, err);
    }
    const wasPending = client.status === "pending_payment" || client.status === "hold_expired";
    const def = packageByKey(client.packageKey);
    const newCycle =
      !wasPending &&
      periodStart &&
      (!client.currentPeriodStart ||
        periodStart.toISOString().slice(0, 7) !== client.currentPeriodStart.toISOString().slice(0, 7));
    await basePrisma.packageClient.update({
      where: { id: client.id },
      data: {
        status: "active",
        ...(newCycle
          ? {
              refreshesUsed: 0,
              approvalRound: 0,
              reviewStatus: def?.monthlyReview ? "not_booked" : client.reviewStatus,
              reviewBookedFor: null,
            }
          : {}),
        cancelAtPeriodEnd,
        holdExpiresAt: null,
        ...(periodStart ? { currentPeriodStart: periodStart } : {}),
        ...(periodEnd ? { currentPeriodEnd: periodEnd } : {}),
        offerWallStatus:
          client.offerWallStatus === "expired" || client.offerWallStatus === "awaiting_offer"
            ? client.offerWallText
              ? "queued"
              : "awaiting_offer"
            : client.offerWallStatus,
      },
    });
    if (typeof obj.id === "string") {
      await basePrisma.sponsorInvoice.updateMany({
        where: { stripeInvoiceId: obj.id, status: { not: "paid" } },
        data: { status: "paid", paidAt: new Date() },
      });
    }
    if (client.applicationId) {
      await basePrisma.packageApplication
        .update({ where: { id: client.applicationId }, data: { status: "active" } })
        .catch(() => {});
    }
    await grantPackageEntitlements(client.id);
    // Propose the cycle schedule for the month the paid period starts
    // in (or the current month when Stripe state was unavailable).
    const cycleBase = periodStart || new Date();
    const month = cycleBase.toISOString().slice(0, 7);
    const today = new Date().toISOString().slice(0, 10);
    const earliest = today.startsWith(month) ? today : undefined;
    const existingProposals = await basePrisma.placementEntry.count({
      where: { workspaceId: client.workspaceId, packageClientId: client.id, cycleMonth: month, status: { in: ["proposed", "scheduled", "delivered"] } },
    });
    if (existingProposals === 0) {
      await proposeCycleSchedule(client.id, month, earliest).catch((err) => {
        console.error(`Package schedule proposal failed for client ${client.id}:`, err);
      });
    }
    await logPackageEvent(
      client.workspaceId,
      client.id,
      client.businessName,
      "invoice_paid",
      `Package invoice paid. Benefits run through ${periodEnd ? periodEnd.toISOString().slice(0, 10) : "the paid period"}.`
    );
  } else if (event.type === "invoice.payment_failed") {
    await basePrisma.packageClient.update({
      where: { id: client.id },
      data: { status: client.status === "pending_payment" ? "pending_payment" : "past_due" },
    });
    await grantPackageEntitlements(client.id).catch(() => {});
    await logPackageEvent(
      client.workspaceId,
      client.id,
      client.businessName,
      "payment_failed",
      "Package payment failed. Benefits continue through the paid period while Stripe retries."
    );
  } else if (event.type === "customer.subscription.updated") {
    const stripeSub = event.data.object as Stripe.Subscription;
    const periodEnd = subscriptionPeriodEnd(stripeSub);
    if (stripeSub.status === "canceled") {
      await basePrisma.packageClient.update({
        where: { id: client.id },
        data: {
          status: "cancelled",
          cancelAtPeriodEnd: true,
          ...(periodEnd ? { currentPeriodEnd: periodEnd } : {}),
        },
      });
      if (!periodEnd || periodEnd <= new Date()) {
        await endPackageClient(client.id, "Subscription cancelled and the paid period has ended.");
      }
    } else {
      await basePrisma.packageClient.update({
        where: { id: client.id },
        data: {
          status:
            stripeSub.status === "past_due"
              ? "past_due"
              : client.status === "pending_payment"
                ? "pending_payment"
                : "active",
          cancelAtPeriodEnd: stripeSub.cancel_at_period_end,
          ...(periodEnd ? { currentPeriodEnd: periodEnd } : {}),
        },
      });
    }
  } else if (event.type === "customer.subscription.deleted") {
    const stripeSub = event.data.object as Stripe.Subscription;
    const periodEnd = subscriptionPeriodEnd(stripeSub) || client.currentPeriodEnd;
    await basePrisma.packageClient.update({
      where: { id: client.id },
      data: {
        status: "cancelled",
        cancelAtPeriodEnd: true,
        ...(periodEnd ? { currentPeriodEnd: periodEnd } : {}),
      },
    });
    if (!periodEnd || periodEnd <= new Date()) {
      await endPackageClient(client.id, "Subscription ended.");
    } else {
      await logPackageEvent(
        client.workspaceId,
        client.id,
        client.businessName,
        "cancel_scheduled",
        `Subscription cancelled. Benefits run through ${periodEnd.toISOString().slice(0, 10)}, then package entitlements stop.`
      );
    }
  }
  return true;
}
