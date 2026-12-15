import { NextRequest, NextResponse } from "next/server";
import { getAdminSession } from "@/lib/auth";
import { getWorkspace, getWorkspaceUrl } from "@/lib/workspace";
import { prisma } from "@/lib/db";
import { basePrisma } from "@/lib/db-base";
import {
  OFFER_WALL_ACTIVE_CAP,
  PACKAGE_REVIEW_BOOKING_URL,
  PACKAGES,
  packageByKey,
  wordCount,
  FEATURED_WORD_LIMIT,
  COMPACT_WORD_LIMIT,
  PRESENTING_PACKAGE_CAP,
} from "@/lib/packages";
import { STARRED_MAX_SPOTS, STARRED_SHOWING_STATUSES } from "@/lib/starred-board";
import {
  PackageFulfillmentError,
  endPackageClient,
  expireEndedPackageClients,
  expireStalePackageHolds,
  grantPackageEntitlements,
  logPackageEvent,
  proposeCycleSchedule,
} from "@/lib/package-fulfillment";
import { firstMakeGoodDate, nextMonth } from "@/lib/package-scheduler";
import { COPY_PENDING_BODY, readIntakeFields, validateIntake } from "@/lib/package-intake";
import { buildAssetReminder, buildPackageReport, buildReviewReminder } from "@/lib/package-report";

export const dynamic = "force-dynamic";

// Admin > Packages: applications, the entitlement ledger, placement
// calendar and scheduler proposals, creative intake, Offer Wall queue,
// make-good queue, and monthly report drafts. Capacity rules enforced
// here and in lib/package-fulfillment: at most one featured and one
// solo spotlight per issue, one client never has both on the same
// date, word limits per format, Presenting cap 2 with category
// exclusivity, Starred pool of 5 shared with standalone subscribers.
// Nothing here emails a client: reminders and reports are drafts Chad
// copies, approves, and sends himself.

const APP_STATUSES = ["new", "approved", "declined", "invoiced", "active", "ended"];
const ENTRY_STATUSES = ["proposed", "scheduled", "delivered", "missed", "credited", "cancelled"];
const OCCUPYING_STATUSES = ["proposed", "scheduled", "delivered"];
const CLICK_TYPES = [
  "featured_ad",
  "compact_reminder",
  "in_article_ad",
  "spotlight",
  "presenting_sponsor",
  "presenting_logo_bar",
  "presenting_spotlight",
  "board",
];

function str(v: unknown, max: number): string {
  return typeof v === "string" ? v.trim().slice(0, max) : "";
}

async function clicksForMonth(workspaceId: string, month: string, businesses: string[]) {
  if (businesses.length === 0) return {} as Record<string, Record<string, number>>;
  const start = new Date(`${month}-01T00:00:00Z`);
  const end = new Date(start);
  end.setUTCMonth(end.getUTCMonth() + 1);
  const rows = await basePrisma.linkClick.groupBy({
    by: ["label", "linkType"],
    where: {
      workspaceId,
      label: { in: businesses },
      linkType: { in: CLICK_TYPES },
      createdAt: { gte: start, lt: end },
    },
    _count: { _all: true },
  });
  const out: Record<string, Record<string, number>> = {};
  for (const row of rows) {
    if (!row.label) continue;
    out[row.label] = out[row.label] || {};
    out[row.label][row.linkType] = row._count._all;
  }
  return out;
}

