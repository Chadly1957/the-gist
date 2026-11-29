import { NextRequest, NextResponse } from "next/server";
import { getAdminSession } from "@/lib/auth";
import { basePrisma } from "@/lib/db-base";
import { deriveReaderState, type ReaderState } from "@/lib/reader-segments";
import {
  REWARD_KIND_CROSSWORD,
  REWARD_KIND_DIRECTORY,
  REWARD_KIND_MATCH,
  REWARD_KIND_WORDY,
} from "@/lib/rewards";

export const dynamic = "force-dynamic";

const PAGE_SIZE = 50;
const DAILY_TASK_KINDS = [
  REWARD_KIND_CROSSWORD,
  REWARD_KIND_WORDY,
  REWARD_KIND_MATCH,
  REWARD_KIND_DIRECTORY,
];

type SortKey =
  | "points"
  | "earned"
  | "redeemed"
  | "referrals"
  | "purchases"
  | "spent"
  | "opens30"
  | "lifetimeOpens"
  | "lastOpened"
  | "subscribedAt"
  | "email";

const SORT_KEYS: SortKey[] = [
  "points",
  "earned",
  "redeemed",
  "referrals",
  "purchases",
  "spent",
  "opens30",
  "lifetimeOpens",
  "lastOpened",
  "subscribedAt",
  "email",
];

interface ReaderRow {
  id: string;
  email: string;
  firstName: string | null;
  subscribedAt: string;
  active: boolean;
  workspace: { slug: string; name: string };
  points: number;
  earned: number;
  redeemed: number;
  referrals: number;
  purchases: number;
  spentCents: number;
  dealsOwned: boolean;
  opens30: number;
  lifetimeOpens: number;
  openEvents: number;
  clickEvents: number;
  sendsReceived: number;
  tasks30d: number;
  lastOpenedAt: string | null;
  lastClickedAt: string | null;
  state: ReaderState;
}

function sortValue(row: ReaderRow, sort: SortKey): number | string | null {
  switch (sort) {
    case "points":
      return row.points;
    case "earned":
      return row.earned;
    case "redeemed":
      return row.redeemed;
    case "referrals":
      return row.referrals;
    case "purchases":
      return row.purchases;
    case "spent":
      return row.spentCents;
    case "opens30":
      return row.opens30;
    case "lifetimeOpens":
      return row.lifetimeOpens;
    case "lastOpened":
      return row.lastOpenedAt;
    case "subscribedAt":
      return row.subscribedAt;
    case "email":
      return row.email;
  }
}

function compareRows(a: ReaderRow, b: ReaderRow, sort: SortKey, dir: "asc" | "desc"): number {
  const av = sortValue(a, sort);
  const bv = sortValue(b, sort);
  // Missing values always sort last, in either direction.
  if (av == null && bv == null) return a.email.localeCompare(b.email);
  if (av == null) return 1;
  if (bv == null) return -1;
  let cmp: number;
  if (typeof av === "number" && typeof bv === "number") cmp = av - bv;
  else cmp = String(av).localeCompare(String(bv));
  if (cmp !== 0) return dir === "desc" ? -cmp : cmp;
  return a.email.localeCompare(b.email);
}

