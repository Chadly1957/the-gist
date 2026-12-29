import { basePrisma } from "@/lib/db-base";
import { prisma } from "@/lib/db";
import { getWorkspaceUrl, withWorkspace } from "@/lib/workspace";
import { NextRequest, NextResponse } from "next/server";
import { getEmailClient, htmlToText } from "@/lib/email";
import { resolveDealsPlaceholders, type DealsCopy } from "@/lib/template-renderer";
import { loadDealsVariantMaps, resolveDealsForRecipient } from "@/lib/plus-newsletter";
import { queueNewsletterSend } from "@/lib/newsletter-send";
import {
  validateComposePayload,
  scheduledRecoveryAction,
} from "@/lib/newsletter-scheduling";
import {
  SEND_CHUNK_SIZE,
  RETRY_BACKOFF_MS,
  failureDisposition,
  paceDelayMs,
  type SendFailureInfo,
} from "@/lib/send-pacing";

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
  body: "Hundreds of deals from local businesses and your favorite stores. $15 a year. Renews yearly, cancel anytime.",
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

type RecipientRow = {
  id: string;
  email: string;
  subscriberId: string | null;
  sendAttempts: number;
};

// Terminal bookkeeping for a send with nobody left sendable. Unknown =
// claimed, unrecorded, no definite refusal: provider outcome genuinely
// unknown, never auto-resent. Failed = claimed, unrecorded, provider
// explicitly refused (definite): known not-sent, reason on the row.
async function finalizeSend(send: QueuedSend, total: number) {
  const recorded = await prisma.newsletterRecipient.count({
    where: { newsletterSendId: send.id, resendEmailId: { not: null } },
  });
  const unknown = await prisma.newsletterRecipient.count({
    where: {
      newsletterSendId: send.id,
      resendEmailId: null,
      claimedAt: { not: null },
      sendFailureDefinite: false,
    },
  });
  const failed = total - recorded - unknown;
  const parts: string[] = [];
  if (unknown > 0)
    parts.push(
      `${unknown} recipient(s) were claimed but the provider result is unknown. They were NOT resent automatically, to prevent duplicates. Check before any manual resend.`
    );
  if (failed > 0)
    parts.push(
      `${failed} recipient(s) were refused by the provider and not delivered (reason recorded on each recipient).`
    );
  await prisma.newsletterSend.update({
    where: { id: send.id },
    data: {
      status: "sent",
      recipientCount: recorded,
      processingStartedAt: null,
      sendError: parts.length ? parts.join(" ") : null,
    },
  });
  return { status: 200, sent: recorded, remaining: 0, unknown, failed };
}