export async function GET(req: NextRequest) {
  const session = await getAdminSession();
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const workspace = await getWorkspace();
  const month = req.nextUrl.searchParams.get("month") || new Date().toISOString().slice(0, 7);
  const today = new Date().toISOString().slice(0, 10);

  // Lazy lifecycle: release expired holds and end clients whose paid
  // period is over, so the ledger Chad sees is always current.
  await expireStalePackageHolds(workspace.id).catch(() => {});
  await expireEndedPackageClients(workspace.id).catch(() => {});

  const [applications, entries, starredCount, clients, reports, ledgerEvents] =
    await Promise.all([
      prisma.packageApplication.findMany({ orderBy: { createdAt: "desc" }, take: 100 }),
      prisma.placementEntry.findMany({
        where: { date: { startsWith: month } },
        orderBy: [{ date: "asc" }, { format: "asc" }],
      }),
      prisma.starredBoardSubscription.count({
        where: { status: { in: [...STARRED_SHOWING_STATUSES] } },
      }),
      prisma.packageClient.findMany({ orderBy: { createdAt: "desc" }, take: 100 }),
      prisma.packageReportDraft.findMany({
        where: { cycleMonth: month },
        orderBy: { updatedAt: "desc" },
      }),
      prisma.packageLedgerEvent.findMany({ orderBy: { createdAt: "desc" }, take: 40 }),
    ]);

  // Make-good queue: promised placements whose date passed without a
  // delivered mark, plus entries already flagged missed.
  const makeGoodQueue = await prisma.placementEntry.findMany({
    where: {
      OR: [
        { status: "missed" },
        { status: "scheduled", date: { lt: today } },
      ],
    },
    orderBy: { date: "asc" },
    take: 50,
  });

  const businesses = Array.from(
    new Set([...entries.map((e) => e.businessName), ...clients.map((c) => c.businessName)])
  );
  const clicksByBusiness = await clicksForMonth(workspace.id, month, businesses);

  const summary = Array.from(new Set(entries.map((e) => e.businessName))).map((name) => {
    const mine = entries.filter((e) => e.businessName === name);
    return {
      businessName: name,
      promisedFeatured: mine.filter((e) => e.format === "featured" && e.status !== "cancelled").length,
      deliveredFeatured: mine.filter((e) => e.format === "featured" && e.status === "delivered").length,
      promisedCompact: mine.filter((e) => e.format === "compact" && e.status !== "cancelled").length,
      deliveredCompact: mine.filter((e) => e.format === "compact" && e.status === "delivered").length,
      actions: mine.reduce((sum, e) => sum + e.actionCount, 0),
      clicks: clicksByBusiness[name] || {},
    };
  });

  const campaignDays = await prisma.adBooking.findMany({
    where: {
      date: { startsWith: month },
      type: "in_article",
      status: { in: ["approved", "pending_review", "pending_payment"] },
    },
    select: { date: true, sponsor: { select: { businessName: true } } },
    orderBy: { date: "asc" },
  });

  const appUrl = await getWorkspaceUrl();
  const clientViews = clients.map((client) => {
    const def = packageByKey(client.packageKey);
    const mine = entries.filter((e) => e.packageClientId === client.id);
    const count = (format: string, statuses: string[]) =>
      mine.filter((e) => e.format === format && statuses.indexOf(e.status) >= 0).length;
    const firstPlacement = mine
      .filter((e) => e.status === "proposed" || e.status === "scheduled")
      .map((e) => e.date)
      .sort()[0];
    const intakeUrl = `${appUrl}/package-intake/${client.intakeToken}`;
    return {
      ...client,
      intakeUrl,
      credits: {
        month,
        featuredAllowance: def?.featuredPerMonth ?? 0,
        compactAllowance: def?.compactPerMonth ?? 0,
        featuredProposed: count("featured", ["proposed"]),
        compactProposed: count("compact", ["proposed"]),
        featuredScheduled: count("featured", ["scheduled"]),
        compactScheduled: count("compact", ["scheduled"]),
        featuredDelivered: count("featured", ["delivered"]),
        compactDelivered: count("compact", ["delivered"]),
        featuredMissed: count("featured", ["missed"]),
        compactMissed: count("compact", ["missed"]),
        featuredCredited: count("featured", ["credited"]),
        compactCredited: count("compact", ["credited"]),
      },
      refreshAllowance: def?.refreshesPerMonth ?? 0,
      clicks: clicksByBusiness[client.businessName] || {},
      assetReminderDraft:
        client.assetDeadline && client.approvalStatus !== "approved"
          ? buildAssetReminder({
              businessName: client.businessName,
              contactName: client.contactName,
              packageName: def?.name || client.packageKey,
              assetDeadline: client.assetDeadline,
              firstPlacementDate: firstPlacement || null,
              intakeUrl,
            })
          : null,
      reviewReminderDraft:
        def?.monthlyReview && client.reviewStatus === "not_booked"
          ? buildReviewReminder({
              contactName: client.contactName,
              bookingUrl: PACKAGE_REVIEW_BOOKING_URL,
            })
          : null,
    };
  });

  const presentingHeld = clients.filter(
    (c) =>
      c.packageKey === "presenting_partner" &&
      ["pending_payment", "active", "past_due"].indexOf(c.status) >= 0
  ).length;
  const offerWallApproved = clients.filter((c) => c.offerWallStatus === "approved").length;

  return NextResponse.json({
    month,
    today,
    applications,
    entries,
    summary,
    clients: clientViews,
    reports,
    ledgerEvents,
    makeGoodQueue,
    campaignDays: campaignDays.map((c) => ({ date: c.date, businessName: c.sponsor.businessName })),
    capacity: {
      starredUsed: starredCount,
      starredCap: STARRED_MAX_SPOTS,
      presentingActive: presentingHeld,
      presentingCap: PRESENTING_PACKAGE_CAP,
      offerWallApproved,
      offerWallCap: OFFER_WALL_ACTIVE_CAP,
    },
    packages: PACKAGES,
    reviewBookingUrl: PACKAGE_REVIEW_BOOKING_URL,
  });
}