// GET /api/admin/rewards/readers?search=&page=&workspace=all|slug&sort=points&dir=desc
// One row per Subscriber (a reader subscribed in both cities appears once
// per city, because points live per workspace). Balances come from the
// append-only ledger (SUM of points), engagement from NewsletterRecipient
// rows matched by email, the same rule the Analytics reader detail uses.
// No schema changes: everything here is computed from existing rows.
export async function GET(req: NextRequest) {
  const session = await getAdminSession();
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const { searchParams } = new URL(req.url);
  const search = searchParams.get("search") || "";
  const page = Math.max(1, parseInt(searchParams.get("page") || "1", 10) || 1);
  const workspaceParam = searchParams.get("workspace") || "all";
  const sortParam = searchParams.get("sort") || "points";
  const sort: SortKey = (SORT_KEYS as string[]).includes(sortParam)
    ? (sortParam as SortKey)
    : "points";
  const dir: "asc" | "desc" = searchParams.get("dir") === "asc" ? "asc" : "desc";

  let workspaceId: string | null = null;
  if (workspaceParam !== "all") {
    const ws = await basePrisma.workspace.findUnique({
      where: { slug: workspaceParam },
      select: { id: true },
    });
    if (!ws) return NextResponse.json({ error: "Unknown workspace." }, { status: 400 });
    workspaceId = ws.id;
  }

  const where: any = {};
  if (workspaceId) where.workspaceId = workspaceId;
  if (search) {
    where.OR = [
      { email: { contains: search, mode: "insensitive" } },
      { firstName: { contains: search, mode: "insensitive" } },
    ];
  }

  const [subscribers, total] = await Promise.all([
    basePrisma.subscriber.findMany({
      where,
      include: { workspace: { select: { slug: true, name: true } } },
      orderBy: { subscribedAt: "desc" },
    }),
    basePrisma.subscriber.count({ where }),
  ]);

  const cutoff = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000);
  const ids = subscribers.map((s) => s.id);
  const emails = subscribers.map((s) => s.email);
  const wsIds = subscribers
    .map((s) => s.workspaceId)
    .filter((v, i, a) => a.indexOf(v) === i);

  const [
    balances,
    earnedRows,
    redeemedRows,
    taskRows,
    codes,
    recipientLife,
    recipientOpenedLife,
    recipientOpens30,
    productOrders,
    dealsBooks,
    minis,
  ] = await Promise.all([
    basePrisma.rewardPointEntry.groupBy({
      by: ["workspaceId", "subscriberId"],
      where: { workspaceId: { in: wsIds }, subscriberId: { in: ids } },
      _sum: { points: true },
    }),
    basePrisma.rewardPointEntry.groupBy({
      by: ["workspaceId", "subscriberId"],
      where: { workspaceId: { in: wsIds }, subscriberId: { in: ids }, points: { gt: 0 } },
      _sum: { points: true },
    }),
    basePrisma.rewardPointEntry.groupBy({
      by: ["workspaceId", "subscriberId"],
      where: { workspaceId: { in: wsIds }, subscriberId: { in: ids }, points: { lt: 0 } },
      _sum: { points: true },
    }),
    basePrisma.rewardPointEntry.groupBy({
      by: ["workspaceId", "subscriberId"],
      where: {
        workspaceId: { in: wsIds },
        subscriberId: { in: ids },
        kind: { in: DAILY_TASK_KINDS },
        createdAt: { gte: cutoff },
      },
      _count: true,
    }),
    basePrisma.referralCode.findMany({
      where: { workspaceId: { in: wsIds }, subscriberId: { in: ids } },
      select: { id: true, subscriberId: true, workspaceId: true },
    }),
    basePrisma.newsletterRecipient.groupBy({
      by: ["workspaceId", "email"],
      where: { workspaceId: { in: wsIds }, email: { in: emails } },
      _sum: { openCount: true, clickCount: true },
      _max: { openedAt: true, clickedAt: true },
      _count: true,
    }),
    basePrisma.newsletterRecipient.groupBy({
      by: ["workspaceId", "email"],
      where: { workspaceId: { in: wsIds }, email: { in: emails }, openedAt: { not: null } },
      _count: true,
    }),
    basePrisma.newsletterRecipient.groupBy({
      by: ["workspaceId", "email"],
      where: {
        workspaceId: { in: wsIds },
        email: { in: emails },
        openedAt: { not: null },
        newsletterSend: { sentAt: { gte: cutoff } },
      },
      _count: true,
    }),
    basePrisma.productOrder.groupBy({
      by: ["workspaceId", "email"],
      where: { workspaceId: { in: wsIds }, email: { in: emails }, status: "paid" },
      _count: true,
      _sum: { amountCents: true },
    }),
    basePrisma.couponBookPurchase.groupBy({
      by: ["workspaceId", "email"],
      where: { workspaceId: { in: wsIds }, email: { in: emails }, active: true },
      _count: true,
    }),
    basePrisma.miniPurchase.groupBy({
      by: ["workspaceId", "email"],
      where: { workspaceId: { in: wsIds }, email: { in: emails } },
      _count: true,
    }),
  ]);

  const codeIds = codes.map((c) => c.id);
  const referralCounts =
    codeIds.length > 0
      ? await basePrisma.referralSignup.groupBy({
          by: ["workspaceId", "referralCodeId"],
          where: { workspaceId: { in: wsIds }, referralCodeId: { in: codeIds } },
          _count: true,
        })
      : [];

  const numByKey = (rows: { _sum: { points: number | null } }[]): Record<string, number> => {
    const out: Record<string, number> = {};
    for (const r of rows as any[]) {
      out[r.workspaceId + "|" + r.subscriberId] = r._sum.points ?? 0;
    }
    return out;
  };
  const countByKey = (rows: { _count: number }[], keyFn: (r: any) => string): Record<string, number> => {
    const out: Record<string, number> = {};
    for (const r of rows as any[]) out[keyFn(r)] = r._count;
    return out;
  };
  const emailCountByKey = (rows: { _count: number }[]): Record<string, number> =>
    countByKey(rows, (r) => r.workspaceId + "|" + r.email);

  const balanceByKey = numByKey(balances);
  const earnedByKey = numByKey(earnedRows);
  const redeemedByKey = numByKey(redeemedRows);
  const tasksByKey = countByKey(taskRows, (r) => r.workspaceId + "|" + r.subscriberId);
  const codeBySubscriber: Record<string, string> = {};
  for (const c of codes) codeBySubscriber[c.workspaceId + "|" + c.subscriberId] = c.id;
  const referralsByCode: Record<string, number> = {};
  for (const r of referralCounts as any[]) {
    referralsByCode[r.workspaceId + "|" + r.referralCodeId] = r._count;
  }

  const lifeByEmail: Record<string, (typeof recipientLife)[number]> = {};
  for (const r of recipientLife) lifeByEmail[r.workspaceId + "|" + r.email] = r;
  const lifetimeOpensByEmail = emailCountByKey(recipientOpenedLife);
  const opens30ByEmail = emailCountByKey(recipientOpens30);
  const productCountByEmail = emailCountByKey(productOrders);
  const productSpentByEmail: Record<string, number> = {};
  for (const r of productOrders as any[]) {
    productSpentByEmail[r.workspaceId + "|" + r.email] = r._sum.amountCents ?? 0;
  }
  const dealsByEmail = emailCountByKey(dealsBooks);
  const minisByEmail = emailCountByKey(minis);

  const rows: ReaderRow[] = subscribers.map((s) => {
    const sidKey = s.workspaceId + "|" + s.id;
    const emailKey = s.workspaceId + "|" + s.email;
    const points = balanceByKey[sidKey] ?? 0;
    const earned = earnedByKey[sidKey] ?? 0;
    const redeemed = -(redeemedByKey[sidKey] ?? 0);
    const codeId = codeBySubscriber[sidKey];
    const referrals = codeId ? referralsByCode[s.workspaceId + "|" + codeId] ?? 0 : 0;
    const productCount = productCountByEmail[emailKey] ?? 0;
    const dealsCount = dealsByEmail[emailKey] ?? 0;
    const miniCount = minisByEmail[emailKey] ?? 0;
    const life = lifeByEmail[emailKey];
    const lifetimeOpens = lifetimeOpensByEmail[emailKey] ?? 0;
    const opens30 = opens30ByEmail[emailKey] ?? 0;
    return {
      id: s.id,
      email: s.email,
      firstName: s.firstName,
      subscribedAt: s.subscribedAt.toISOString(),
      active: s.active,
      workspace: { slug: s.workspace.slug, name: s.workspace.name },
      points,
      earned,
      redeemed,
      referrals,
      purchases: productCount + dealsCount + miniCount,
      spentCents: productSpentByEmail[emailKey] ?? 0,
      dealsOwned: dealsCount > 0,
      opens30,
      lifetimeOpens,
      openEvents: life?._sum.openCount ?? 0,
      clickEvents: life?._sum.clickCount ?? 0,
      sendsReceived: life?._count ?? 0,
      tasks30d: tasksByKey[sidKey] ?? 0,
      lastOpenedAt: life?._max.openedAt ? life._max.openedAt.toISOString() : null,
      lastClickedAt: life?._max.clickedAt ? life._max.clickedAt.toISOString() : null,
      state: deriveReaderState({
        subscribedAt: s.subscribedAt,
        opens30,
        lifetimeOpens,
      }),
    };
  });

  rows.sort((a, b) => compareRows(a, b, sort, dir));

  const totalPoints = rows.reduce((sum, r) => sum + r.points, 0);
  const readersWithPoints = rows.filter((r) => r.points > 0).length;

  const start = (page - 1) * PAGE_SIZE;
  return NextResponse.json({
    readers: rows.slice(start, start + PAGE_SIZE),
    total,
    page,
    limit: PAGE_SIZE,
    totals: { totalPoints, readersWithPoints },
  });
}