// Send the remaining recipients of one queued send. Recipients that already
// have a resendEmailId were accepted by the provider and are never re-sent,
// so a run killed halfway (deploy, timeout) resumes cleanly on the next run.
async function processSend(send: QueuedSend) {
  const total = await prisma.newsletterRecipient.count({
    where: { newsletterSendId: send.id },
  });
  // Sendable = never recorded AND never claimed. Claimed-but-unrecorded
  // recipients had an unknown provider outcome (crash mid-batch or an
  // ambiguous failure); they are NEVER auto-resent. No double sends,
  // ever (Chad, Dec 28, 2026). The unknown count is surfaced on the
  // send row instead. One exception, added Dec 29: a recipient the
  // provider DEFINITELY refused (SMTP reply code, e.g. SES throttling)
  // was not accepted, so unclaiming and retrying it cannot double-send.
  const pendingCount = await prisma.newsletterRecipient.count({
    where: { newsletterSendId: send.id, resendEmailId: null, claimedAt: null },
  });

  if (pendingCount === 0) return finalizeSend(send, total);

  const allSettings = Object.fromEntries(
    (await prisma.setting.findMany()).map((r) => [r.key, r.value])
  );
  const emailClient = await getEmailClient(allSettings);
  if (!emailClient) {
    await prisma.newsletterSend.update({
      where: { id: send.id },
      data: { status: "failed", processingStartedAt: null, sendError: "No email client configured." },
    });
    return { status: 500, error: "no email client configured" };
  }

  const client = emailClient;
  const appUrl = await getWorkspaceUrl();
  const dealsCopy = (send.dealsCopy as DealsCopy | null) ?? DEALS_DEFAULT_COPY;
  const dealsMaps = await loadDealsVariantMaps(send.workspaceId);

  // Pacing (Dec 29, 2026): chunk starts stay at least 1.1s apart, so
  // the send rate cannot exceed ~9.09/second no matter how fast the
  // provider answers. Before this, per-chunk sendBatch calls reset
  // the SMTP pool's rateLimit every chunk and Dec 28 sends ran
  // ~24-26/second into SES's 14/second ceiling. See lib/send-pacing.ts.
  let lastChunkStartedAt: number | null = null;
  let providerFailed = false;

  // Mail one already-claimed chunk; record every outcome. Returns the
  // rows that were definitely refused with attempts remaining, for a
  // backed-off retry round. Those rows are unclaimed first: the
  // provider refused them, so a retry (this run or a later cron run
  // if this one dies) cannot double-send.
  async function attemptChunk(chunk: RecipientRow[]): Promise<RecipientRow[]> {
    const subscriberIds = chunk
      .map((r) => r.subscriberId)
      .filter((id): id is string => !!id);
    const refCodes = subscriberIds.length
      ? await (prisma as any).referralCode.findMany({
          where: { subscriberId: { in: subscriberIds } },
        })
      : [];
    const refCodeMap = new Map<string, string>(
      refCodes.map((rc: { subscriberId: string; code: string }) => [rc.subscriberId, rc.code])
    );

    const personalized = chunk.map((r) => {
      const refCode = (r.subscriberId && refCodeMap.get(r.subscriberId)) || "nocode";
      const personalizedHtml = resolveDealsForRecipient(
        send.htmlBody
          .replaceAll("RIDPLACEHOLDER", r.id)
          .replaceAll("EMAILPLACEHOLDER", encodeURIComponent(r.email))
          .replaceAll("REFCODEPLACEHOLDER", refCode),
        r.email,
        dealsCopy,
        appUrl,
        dealsMaps,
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

    const wait = paceDelayMs(lastChunkStartedAt, Date.now());
    if (wait > 0) await new Promise((res) => setTimeout(res, wait));
    lastChunkStartedAt = Date.now();

    const result = await client.sendBatch(personalized);
    if (!result.success) {
      // Whole-batch failure is ambiguous: some messages may have been
      // accepted. The chunk stays claimed and is never auto-resent;
      // the reason is recorded on each row.
      providerFailed = true;
      await prisma.newsletterRecipient.updateMany({
        where: { id: { in: chunk.map((r) => r.id) } },
        data: {
          sendAttempts: { increment: 1 },
          sendFailure: (result.error ?? "Provider batch failed.").slice(0, 500),
          sendFailureDefinite: false,
        },
      });
      return [];
    }

    const retryRows: RecipientRow[] = [];
    await Promise.all(
      chunk.map(async (row, i) => {
        const d = (result.data ?? [])[i];
        if (d?.id) {
          await prisma.newsletterRecipient.update({
            where: { id: row.id },
            data: { resendEmailId: d.id, sendFailure: null, sendFailureDefinite: false },
          });
          return;
        }
        const failure: SendFailureInfo = d?.error ?? {
          message: "Provider returned no message id and no error.",
          definite: false,
          retryable: false,
        };
        const disposition = failureDisposition(failure, row.sendAttempts);
        if (disposition === "retry") {
          await prisma.newsletterRecipient.update({
            where: { id: row.id },
            data: {
              claimedAt: null,
              claimToken: null,
              sendAttempts: { increment: 1 },
              sendFailure: failure.message,
              sendFailureDefinite: true,
            },
          });
          retryRows.push({ ...row, sendAttempts: row.sendAttempts + 1 });
        } else {
          // terminal-definite (known refusal, no more retries) or
          // unknown-claimed (ambiguous): stays claimed either way,
          // never auto-resent. Only the recorded kind differs.
          await prisma.newsletterRecipient.update({
            where: { id: row.id },
            data: {
              sendAttempts: { increment: 1 },
              sendFailure: failure.message,
              sendFailureDefinite: disposition === "terminal-definite",
            },
          });
        }
      })
    );
    return retryRows;
  }

  // Claim-before-send, in small chunks. Each chunk is claimed atomically
  // (claimedAt + claimToken) BEFORE the provider sees it, then only the
  // rows this invocation actually won are mailed. A crash anywhere after
  // the claim leaves those recipients claimed-and-unrecorded, excluded
  // from every future run: at most a few missed emails, never a double.
  async function claimChunk(candidateIds: string[]): Promise<RecipientRow[]> {
    const claimToken = `q_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 12)}`;
    await prisma.newsletterRecipient.updateMany({
      where: { id: { in: candidateIds }, resendEmailId: null, claimedAt: null },
      data: { claimedAt: new Date(), claimToken },
    });
    return prisma.newsletterRecipient.findMany({
      where: { newsletterSendId: send.id, claimToken },
      select: { id: true, email: true, subscriberId: true, sendAttempts: true },
    });
  }

  // Rows refused this run wait for the backed-off retry rounds below,
  // not immediate re-pickup by the main loop at full pace.
  const deferredIds = new Set<string>();
  let retryList: RecipientRow[] = [];
  for (;;) {
    const candidates = await prisma.newsletterRecipient.findMany({
      where: {
        newsletterSendId: send.id,
        resendEmailId: null,
        claimedAt: null,
        ...(deferredIds.size ? { id: { notIn: Array.from(deferredIds) } } : {}),
      },
      select: { id: true },
      take: SEND_CHUNK_SIZE,
      orderBy: { createdAt: "asc" },
    });
    if (candidates.length === 0) break;
    const chunk = await claimChunk(candidates.map((c) => c.id));
    if (chunk.length === 0) continue; // another processor won these rows
    const refused = await attemptChunk(chunk);
    for (const row of refused) {
      deferredIds.add(row.id);
      retryList.push(row);
    }
    if (providerFailed) break;
  }

  // Same-run retry rounds for definite refusals (throttling), with
  // backoff. Bounded by MAX_SEND_ATTEMPTS across runs; rows still
  // unclaimed when this run ends are picked up by the next cron run,
  // which is safe because the provider refused them.
  for (const backoffMs of RETRY_BACKOFF_MS) {
    if (retryList.length === 0 || providerFailed) break;
    await new Promise((res) => setTimeout(res, backoffMs));
    const nextRound: RecipientRow[] = [];
    for (let i = 0; i < retryList.length; i += SEND_CHUNK_SIZE) {
      const slice = retryList.slice(i, i + SEND_CHUNK_SIZE);
      const chunk = await claimChunk(slice.map((r) => r.id));
      if (chunk.length === 0) continue;
      nextRound.push(...(await attemptChunk(chunk)));
      if (providerFailed) break;
    }
    retryList = nextRound;
  }

  const stillRemaining = await prisma.newsletterRecipient.count({
    where: { newsletterSendId: send.id, resendEmailId: null, claimedAt: null },
  });
  if (stillRemaining === 0) return finalizeSend(send, total);
  if (Date.now() - new Date(send.sentAt).getTime() > STUCK_AFTER_MS) {
    await prisma.newsletterSend.update({
      where: { id: send.id },
      data: { status: "failed", processingStartedAt: null },
    });
    return { status: 500, error: `${stillRemaining} recipients never sent after 1 hour` };
  }
  await prisma.newsletterSend.update({
    where: { id: send.id },
    data: { status: "sending", processingStartedAt: null },
  });
  const recordedNow = await prisma.newsletterRecipient.count({
    where: { newsletterSendId: send.id, resendEmailId: { not: null } },
  });
  return {
    status: providerFailed ? 502 : 200,
    sent: recordedNow,
    remaining: stillRemaining,
    ...(providerFailed ? { error: "provider batch failed; claimed chunk not resent" } : {}),
  };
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

  // --- Scheduled issues due now -------------------------------------
  // Claim each due row atomically (scheduled -> sending): overlapping
  // cron invocations cannot both queue the same issue. The claimed
  // issue is rendered FRESH through queueNewsletterSend (weather,
  // board, sponsors, subscribers all send-day), which creates the one
  // NewsletterSend row (unique scheduledNewsletterId) that the queue
  // processor below then mails with claim-before-send recipients.
  const scheduledResults = [];
  const now = new Date();

  // Stale-claim recovery first: a claim older than the lease with no
  // send row ever created returns to scheduled; if a send row exists,
  // link to it and never queue a second send.
  const staleClaims = await basePrisma.scheduledNewsletter.findMany({
    where: { status: "sending" },
  });
  for (const row of staleClaims) {
    const existingSend = await basePrisma.newsletterSend.findUnique({
      where: { scheduledNewsletterId: row.id },
      select: { id: true },
    });
    const action = scheduledRecoveryAction(row, !!existingSend, now, PROCESSING_LEASE_MS);
    if (action === "link-existing-send") {
      await basePrisma.scheduledNewsletter.updateMany({
        where: { id: row.id, status: "sending" },
        data: {
          status: "sent",
          sentNewsletterId: existingSend?.id ?? row.sentNewsletterId,
          error: null,
        },
      });
      scheduledResults.push({ scheduledId: row.id, recovered: "linked-existing-send" });
    } else if (action === "return-to-scheduled") {
      await basePrisma.scheduledNewsletter.updateMany({
        where: { id: row.id, status: "sending" },
        data: { status: "scheduled", claimedAt: null },
      });
      scheduledResults.push({ scheduledId: row.id, recovered: "returned-to-scheduled" });
    }
  }

  const due = await basePrisma.scheduledNewsletter.findMany({
    where: { status: "scheduled", scheduledFor: { lte: now } },
    orderBy: { scheduledFor: "asc" },
  });
  for (const row of due) {
    const claimed = await basePrisma.scheduledNewsletter.updateMany({
      where: { id: row.id, status: "scheduled", scheduledFor: { lte: new Date() } },
      data: { status: "sending", claimedAt: new Date() },
    });
    if (claimed.count === 0) {
      scheduledResults.push({ scheduledId: row.id, skipped: "already claimed or cancelled" });
      continue;
    }
    try {
      const workspace = await basePrisma.workspace.findUnique({
        where: { id: row.workspaceId },
      });
      if (!workspace) throw new Error("Workspace not found.");
      const parsed = validateComposePayload(row.payload);
      if (!parsed.ok) throw new Error(parsed.error);
      const result = await withWorkspace(workspace, () =>
        queueNewsletterSend(parsed.payload, {
          scheduledNewsletterId: row.id,
          requireAllArticles: true,
        })
      );
      if (result.status === "draft") {
        await basePrisma.scheduledNewsletter.updateMany({
          where: { id: row.id, status: "sending" },
          data: {
            status: "failed",
            sentNewsletterId: result.sendId,
            error: "No email client configured for this city. Nothing was sent.",
          },
        });
        scheduledResults.push({ scheduledId: row.id, status: 500, error: "no email client" });
        continue;
      }
      await basePrisma.scheduledNewsletter.updateMany({
        where: { id: row.id, status: "sending" },
        data: { status: "sent", sentNewsletterId: result.sendId, error: null },
      });
      scheduledResults.push({
        scheduledId: row.id,
        workspace: workspace.slug,
        sendId: result.sendId,
        recipients: result.recipientCount,
      });
    } catch (error) {
      // If the send row was created before the failure, link to it:
      // the issue is queued exactly once and must never be re-queued.
      const existingSend = await basePrisma.newsletterSend
        .findUnique({ where: { scheduledNewsletterId: row.id }, select: { id: true } })
        .catch(() => null);
      if (existingSend) {
        await basePrisma.scheduledNewsletter.updateMany({
          where: { id: row.id, status: "sending" },
          data: { status: "sent", sentNewsletterId: existingSend.id, error: null },
        });
        scheduledResults.push({ scheduledId: row.id, recovered: "linked-existing-send" });
      } else {
        const message = error instanceof Error ? error.message : String(error);
        await basePrisma.scheduledNewsletter.updateMany({
          where: { id: row.id, status: "sending" },
          data: { status: "failed", error: message },
        });
        scheduledResults.push({ scheduledId: row.id, status: 500, error: message });
      }
    }
  }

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
    { scheduled: scheduledResults, results },
    { status: results.some((r) => r.status === 500) ? 500 : 200 }
  );
}
