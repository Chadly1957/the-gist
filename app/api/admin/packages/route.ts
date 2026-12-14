import { NextRequest, NextResponse } from "next/server";
import { getAdminSession } from "@/lib/auth";
import { getWorkspace } from "@/lib/workspace";
import { prisma } from "@/lib/db";
import { basePrisma } from "@/lib/db-base";
import { PACKAGES, packageByKey, wordCount, FEATURED_WORD_LIMIT, COMPACT_WORD_LIMIT, PRESENTING_PACKAGE_CAP } from "@/lib/packages";
import { STARRED_MAX_SPOTS, STARRED_SHOWING_STATUSES } from "@/lib/starred-board";

export const dynamic = "force-dynamic";

// Admin > Packages: package applications plus the manual placement
// calendar and ledger. Capacity rules enforced here, before anything
// is promised: at most one featured and one compact per issue date,
// one client never has featured and compact on the same date, word
// limits per format, Presenting package cap, and Starred pool shared
// with standalone Starred subscribers (Presenting consumes one).

const APP_STATUSES = ["new", "approved", "declined", "invoiced", "active", "ended"];
const ENTRY_STATUSES = ["scheduled", "delivered", "missed", "credited", "cancelled"];

function str(v: unknown, max: number): string {
  return typeof v === "string" ? v.trim().slice(0, max) : "";
}

export async function GET(req: NextRequest) {
  const session = await getAdminSession();
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const workspace = await getWorkspace();
  const month = req.nextUrl.searchParams.get("month") || new Date().toISOString().slice(0, 7);
  const [applications, entries, starredCount] = await Promise.all([
    prisma.packageApplication.findMany({ orderBy: { createdAt: "desc" }, take: 100 }),
    prisma.placementEntry.findMany({
      where: { date: { startsWith: month } },
      orderBy: [{ date: "asc" }, { format: "asc" }],
    }),
    prisma.starredBoardSubscription.count({ where: { status: { in: [...STARRED_SHOWING_STATUSES] } } }),
  ]);

  // Promised vs delivered per business for the month, plus recorded
  // clicks by business label across every advertiser link type,
  // including Presenting and Board clicks that older reports excluded.
  // Recorded clicks are totals: not unique clickers, not bot-filtered.
  const businesses = Array.from(new Set(entries.map((e) => e.businessName)));
  const clickRows = businesses.length
    ? await basePrisma.linkClick.groupBy({
        by: ["label", "linkType"],
        where: {
          workspaceId: workspace.id,
          label: { in: businesses },
          linkType: {
            in: [
              "featured_ad",
              "compact_reminder",
              "in_article_ad",
              "spotlight",
              "presenting_sponsor",
              "presenting_logo_bar",
              "presenting_spotlight",
              "board",
            ],
          },
          createdAt: {
            gte: new Date(`${month}-01T00:00:00Z`),
            lt: new Date(new Date(`${month}-01T00:00:00Z`).setUTCMonth(new Date(`${month}-01T00:00:00Z`).getUTCMonth() + 1)),
          },
        },
        _count: { _all: true },
      })
    : [];
  const clicksByBusiness: Record<string, Record<string, number>> = {};
  for (const row of clickRows) {
    if (!row.label) continue;
    clicksByBusiness[row.label] = clicksByBusiness[row.label] || {};
    clicksByBusiness[row.label][row.linkType] = row._count._all;
  }
  const summary = businesses.map((name) => {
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

  const presentingActive = applications.filter(
    (a) => a.packageKey === "presenting_partner" && ["approved", "invoiced", "active"].includes(a.status)
  ).length;

  return NextResponse.json({
    month,
    applications,
    entries,
    summary,
    campaignDays: campaignDays.map((c) => ({ date: c.date, businessName: c.sponsor.businessName })),
    capacity: {
      starredUsed: starredCount,
      starredCap: STARRED_MAX_SPOTS,
      presentingActive,
      presentingCap: PRESENTING_PACKAGE_CAP,
    },
    packages: PACKAGES,
  });
}

export async function POST(req: NextRequest) {
  const session = await getAdminSession();
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const workspace = await getWorkspace();
  const body = await req.json().catch(() => ({}));

  // Create a placement entry on the manual calendar.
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

  const sameDay = await prisma.placementEntry.findMany({
    where: { date, status: { in: ["scheduled", "delivered"] } },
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
  // Monthly package count check, so a client is never promised more
  // appearances than their package includes in a calendar month.
  const def = packageKey ? packageByKey(packageKey) : null;
  if (def) {
    const month = date.slice(0, 7);
    const mine = await prisma.placementEntry.count({
      where: {
        businessName,
        format,
        date: { startsWith: month },
        status: { in: ["scheduled", "delivered"] },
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
      workspaceId: workspace.id,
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
    },
  });
  return NextResponse.json({ entry });
}

export async function PATCH(req: NextRequest) {
  const session = await getAdminSession();
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const body = await req.json().catch(() => ({}));
  const id = str(body.id, 60);
  if (!id) return NextResponse.json({ error: "Id is required." }, { status: 400 });

  if (body.kind === "application") {
    const status = str(body.status, 20);
    if (!APP_STATUSES.includes(status)) return NextResponse.json({ error: "Pick a valid status." }, { status: 400 });
    if (status === "approved" || status === "active" || status === "invoiced") {
      const app = await prisma.packageApplication.findFirst({ where: { id } });
      if (!app) return NextResponse.json({ error: "Application not found." }, { status: 404 });
      if (app.packageKey === "presenting_partner") {
        const others = await prisma.packageApplication.count({
          where: {
            packageKey: "presenting_partner",
            status: { in: ["approved", "invoiced", "active"] },
            id: { not: id },
          },
        });
        if (others >= PRESENTING_PACKAGE_CAP) {
          return NextResponse.json(
            { error: `Presenting Partner is capped at ${PRESENTING_PACKAGE_CAP} initially and both positions are taken.` },
            { status: 409 }
          );
        }
        const starredUsed = await prisma.starredBoardSubscription.count({
          where: { status: { in: [...STARRED_SHOWING_STATUSES] } },
        });
        if (starredUsed >= STARRED_MAX_SPOTS) {
          return NextResponse.json(
            { error: "All five Starred Community Partners spots are taken, and a Presenting Partner consumes one." },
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
    if (typeof body.status === "string") {
      if (!ENTRY_STATUSES.includes(body.status)) return NextResponse.json({ error: "Pick a valid status." }, { status: 400 });
      data.status = body.status;
      if (body.status === "delivered") data.deliveredAt = new Date();
    }
    if (typeof body.actionCount === "number" && Number.isFinite(body.actionCount)) {
      data.actionCount = Math.max(0, Math.floor(body.actionCount));
    }
    if (typeof body.notes === "string") data.notes = body.notes.slice(0, 500);
    const entry = await prisma.placementEntry.update({ where: { id }, data });
    return NextResponse.json({ entry });
  }

  return NextResponse.json({ error: "Unknown kind." }, { status: 400 });
}

export async function DELETE(req: NextRequest) {
  const session = await getAdminSession();
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const id = req.nextUrl.searchParams.get("id") || "";
  if (!id) return NextResponse.json({ error: "Id is required." }, { status: 400 });
  await prisma.placementEntry.deleteMany({ where: { id, status: "scheduled" } });
  return NextResponse.json({ ok: true });
}
