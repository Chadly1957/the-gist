import { NextRequest, NextResponse } from "next/server";
import { getAdminSession } from "@/lib/auth";
import { basePrisma } from "@/lib/db-base";
import { deriveReaderState } from "@/lib/reader-segments";
import {
  REWARD_KIND_CROSSWORD,
  REWARD_KIND_DIRECTORY,
  REWARD_KIND_MATCH,
  REWARD_KIND_WORDY,
} from "@/lib/rewards";

export const dynamic = "force-dynamic";

const DAILY_TASK_KINDS = [
  REWARD_KIND_CROSSWORD,
  REWARD_KIND_WORDY,
  REWARD_KIND_MATCH,
  REWARD_KIND_DIRECTORY,
];
const LEDGER_LIMIT = 200;
const RECIPIENT_LIMIT = 200;
const LINK_CLICK_LIMIT = 100;
const REFERRAL_LIMIT = 50;
const RECENT_SEND_LIMIT = 20;

// GET /api/admin/rewards/readers/[id]?workspace=<slug>
// Reader detail for one Subscriber in one workspace: points ledger history,
// purchases breakdown, referrals, and engagement detail. The id is the
// Subscriber id; points live per workspace, so the workspace slug is
// required. No schema changes: everything here is computed from existing
// rows, the same sources as the list route and the Analytics reader detail.
export async function GET(
  req: NextRequest,
  { params }: { params: { id: string } }
) {
  const session = await getAdminSession();
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const { searchParams } = new URL(req.url);
  const workspaceParam = searchParams.get("workspace") || "";
  const ws = workspaceParam
    ? await basePrisma.workspace.findUnique({
        where: { slug: workspaceParam },
        select: { id: true, slug: true, name: true },
      })
    : null;
  if (!ws) return NextResponse.json({ error: "Unknown workspace." }, { status: 400 });
  const wid = ws.id;
  const id = params.id;

  const subscriber = await basePrisma.subscriber.findFirst({
    where: { id, workspaceId: wid },
    select: {
      id: true,
      email: true,
      firstName: true,
      subscribedAt: true,
      active: true,
      utmSource: true,
      utmMedium: true,
      utmCampaign: true,
      referrer: true,
    },
  });
  if (!subscriber) return NextResponse.json({ error: "Reader not found." }, { status: 404 });
  const email = subscriber.email;

  const cutoff = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000);

  const [
    balanceRows,
    earnedRows,
    redeemedRows,
    taskRows,
    ledgerRows,
    orders,
    deals,
    minis,
    code,
    recipients,
  ] = await Promise.all([
    basePrisma.rewardPointEntry.groupBy({
      by: ["subscriberId"],
      where: { workspaceId: wid, subscriberId: id },
      _sum: { points: true },
    }),
    basePrisma.rewardPointEntry.groupBy({
      by: ["subscriberId"],
      where: { workspaceId: wid, subscriberId: id, points: { gt: 0 } },
      _sum: { points: true },
    }),
    basePrisma.rewardPointEntry.groupBy({
      by: ["subscriberId"],
      where: { workspaceId: wid, subscriberId: id, points: { lt: 0 } },
      _sum: { points: true },
    }),
    basePrisma.rewardPointEntry.groupBy({
      by: ["kind"],
      where: {
        workspaceId: wid,
        subscriberId: id,
        kind: { in: DAILY_TASK_KINDS },
        createdAt: { gte: cutoff },
      },
      _count: true,
    }),
    basePrisma.rewardPointEntry.findMany({
      where: { workspaceId: wid, subscriberId: id },
      orderBy: { createdAt: "desc" },
      take: LEDGER_LIMIT,
      select: { id: true, kind: true, points: true, sourceRef: true, note: true, createdAt: true },
    }),
    basePrisma.productOrder.findMany({
      where: { workspaceId: wid, email },
      orderBy: { createdAt: "desc" },
      select: {
        id: true,
        amountCents: true,
        pointsApplied: true,
        status: true,
        createdAt: true,
        paidAt: true,
        fulfilledAt: true,
        product: { select: { name: true } },
      },
    }),
    basePrisma.couponBookPurchase.findMany({
      where: { workspaceId: wid, email },
      orderBy: { createdAt: "desc" },
      select: {
        id: true,
        active: true,
        isLifetime: true,
        accessUntil: true,
        subscriptionStatus: true,
        cancelAtPeriodEnd: true,
        createdAt: true,
      },
    }),
    basePrisma.miniPurchase.findMany({
      where: { workspaceId: wid, email },
      orderBy: { createdAt: "desc" },
      select: {
        id: true,
        createdAt: true,
        mini: { select: { title: true, priceCents: true } },
      },
    }),
    basePrisma.referralCode.findFirst({
      where: { workspaceId: wid, subscriberId: id },
      select: { id: true, code: true },
    }),
    basePrisma.newsletterRecipient.findMany({
      where: { workspaceId: wid, email },
      orderBy: { createdAt: "desc" },
      take: RECIPIENT_LIMIT,
      select: {
        id: true,
        newsletterSendId: true,
        openedAt: true,
        openCount: true,
        clickedAt: true,
        clickCount: true,
        unsubscribedAt: true,
        createdAt: true,
        newsletterSend: { select: { subject: true, sentAt: true } },
      },
    }),
  ]);

  const recipientIds = recipients.map((r) => r.id);
  const [linkClicks, referredSignups, referredBySignup] = await Promise.all([
    recipientIds.length > 0
      ? basePrisma.linkClick.findMany({
          where: { workspaceId: wid, newsletterRecipientId: { in: recipientIds } },
          orderBy: { createdAt: "desc" },
          take: LINK_CLICK_LIMIT,
          select: { url: true, label: true, linkType: true, createdAt: true },
        })
      : Promise.resolve([]),
    code
      ? basePrisma.referralSignup.findMany({
          where: { workspaceId: wid, referralCodeId: code.id },
          orderBy: { createdAt: "desc" },
          take: REFERRAL_LIMIT,
          select: { newSubscriberId: true, createdAt: true },
        })
      : Promise.resolve([]),
    basePrisma.referralSignup.findFirst({
      where: { workspaceId: wid, newSubscriberId: id },
      select: { referralCode: { select: { subscriberId: true } } },
    }),
  ]);

  const referredIds = referredSignups
    .map((r) => r.newSubscriberId)
    .filter((v): v is string => !!v);
  const [referredSubscribers, referredBy] = await Promise.all([
    referredIds.length > 0
      ? basePrisma.subscriber.findMany({
          where: { workspaceId: wid, id: { in: referredIds } },
          select: { id: true, email: true, firstName: true },
        })
      : Promise.resolve([]),
    referredBySignup
      ? basePrisma.subscriber.findFirst({
          where: { id: referredBySignup.referralCode.subscriberId, workspaceId: wid },
          select: { id: true, email: true, firstName: true },
        })
      : Promise.resolve(null),
  ]);
  const referredById = new Map(referredSubscribers.map((s) => [s.id, s]));

  const balance = (balanceRows[0] as any)?._sum.points ?? 0;
  const earned = (earnedRows[0] as any)?._sum.points ?? 0;
  const redeemed = -((redeemedRows[0] as any)?._sum.points ?? 0);
  const tasksByKind: Record<string, number> = {
    crossword: 0,
    wordy: 0,
    match: 0,
    directory: 0,
  };
  for (const r of taskRows as any[]) tasksByKind[r.kind] = r._count;
  const tasksTotal =
    tasksByKind.crossword + tasksByKind.wordy + tasksByKind.match + tasksByKind.directory;

  const periodRecipients = recipients.filter((r) => r.newsletterSend.sentAt >= cutoff);
  const opens30 = periodRecipients.filter((r) => r.openedAt).length;
  const openEvents30 = periodRecipients.reduce((sum, r) => sum + r.openCount, 0);
  const clicks30 = periodRecipients.filter((r) => r.clickedAt).length;
  const clickEvents30 = periodRecipients.reduce((sum, r) => sum + r.clickCount, 0);
  const lifetimeOpens = recipients.filter((r) => r.openedAt).length;
  const lifetimeOpenEvents = recipients.reduce((sum, r) => sum + r.openCount, 0);
  const lifetimeClickEvents = recipients.reduce((sum, r) => sum + r.clickCount, 0);
  const lastOpenedAt = recipients.reduce<Date | null>(
    (max, r) => (r.openedAt && (!max || r.openedAt > max) ? r.openedAt : max),
    null
  );
  const lastClickedAt = recipients.reduce<Date | null>(
    (max, r) => (r.clickedAt && (!max || r.clickedAt > max) ? r.clickedAt : max),
    null
  );
  const unsubscribedAt = recipients.reduce<Date | null>(
    (max, r) => (r.unsubscribedAt && (!max || r.unsubscribedAt > max) ? r.unsubscribedAt : max),
    null
  );

  const clickByType: Record<string, number> = {};
  for (const c of linkClicks) clickByType[c.linkType] = (clickByType[c.linkType] ?? 0) + 1;

  const paidOrders = orders.filter((o) => o.status === "paid");
  const spentCents = paidOrders.reduce((sum, o) => sum + o.amountCents, 0);
  const pointsAppliedTotal = orders.reduce((sum, o) => sum + (o.pointsApplied ?? 0), 0);

  return NextResponse.json({
    reader: {
      id: subscriber.id,
      email: subscriber.email,
      firstName: subscriber.firstName,
      subscribedAt: subscriber.subscribedAt,
      active: subscriber.active,
      workspace: { slug: ws.slug, name: ws.name },
      state: deriveReaderState({
        subscribedAt: subscriber.subscribedAt,
        opens30,
        lifetimeOpens,
      }),
      utmSource: subscriber.utmSource,
      utmMedium: subscriber.utmMedium,
      utmCampaign: subscriber.utmCampaign,
      referrer: subscriber.referrer,
      referredBy: referredBy
        ? { id: referredBy.id, email: referredBy.email, firstName: referredBy.firstName }
        : null,
    },
    points: {
      balance,
      earned,
      redeemed,
      tasks30d: { ...tasksByKind, total: tasksTotal },
      ledger: ledgerRows.map((e) => ({
        id: e.id,
        kind: e.kind,
        points: e.points,
        sourceRef: e.sourceRef,
        note: e.note,
        createdAt: e.createdAt,
      })),
      ledgerCapped: ledgerRows.length >= LEDGER_LIMIT,
    },
    purchases: {
      orders: orders.map((o) => ({
        id: o.id,
        name: o.product.name,
        amountCents: o.amountCents,
        pointsApplied: o.pointsApplied,
        status: o.status,
        createdAt: o.createdAt,
        paidAt: o.paidAt,
        fulfilledAt: o.fulfilledAt,
      })),
      deals: deals.map((d) => ({
        id: d.id,
        active: d.active,
        isLifetime: d.isLifetime,
        accessUntil: d.accessUntil,
        subscriptionStatus: d.subscriptionStatus,
        cancelAtPeriodEnd: d.cancelAtPeriodEnd,
        createdAt: d.createdAt,
      })),
      minis: minis.map((m) => ({
        id: m.id,
        title: m.mini.title,
        priceCents: m.mini.priceCents,
        createdAt: m.createdAt,
      })),
      totals: {
        count: paidOrders.length + deals.filter((d) => d.active).length + minis.length,
        spentCents,
        pointsAppliedTotal,
      },
    },
    referrals: {
      code: code?.code ?? null,
      referredCount: referredSignups.length,
      referred: referredSignups.map((r) => {
        const s = referredById.get(r.newSubscriberId ?? "");
        return {
          id: r.newSubscriberId,
          email: s?.email ?? null,
          firstName: s?.firstName ?? null,
          at: r.createdAt,
        };
      }),
    },
    engagement: {
      opens30,
      openEvents30,
      clicks30,
      clickEvents30,
      sendsReceived30: periodRecipients.length,
      lifetimeOpens,
      lifetimeOpenEvents,
      lifetimeClickEvents,
      lastOpenedAt,
      lastClickedAt,
      unsubscribedAt,
      clickByType,
      recentSends: recipients.slice(0, RECENT_SEND_LIMIT).map((r) => ({
        id: r.newsletterSendId,
        subject: r.newsletterSend.subject,
        sentAt: r.newsletterSend.sentAt,
        opened: !!r.openedAt,
        openCount: r.openCount,
        clicked: !!r.clickedAt,
        clickCount: r.clickCount,
      })),
    },
  });
}
