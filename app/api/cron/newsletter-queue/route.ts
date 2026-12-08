import { basePrisma } from "@/lib/db-base";
import { prisma } from "@/lib/db";
import { getWorkspaceUrl, withWorkspace } from "@/lib/workspace";
import { NextRequest, NextResponse } from "next/server";
import { getEmailClient, htmlToText } from "@/lib/email";
import { DEALS_BUYER_COPY, resolveDealsPlaceholders, type DealsCopy } from "@/lib/template-renderer";

export const dynamic = "force-dynamic";

// A full Decatur send takes ~2 minutes of SES pacing; give the processor
// the same 5-minute ceiling as the admin send routes.
export const maxDuration = 300;

// If a send is still incomplete an hour after it was queued, something is
// wrong with the provider rather than slow — stop retrying and surface it
// as failed instead of retrying forever.
const STUCK_AFTER_MS = 60 * 60 * 1000;

// The cron fires every minute, but a full send takes longer than a minute.
// Claim each send atomically before touching recipients so overlapping cron
// invocations cannot all read the same resendEmailId=null rows and mail the
// same people again. The lease is longer than maxDuration (300s), so a live
// processor is never reclaimed; a dead one becomes retryable after 10m.
const PROCESSING_LEASE_MS = 10 * 60 * 1000;

// Fallback if a queued send predates the dealsCopy column (should not
// happen for rows queued after this change; the column is set at queue
// time). Mirrors DEALS_DEFAULT_COPY in lib/template-renderer.
const DEALS_DEFAULT_COPY: DealsCopy = {
  headline: "Introducing The Gist Deals",
  body: "Hundreds of deals from local businesses and your favorite stores. $15 once, yours for life.",
  buttonLabel: "Get the Book",
};

type QueuedSend = {
  id: string;
  workspaceId: string;
  subject: string;
  htmlBody: string;
  dealsCopy: unknown;
  sentAt: Date;
  processingStartedAt: Date | null;
};

// Send the remaining recipients of one queued send. Recipients that already
// have a resendEmailId were accepted by the provider and are never re-sent,
// so a run killed halfway (deploy, timeout) resumes cleanly on the next run.
async function processSend(send: QueuedSend) {
  const remaining = await prisma.newsletterRecipient.findMany({
    where: { newsletterSendId: send.id, resendEmailId: null },
    select: { id: true, email: true, subscriberId: true },
  });
  const total = await prisma.newsletterRecipient.count({
    where: { newsletterSendId: send.id },
  });

  if (remaining.length === 0) {
    await prisma.newsletterSend.update({
      where: { id: send.id },
      data: { status: "sent", recipientCount: total, processingStartedAt: null },
    });
    return { status: 200, sent: total, remaining: 0 };
  }

  const allSettings = Object.fromEntries(
    (await prisma.setting.findMany()).map((r) => [r.key, r.value])
  );
  const emailClient = await getEmailClient(allSettings);
  if (!emailClient) {
    await prisma.newsletterSend.update({
      where: { id: send.id },
      data: { status: "failed", processingStartedAt: null },
    });
    return { status: 500, error: "no email client configured" };
  }

  const appUrl = await getWorkspaceUrl();
  const dealsCopy = (send.dealsCopy as DealsCopy | null) ?? DEALS_DEFAULT_COPY;

  // Deals buyers get the portal variant with their magic token; everyone
  // else gets the buy-now pitch. Re-derived here from the live tables.
  const purchases = await prisma.couponBookPurchase.findMany({
    where: { active: true },
    select: { email: true, magicToken: true },
  });
  const buyerTokens = new Map(
    purchases.map((p) => [p.email.toLowerCase(), p.magicToken])
  );

  const subscriberIds = remaining
    .map((r) => r.subscriberId)
    .filter((id): id is string => !!id);
  const refCodes = await (prisma as any).referralCode.findMany({
    where: { subscriberId: { in: subscriberIds } },
  });
  const refCodeMap = new Map<string, string>(
    refCodes.map((rc: { subscriberId: string; code: string }) => [rc.subscriberId, rc.code])
  );

  const personalized = remaining.map((r) => {
    const refCode = (r.subscriberId && refCodeMap.get(r.subscriberId)) || "nocode";
    const buyerToken = buyerTokens.get(r.email.toLowerCase());
    const personalizedHtml = resolveDealsPlaceholders(
      send.htmlBody
        .replaceAll("RIDPLACEHOLDER", r.id)
        .replaceAll("EMAILPLACEHOLDER", encodeURIComponent(r.email))
        .replaceAll("REFCODEPLACEHOLDER", refCode),
      buyerToken ? DEALS_BUYER_COPY : dealsCopy,
      buyerToken ? `${appUrl}/deals?token=${buyerToken}` : `${appUrl}/deals?source=newsletter`
    );
    const unsubUrl = `${appUrl}/api/unsubscribe?r=${r.id}&email=${encodeURIComponent(r.email)}`;
    return {
      to: r.email,
      subject: send.subject,
      htmlBody: personalizedHtml,
      textBody: htmlToText(personalizedHtml),
      headers: {
        "List-Unsubscribe": `<${unsubUrl}>`,
        "List-Unsubscribe-Post": "List-Unsubscribe=One-Click",
      },
    };
  });

  const result = await emailClient.sendBatch(personalized);
  if (!result.success) {
    await prisma.newsletterSend.update({
      where: { id: send.id },
      data: { status: "failed", processingStartedAt: null },
    });
    return { status: 502, error: result.error };
  }

  await Promise.all(
    (result.data ?? []).map((d, i) =>
      d?.id
        ? prisma.newsletterRecipient.update({
            where: { id: remaining[i].id },
            data: { resendEmailId: d.id },
          })
        : Promise.resolve()
    )
  );

  const stillRemaining = await prisma.newsletterRecipient.count({
    where: { newsletterSendId: send.id, resendEmailId: null },
  });
  if (stillRemaining === 0) {
    await prisma.newsletterSend.update({
      where: { id: send.id },
      data: { status: "sent", recipientCount: total, processingStartedAt: null },
    });
    return { status: 200, sent: total, remaining: 0 };
  }
  if (Date.now() - new Date(send.sentAt).getTime() > STUCK_AFTER_MS) {
    await prisma.newsletterSend.update({
      where: { id: send.id },
      data: { status: "failed", processingStartedAt: null },
    });
    return { status: 500, error: `${stillRemaining} recipients never accepted after 1 hour` };
  }
  await prisma.newsletterSend.update({
    where: { id: send.id },
    data: { status: "sending", processingStartedAt: null },
  });
  return { status: 200, sent: total - stillRemaining, remaining: stillRemaining };
}