async function createManualEntry(workspaceId: string, body: Record<string, unknown>) {
  const businessName = str(body.businessName, 120);
  const format = str(body.format, 20);
  const date = str(body.date, 10);
  const text = str(body.body, 2000);
  if (!businessName || (format !== "featured" && format !== "compact") || !/^\d{4}-\d{2}-\d{2}$/.test(date) || !text) {
    return NextResponse.json({ error: "Business, format, issue date, and copy are required." }, { status: 400 });
  }
  const limit = format === "featured" ? FEATURED_WORD_LIMIT : COMPACT_WORD_LIMIT;
  if (wordCount(text) > limit) {
    return NextResponse.json({ error: `${format === "featured" ? "Featured ads" : "Solo spotlight listings"} are up to ${limit} words. This copy is ${wordCount(text)} words.` }, { status: 400 });
  }
  const ctaUrl = str(body.ctaUrl, 500);
  if (ctaUrl && !/^https?:\/\//i.test(ctaUrl)) {
    return NextResponse.json({ error: "Links must start with http:// or https://" }, { status: 400 });
  }
  const packageKey = str(body.packageKey, 40) || null;
  if (packageKey && !packageByKey(packageKey) && !["compact_single", "featured_single"].includes(packageKey)) {
    return NextResponse.json({ error: "Unknown package." }, { status: 400 });
  }
  const packageClientId = str(body.packageClientId, 60) || null;

  const sameDay = await prisma.placementEntry.findMany({
    where: { date, status: { in: OCCUPYING_STATUSES } },
    select: { businessName: true, format: true },
  });
  const slotTaken = sameDay.find((e) => e.format === format);
  if (slotTaken) {
    return NextResponse.json(
      { error: `The ${format} slot on ${date} is already promised to ${slotTaken.businessName}. One ${format} per issue.` },
      { status: 409 }
    );
  }
  if (format === "featured") {
    const campaign = await prisma.adBooking.findFirst({
      where: { date, type: "in_article", status: { in: ["approved", "pending_review", "pending_payment"] } },
      select: { id: true },
    });
    if (campaign) {
      return NextResponse.json(
        { error: `A featured campaign already runs on ${date}. One featured ad per issue, so pick another date.` },
        { status: 409 }
      );
    }
  }
  const clash = sameDay.find((e) => e.businessName.toLowerCase() === businessName.toLowerCase());
  if (clash) {
    return NextResponse.json(
      { error: `${businessName} already has a ${clash.format} placement on ${date}. Featured and solo spotlight appearances land on different dates.` },
      { status: 409 }
    );
  }
  const def = packageKey ? packageByKey(packageKey) : null;
  if (def) {
    const month = date.slice(0, 7);
    const mine = await prisma.placementEntry.count({
      where: {
        businessName,
        format,
        date: { startsWith: month },
        status: { in: OCCUPYING_STATUSES },
      },
    });
    const allowance = format === "featured" ? def.featuredPerMonth : def.compactPerMonth;
    if (mine >= allowance) {
      return NextResponse.json(
        { error: `${def.name} includes ${allowance} ${format} placements per calendar month, and ${businessName} already has ${mine} in ${month}.` },
        { status: 409 }
      );
    }
  }

  const entry = await prisma.placementEntry.create({
    data: {
      workspaceId,
      businessName,
      packageKey,
      format,
      date,
      headline: str(body.headline, 120) || null,
      body: text,
      ctaLabel: str(body.ctaLabel, 60) || null,
      ctaUrl: ctaUrl || null,
      imageUrl: str(body.imageUrl, 500) || null,
      actionCode: str(body.actionCode, 60) || null,
      notes: str(body.notes, 500) || null,
      packageClientId,
      cycleMonth: date.slice(0, 7),
      source: "manual",
    },
  });
  return NextResponse.json({ entry });
}

export async function POST(req: NextRequest) {
  const session = await getAdminSession();
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const workspace = await getWorkspace();
  const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
  const action = str(body.action, 40);

  try {
    if (!action || action === "create_entry") {
      return createManualEntry(workspace.id, body);
    }

    const clientId = str(body.clientId, 60);

    if (action === "propose_schedule") {
      const month = str(body.month, 7);
      if (!clientId || !/^\d{4}-\d{2}$/.test(month)) {
        return NextResponse.json({ error: "Client and month are required." }, { status: 400 });
      }
      const today = new Date().toISOString().slice(0, 10);
      const earliest = today.startsWith(month) ? today : undefined;
      const proposal = await proposeCycleSchedule(clientId, month, earliest);
      return NextResponse.json({ ok: true, proposal });
    }

    if (action === "accept_proposal") {
      const month = str(body.month, 7);
      if (!clientId || !/^\d{4}-\d{2}$/.test(month)) {
        return NextResponse.json({ error: "Client and month are required." }, { status: 400 });
      }
      const proposed = await prisma.placementEntry.findMany({
        where: { packageClientId: clientId, cycleMonth: month, status: "proposed" },
      });
      if (proposed.length === 0) {
        return NextResponse.json({ error: "No proposed placements to accept for that month." }, { status: 409 });
      }
      const pendingCopy = proposed.filter((e) => e.body === COPY_PENDING_BODY);
      if (pendingCopy.length > 0) {
        return NextResponse.json(
          {
            error: `${pendingCopy.length} proposed placement(s) still need approved copy. Finish creative intake (or edit the copy on the entry) before accepting, so nothing placeholder-shaped can reach an issue.`,
          },
          { status: 409 }
        );
      }
      // Re-check slots at accept time: another booking may have landed
      // since the proposal was generated.
      for (const entry of proposed) {
        const clash = await prisma.placementEntry.findFirst({
          where: {
            date: entry.date,
            format: entry.format,
            status: { in: ["scheduled", "delivered"] },
            id: { not: entry.id },
          },
          select: { businessName: true },
        });
        if (clash) {
          return NextResponse.json(
            { error: `The ${entry.format} slot on ${entry.date} was taken by ${clash.businessName} after this proposal. Regenerate the proposal.` },
            { status: 409 }
          );
        }
        const ownClash = await prisma.placementEntry.findFirst({
          where: {
            date: entry.date,
            businessName: entry.businessName,
            status: { in: ["scheduled", "delivered"] },
            id: { not: entry.id },
          },
          select: { format: true },
        });
        if (ownClash) {
          return NextResponse.json(
            { error: `${entry.businessName} already has a ${ownClash.format} placement on ${entry.date}. Featured and solo appearances land on different dates. Regenerate the proposal.` },
            { status: 409 }
          );
        }
        if (entry.format === "featured") {
          const campaign = await prisma.adBooking.findFirst({
            where: {
              date: entry.date,
              type: "in_article",
              status: { in: ["approved", "pending_review", "pending_payment"] },
            },
            select: { id: true },
          });
          if (campaign) {
            return NextResponse.json(
              { error: `A featured campaign now runs on ${entry.date}. Regenerate the proposal.` },
              { status: 409 }
            );
          }
        }
      }
      await prisma.placementEntry.updateMany({
        where: { packageClientId: clientId, cycleMonth: month, status: "proposed" },
        data: { status: "scheduled" },
      });
      const client = await prisma.packageClient.findFirst({ where: { id: clientId } });
      if (client) {
        await logPackageEvent(
          workspace.id,
          client.id,
          client.businessName,
          "schedule_accepted",
          `${month}: ${proposed.length} proposed placement(s) accepted and scheduled.`
        );
      }
      return NextResponse.json({ ok: true, accepted: proposed.length });
    }

    if (action === "make_good" || action === "credit_entry") {
      const entryId = str(body.entryId, 60);
      const entry = await prisma.placementEntry.findFirst({ where: { id: entryId } });
      if (!entry) return NextResponse.json({ error: "Placement not found." }, { status: 404 });
      if (action === "credit_entry") {
        await prisma.placementEntry.update({ where: { id: entry.id }, data: { status: "credited" } });
        await logPackageEvent(
          workspace.id,
          entry.packageClientId,
          entry.businessName,
          "placement_credited",
          `${entry.date} ${entry.format} placement credited back.`
        );
        return NextResponse.json({ ok: true });
      }
      const today = new Date().toISOString().slice(0, 10);
      const fromDate = today > entry.date ? today : entry.date;
      const months = [fromDate.slice(0, 7), nextMonth(fromDate.slice(0, 7))];
      const [occupied, campaigns] = await Promise.all([
        prisma.placementEntry.findMany({
          where: {
            date: { gte: `${months[0]}-01`, lt: `${nextMonth(months[1])}-01` },
            status: { in: OCCUPYING_STATUSES },
          },
          select: { businessName: true, packageClientId: true, format: true, date: true },
        }),
        prisma.adBooking.findMany({
          where: {
            date: { gte: `${months[0]}-01`, lt: `${nextMonth(months[1])}-01` },
            type: "in_article",
            status: { in: ["approved", "pending_review", "pending_payment"] },
          },
          select: { date: true },
        }),
      ]);
      const ownDates = occupied
        .filter((e) => e.businessName.toLowerCase() === entry.businessName.toLowerCase())
        .map((e) => e.date);
      const date = firstMakeGoodDate({
        format: entry.format === "featured" ? "featured" : "compact",
        fromDate,
        occupiedFeaturedDates: occupied.filter((e) => e.format === "featured").map((e) => e.date),
        occupiedCompactDates: occupied.filter((e) => e.format === "compact").map((e) => e.date),
        campaignDates: campaigns.map((c) => c.date),
        ownDates,
      });
      if (!date) {
        return NextResponse.json(
          { error: "No open slot in the next two months for a make-good. Credit the placement instead." },
          { status: 409 }
        );
      }
      await prisma.placementEntry.update({ where: { id: entry.id }, data: { status: "missed" } });
      const replacement = await prisma.placementEntry.create({
        data: {
          workspaceId: workspace.id,
          businessName: entry.businessName,
          packageKey: entry.packageKey,
          format: entry.format,
          date,
          headline: entry.headline,
          body: entry.body,
          ctaLabel: entry.ctaLabel,
          ctaUrl: entry.ctaUrl,
          imageUrl: entry.imageUrl,
          status: "proposed",
          actionCode: entry.actionCode,
          packageClientId: entry.packageClientId,
          cycleMonth: entry.cycleMonth || entry.date.slice(0, 7),
          source: "make_good",
          notes: `Make-good for the missed ${entry.date} placement. Accept in Admin > Packages to schedule.`,
        },
      });
      await logPackageEvent(
        workspace.id,
        entry.packageClientId,
        entry.businessName,
        "make_good_proposed",
        `Missed ${entry.date} ${entry.format} placement: make-good proposed for ${date}.`
      );
      return NextResponse.json({ ok: true, replacement });
    }

    if (action === "save_intake") {
      if (!clientId) return NextResponse.json({ error: "Client is required." }, { status: 400 });
      const client = await prisma.packageClient.findFirst({ where: { id: clientId } });
      if (!client) return NextResponse.json({ error: "Package client not found." }, { status: 404 });
      const fields = readIntakeFields(body);
      const error = validateIntake(client.packageKey, fields);
      if (error) return NextResponse.json({ error }, { status: 400 });
      const updated = await prisma.packageClient.update({
        where: { id: client.id },
        data: {
          ...fields,
          goal: fields.goal || null,
          offer: fields.offer || null,
          destinationUrl: fields.destinationUrl || null,
          actionCode: fields.actionCode || null,
          imageUrl: fields.imageUrl || null,
          offerWallText: fields.offerWallText || null,
          offerWallStatus:
            fields.offerWallText && client.offerWallStatus === "awaiting_offer"
              ? "queued"
              : client.offerWallStatus,
          approvalStatus: str(body.approvalStatus, 30) || client.approvalStatus,
        },
      });
      return NextResponse.json({ ok: true, client: updated });
    }

    if (action === "request_refresh") {
      if (!clientId) return NextResponse.json({ error: "Client is required." }, { status: 400 });
      const client = await prisma.packageClient.findFirst({ where: { id: clientId } });
      if (!client) return NextResponse.json({ error: "Package client not found." }, { status: 404 });
      const def = packageByKey(client.packageKey);
      const allowance = def?.refreshesPerMonth ?? 0;
      if (client.refreshesUsed >= allowance) {
        return NextResponse.json(
          { error: `${def?.name || "This package"} includes ${allowance} refresh(es) per month and ${client.refreshesUsed} are used.` },
          { status: 409 }
        );
      }
      const updated = await prisma.packageClient.update({
        where: { id: client.id },
        data: { refreshesUsed: client.refreshesUsed + 1, approvalStatus: "refresh_submitted" },
      });
      await logPackageEvent(
        workspace.id,
        client.id,
        client.businessName,
        "refresh_requested",
        `Creative refresh ${updated.refreshesUsed} of ${allowance} used this cycle.`
      );
      return NextResponse.json({ ok: true, client: updated });
    }

    if (action === "reset_refreshes") {
      if (!clientId) return NextResponse.json({ error: "Client is required." }, { status: 400 });
      const updated = await prisma.packageClient.update({
        where: { id: clientId },
        data: { refreshesUsed: 0, approvalRound: 0 },
      });
      return NextResponse.json({ ok: true, client: updated });
    }

    if (action === "sync_entitlements") {
      if (!clientId) return NextResponse.json({ error: "Client is required." }, { status: 400 });
      await grantPackageEntitlements(clientId);
      const client = await prisma.packageClient.findFirst({ where: { id: clientId } });
      return NextResponse.json({ ok: true, client });
    }

    if (action === "end_client") {
      if (!clientId) return NextResponse.json({ error: "Client is required." }, { status: 400 });
      await endPackageClient(clientId, "Ended by Chad in Admin > Packages.");
      return NextResponse.json({ ok: true });
    }

    if (action === "generate_report") {
      const month = str(body.month, 7);
      if (!clientId || !/^\d{4}-\d{2}$/.test(month)) {
        return NextResponse.json({ error: "Client and month are required." }, { status: 400 });
      }
      const client = await prisma.packageClient.findFirst({ where: { id: clientId } });
      if (!client) return NextResponse.json({ error: "Package client not found." }, { status: 404 });
      const def = packageByKey(client.packageKey);
      const [entries, nextEntries, clicks] = await Promise.all([
        prisma.placementEntry.findMany({
          where: { packageClientId: client.id, cycleMonth: month },
          orderBy: { date: "asc" },
        }),
        prisma.placementEntry.findMany({
          where: {
            packageClientId: client.id,
            status: { in: ["proposed", "scheduled"] },
            date: { gte: `${nextMonth(month)}-01` },
          },
          orderBy: { date: "asc" },
          take: 12,
        }),
        clicksForMonth(workspace.id, month, [client.businessName]),
      ]);
      const premiumLabel = client.premiumSubscriptionId
        ? client.premiumGrantedByPackage
          ? "active, included in your package"
          : "active on your standalone subscription"
        : "not set up yet";
      const starredLabel = def?.starred
        ? client.starredSubscriptionId
          ? "active in every issue, included in your package"
          : "not granted yet, we are resolving the pool spot"
        : null;
      const offerWallLabel =
        client.offerWallStatus === "approved"
          ? "approved and running for new subscribers"
          : client.offerWallStatus === "queued"
            ? "in the queue for suitability review"
            : client.offerWallStatus === "awaiting_offer"
              ? "waiting on your offer text"
              : client.offerWallStatus;
      const reportBody = buildPackageReport({
        businessName: client.businessName,
        packageName: def?.name || client.packageKey,
        month,
        featuredAllowance: def?.featuredPerMonth ?? 0,
        compactAllowance: def?.compactPerMonth ?? 0,
        entries,
        nextEntries,
        clicksByType: clicks[client.businessName] || {},
        premiumStatus: premiumLabel,
        starredStatus: starredLabel,
        offerWallStatus: offerWallLabel,
        renewalDate: client.currentPeriodEnd
          ? client.currentPeriodEnd.toISOString().slice(0, 10)
          : null,
        cancelAtPeriodEnd: client.cancelAtPeriodEnd || client.status === "cancelled",
        reviewStatus: def?.monthlyReview
          ? client.reviewStatus === "completed"
            ? "completed this month"
            : client.reviewStatus === "booked"
              ? `booked${client.reviewBookedFor ? ` for ${client.reviewBookedFor}` : ""}`
              : "not booked yet, pick a time any time"
          : null,
      });
      const report = await basePrisma.packageReportDraft.upsert({
        where: {
          workspaceId_packageClientId_cycleMonth: {
            workspaceId: workspace.id,
            packageClientId: client.id,
            cycleMonth: month,
          },
        },
        create: {
          workspaceId: workspace.id,
          packageClientId: client.id,
          businessName: client.businessName,
          cycleMonth: month,
          body: reportBody,
          status: "draft",
        },
        update: { body: reportBody, status: "draft" },
      });
      await logPackageEvent(
        workspace.id,
        client.id,
        client.businessName,
        "report_drafted",
        `${month} monthly report draft generated for Chad to approve. Nothing sent.`
      );
      return NextResponse.json({ ok: true, report });
    }

    if (action === "review_placement_edit") {
      // Client-proposed ad edit from the portal: approve copies pending
      // fields over the live ad; reject discards them. The live ad never
      // changes without this step.
      const entryId = str(body.entryId, 80);
      const decision = str(body.decision, 20);
      if (!entryId || !["approve", "reject"].includes(decision)) {
        return NextResponse.json({ error: "Entry and decision are required." }, { status: 400 });
      }
      const entry = await prisma.placementEntry.findFirst({ where: { id: entryId } });
      if (!entry) return NextResponse.json({ error: "Placement not found." }, { status: 404 });
      if (entry.editStatus !== "pending" || !entry.pendingBody) {
        return NextResponse.json({ error: "No pending client edit on this placement." }, { status: 400 });
      }
      const updated = await prisma.placementEntry.update({
        where: { id: entry.id },
        data:
          decision === "approve"
            ? {
                headline: entry.pendingHeadline,
                body: entry.pendingBody,
                ctaLabel: entry.pendingCtaLabel,
                ctaUrl: entry.pendingCtaUrl,
                imageUrl: entry.pendingImageUrl,
                pendingHeadline: null,
                pendingBody: null,
                pendingCtaLabel: null,
                pendingCtaUrl: null,
                pendingImageUrl: null,
                editStatus: "approved",
              }
            : {
                pendingHeadline: null,
                pendingBody: null,
                pendingCtaLabel: null,
                pendingCtaUrl: null,
                pendingImageUrl: null,
                editStatus: "rejected",
              },
      });
      if (entry.packageClientId) {
        await logPackageEvent(
          workspace.id,
          entry.packageClientId,
          entry.businessName,
          decision === "approve" ? "placement_edit_approved" : "placement_edit_rejected",
          `Chad ${decision === "approve" ? "approved" : "rejected"} the client's proposed edit to their ${entry.format} placement on ${entry.date}.`
        ).catch(() => {});
      }
      return NextResponse.json({ ok: true, entry: updated });
    }

    return NextResponse.json({ error: "Unknown action." }, { status: 400 });
  } catch (err) {
    if (err instanceof PackageFulfillmentError) {
      return NextResponse.json({ error: err.message }, { status: err.status });
    }
    console.error("Admin packages action failed:", err);
    return NextResponse.json({ error: "Something went wrong. Check the server log." }, { status: 500 });
  }
}