// Every minute: work through queued newsletter sends, oldest first, one
// workspace at a time. Sends are serialized here on purpose: two
// concurrent SES sends would push ~25 messages/second against the 14/s
// ceiling and throttle. The user-facing trigger returns immediately, so
// queuing Decatur and Effingham at the same time from two tabs never waits
// on either — the queue, not the browser, does the waiting.
export async function GET(req: NextRequest) {
  const secret = process.env.CRON_SECRET;
  const provided =
    req.headers.get("authorization")?.replace("Bearer ", "") ||
    new URL(req.url).searchParams.get("secret");
  if (!secret || provided !== secret)
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const leaseCutoff = new Date(Date.now() - PROCESSING_LEASE_MS);
  const claimable = {
    OR: [
      { status: "sending" },
      {
        status: "processing",
        OR: [
          { processingStartedAt: null },
          { processingStartedAt: { lt: leaseCutoff } },
        ],
      },
    ],
  };
  const queued = await basePrisma.newsletterSend.findMany({
    where: claimable,
    orderBy: { sentAt: "asc" },
  });

  const results = [];
  for (const send of queued) {
    // Atomic claim: exactly one overlapping cron invocation wins. Losers
    // skip this send instead of mailing the same recipients again.
    const claimed = await basePrisma.newsletterSend.updateMany({
      where: { id: send.id, ...claimable },
      data: { status: "processing", processingStartedAt: new Date() },
    });
    if (claimed.count === 0) {
      results.push({ sendId: send.id, status: 200, skipped: "already processing" });
      continue;
    }
    try {
      const workspace = await basePrisma.workspace.findUnique({
        where: { id: send.workspaceId },
      });
      if (!workspace) {
        await basePrisma.newsletterSend.update({
          where: { id: send.id },
          data: { status: "failed", processingStartedAt: null },
        });
        results.push({ sendId: send.id, status: 500, error: "workspace not found" });
        continue;
      }
      const result = await withWorkspace(workspace, () => processSend(send as QueuedSend));
      results.push({ sendId: send.id, workspace: workspace.slug, ...result });
    } catch (error) {
      console.error("Newsletter queue failed", send.id, error);
      results.push({ sendId: send.id, status: 500 });
    }
  }
  return NextResponse.json(
    { results },
    { status: results.some((r) => r.status === 500) ? 500 : 200 }
  );
}