export async function PATCH(req: NextRequest) {
  const session = await getAdminSession();
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const workspace = await getWorkspace();
  const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
  const id = str(body.id, 60);
  if (!id) return NextResponse.json({ error: "Id is required." }, { status: 400 });

  if (body.kind === "application") {
    const status = str(body.status, 20);
    if (!APP_STATUSES.includes(status)) return NextResponse.json({ error: "Pick a valid status." }, { status: 400 });
    if (status === "approved" || status === "active" || status === "invoiced") {
      const app = await prisma.packageApplication.findFirst({ where: { id } });
      if (!app) return NextResponse.json({ error: "Application not found." }, { status: 404 });
      if (app.packageKey === "presenting_partner") {
        const held = await prisma.packageClient.findMany({
          where: {
            packageKey: "presenting_partner",
            status: { in: ["pending_payment", "active", "past_due"] },
          },
          select: { businessName: true, category: true, applicationId: true },
        });
        const others = held.filter((h) => h.applicationId !== id);
        if (others.length >= PRESENTING_PACKAGE_CAP) {
          return NextResponse.json(
            { error: `Presenting Partner is capped at ${PRESENTING_PACKAGE_CAP} initially and both positions are taken or held.` },
            { status: 409 }
          );
        }
        if (app.category) {
          const clash = others.find(
            (h) => h.category && h.category.toLowerCase() === app.category!.toLowerCase()
          );
          if (clash) {
            return NextResponse.json(
              { error: `Category exclusivity: ${clash.businessName} already holds the ${app.category} category among Presenting Partners.` },
              { status: 409 }
            );
          }
        }
        const starredUsed = await prisma.starredBoardSubscription.count({
          where: { status: { in: [...STARRED_SHOWING_STATUSES] } },
        });
        if (starredUsed + others.length >= STARRED_MAX_SPOTS) {
          return NextResponse.json(
            { error: "All five Starred Community Partners spots are taken or held, and a Presenting Partner consumes one." },
            { status: 409 }
          );
        }
      }
    }
    const application = await prisma.packageApplication.update({
      where: { id },
      data: { status, notes: typeof body.notes === "string" ? body.notes.slice(0, 1000) : undefined },
    });
    return NextResponse.json({ application });
  }

  if (body.kind === "entry") {
    const data: Record<string, unknown> = {};
    const entry = await prisma.placementEntry.findFirst({ where: { id } });
    if (!entry) return NextResponse.json({ error: "Placement not found." }, { status: 404 });
    if (typeof body.status === "string") {
      if (!ENTRY_STATUSES.includes(body.status)) return NextResponse.json({ error: "Pick a valid status." }, { status: 400 });
      data.status = body.status;
      if (body.status === "delivered") data.deliveredAt = new Date();
    }
    if (typeof body.actionCount === "number" && Number.isFinite(body.actionCount)) {
      data.actionCount = Math.max(0, Math.floor(body.actionCount));
    }
    if (typeof body.notes === "string") data.notes = body.notes.slice(0, 500);
    if (typeof body.body === "string" && body.body.trim()) {
      const limit = entry.format === "featured" ? FEATURED_WORD_LIMIT : COMPACT_WORD_LIMIT;
      if (wordCount(body.body) > limit) {
        return NextResponse.json(
          { error: `This placement is up to ${limit} words. This copy is ${wordCount(body.body)} words.` },
          { status: 400 }
        );
      }
      data.body = body.body.trim().slice(0, 2000);
    }
    if (typeof body.headline === "string") data.headline = body.headline.trim().slice(0, 120) || null;
    if (typeof body.ctaUrl === "string") {
      if (body.ctaUrl && !/^https?:\/\//i.test(body.ctaUrl)) {
        return NextResponse.json({ error: "Links must start with http:// or https://" }, { status: 400 });
      }
      data.ctaUrl = body.ctaUrl.trim().slice(0, 500) || null;
    }
    if (typeof body.date === "string" && /^\d{4}-\d{2}-\d{2}$/.test(body.date) && body.date !== entry.date) {
      const clash = await prisma.placementEntry.findFirst({
        where: { date: body.date, status: { in: OCCUPYING_STATUSES }, id: { not: id } },
        select: { businessName: true, format: true },
      });
      if (clash && clash.format === entry.format) {
        return NextResponse.json(
          { error: `The ${entry.format} slot on ${body.date} is already promised to ${clash.businessName}.` },
          { status: 409 }
        );
      }
      if (clash && clash.businessName.toLowerCase() === entry.businessName.toLowerCase()) {
        return NextResponse.json(
          { error: `${entry.businessName} already has a ${clash.format} placement on ${body.date}. Featured and solo appearances land on different dates.` },
          { status: 409 }
        );
      }
      data.date = body.date;
    }
    const updated = await prisma.placementEntry.update({ where: { id }, data });
    return NextResponse.json({ entry: updated });
  }

  if (body.kind === "client") {
    const client = await prisma.packageClient.findFirst({ where: { id } });
    if (!client) return NextResponse.json({ error: "Package client not found." }, { status: 404 });
    const data: Record<string, unknown> = {};
    if (typeof body.offerWallStatus === "string") {
      const status = body.offerWallStatus;
      if (!["awaiting_offer", "queued", "approved", "declined", "expired"].includes(status)) {
        return NextResponse.json({ error: "Pick a valid Offer Wall status." }, { status: 400 });
      }
      if (status === "approved" && client.offerWallStatus !== "approved") {
        if (!client.offerWallText) {
          return NextResponse.json({ error: "The client has not supplied offer text yet." }, { status: 409 });
        }
        const approved = await prisma.packageClient.count({
          where: { offerWallStatus: "approved", id: { not: id } },
        });
        if (approved >= OFFER_WALL_ACTIVE_CAP) {
          return NextResponse.json(
            { error: `The Welcome Offer Wall is capped at ${OFFER_WALL_ACTIVE_CAP} approved offers and it is full. This offer stays queued.` },
            { status: 409 }
          );
        }
      }
      data.offerWallStatus = status;
    }
    if (typeof body.approvalStatus === "string") {
      const status = body.approvalStatus;
      if (!["not_started", "submitted", "changes_requested", "approved", "refresh_submitted"].includes(status)) {
        return NextResponse.json({ error: "Pick a valid approval status." }, { status: 400 });
      }
      data.approvalStatus = status;
      // One approval round per variation: asking for changes consumes
      // the round, and the count is visible before Chad asks again.
      if (status === "changes_requested" && client.approvalStatus !== "changes_requested") {
        data.approvalRound = client.approvalRound + 1;
      }
    }
    if (typeof body.reviewStatus === "string") {
      if (!["not_included", "not_booked", "booked", "completed"].includes(body.reviewStatus)) {
        return NextResponse.json({ error: "Pick a valid review status." }, { status: 400 });
      }
      data.reviewStatus = body.reviewStatus;
    }
    if (typeof body.reviewBookedFor === "string") {
      data.reviewBookedFor = body.reviewBookedFor.slice(0, 60) || null;
    }
    if (typeof body.category === "string") data.category = body.category.trim().slice(0, 80) || null;
    if (typeof body.notes === "string") data.notes = body.notes.slice(0, 1000) || null;
    const updated = await prisma.packageClient.update({ where: { id }, data });
    await logPackageEvent(
      workspace.id,
      client.id,
      client.businessName,
      "client_updated",
      `Admin update: ${Object.keys(data).join(", ") || "no fields"}.`
    );
    return NextResponse.json({ client: updated });
  }

  if (body.kind === "report") {
    const data: Record<string, unknown> = {};
    if (typeof body.status === "string") {
      if (!["draft", "approved"].includes(body.status)) {
        return NextResponse.json({ error: "Pick draft or approved." }, { status: 400 });
      }
      data.status = body.status;
    }
    if (typeof body.body === "string" && body.body.trim()) {
      data.body = body.body.slice(0, 8000);
    }
    const report = await prisma.packageReportDraft.update({ where: { id }, data });
    return NextResponse.json({ report });
  }

  return NextResponse.json({ error: "Unknown kind." }, { status: 400 });
}

export async function DELETE(req: NextRequest) {
  const session = await getAdminSession();
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const id = req.nextUrl.searchParams.get("id") || "";
  if (!id) return NextResponse.json({ error: "Id is required." }, { status: 400 });
  await prisma.placementEntry.deleteMany({
    where: { id, status: { in: ["scheduled", "proposed"] } },
  });
  return NextResponse.json({ ok: true });
}
