import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { basePrisma } from "@/lib/db-base";
import { getAdminSession } from "@/lib/auth";
import { getWorkspace } from "@/lib/workspace";
import { validateComposePayload } from "@/lib/newsletter-scheduling";
import {
  centralWallTimeToUtc,
  centralDateString,
  formatCentral,
} from "@/lib/schedule-time";

export const dynamic = "force-dynamic";

function serialize(row: {
  id: string;
  workspaceId: string;
  subject: string;
  payload: unknown;
  scheduledFor: Date;
  status: string;
  sentNewsletterId: string | null;
  error: string | null;
  createdAt: Date;
}, workspaceName: string) {
  return {
    id: row.id,
    workspaceId: row.workspaceId,
    workspaceName,
    subject: row.subject,
    payload: row.payload,
    scheduledFor: row.scheduledFor.toISOString(),
    scheduledForCentral: formatCentral(row.scheduledFor),
    status: row.status,
    sentNewsletterId: row.sentNewsletterId,
    error: row.error,
    createdAt: row.createdAt.toISOString(),
  };
}

// All cities' scheduled issues (admin only), newest schedule first, so
// Chad can see Decatur + Effingham (+ future cities) in one place.
// Also returns the current workspace's active subscriber estimate for
// the compose confirmation.
export async function GET() {
  const session = await getAdminSession();
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const [rows, workspaces, activeSubscribers] = await Promise.all([
    basePrisma.scheduledNewsletter.findMany({
      orderBy: [{ scheduledFor: "desc" }],
      take: 100,
    }),
    basePrisma.workspace.findMany({ select: { id: true, name: true, slug: true } }),
    prisma.subscriber.findMany({ where: { active: true }, select: { email: true } }),
  ]);
  const nameById = new Map(workspaces.map((w) => [w.id, w.name]));
  const estimate = new Set(activeSubscribers.map((s) => s.email.trim().toLowerCase())).size;
  const workspace = await getWorkspace();

  return NextResponse.json({
    scheduled: rows.map((r) => serialize(r, nameById.get(r.workspaceId) ?? r.workspaceId)),
    currentWorkspace: { id: workspace.id, name: workspace.name, recipientEstimate: estimate },
  });
}

export async function POST(req: NextRequest) {
  const session = await getAdminSession();
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const body = await req.json().catch(() => null);
  const parsed = validateComposePayload(body);
  if (!parsed.ok) {
    return NextResponse.json({ error: parsed.error }, { status: 400 });
  }

  const scheduledFor = centralWallTimeToUtc(String(body?.scheduledLocal ?? ""));
  if (!scheduledFor) {
    return NextResponse.json(
      { error: "Pick a valid date and time (Central) for the scheduled send." },
      { status: 400 }
    );
  }
  if (scheduledFor.getTime() <= Date.now()) {
    return NextResponse.json(
      { error: "Scheduled time must be in the future (Central time)." },
      { status: 400 }
    );
  }

  // Template must exist in this workspace now; articles are re-checked
  // at due time (a deleted article fails the schedule, never sends a
  // partial issue).
  const template = await prisma.template.findUnique({
    where: { id: parsed.payload.templateId },
    select: { id: true },
  });
  if (!template) {
    return NextResponse.json({ error: "Template not found." }, { status: 404 });
  }
  if (parsed.payload.articleIds.length > 0) {
    const found = await prisma.article.count({
      where: { id: { in: parsed.payload.articleIds } },
    });
    if (found !== parsed.payload.articleIds.length) {
      return NextResponse.json(
        { error: "One or more selected articles could not be found in this city." },
        { status: 400 }
      );
    }
  }

  // Sponsor placements / Wordy / events key off newsletterDate. When the
  // issue is scheduled for a different Central day than the compose
  // date, the send day wins so placements match the day it lands.
  const payload = {
    ...parsed.payload,
    newsletterDate: centralDateString(scheduledFor),
  };

  const idempotencyKey =
    typeof body?.idempotencyKey === "string" && body.idempotencyKey.length >= 8
      ? body.idempotencyKey.slice(0, 128)
      : null;

  const workspace = await getWorkspace();
  try {
    const row = await prisma.scheduledNewsletter.create({
      data: {
        subject: payload.subject,
        payload,
        scheduledFor,
        status: "scheduled",
        idempotencyKey,
        createdBy: session.sub,
      },
    });
    const activeSubscribers = await prisma.subscriber.findMany({
      where: { active: true },
      select: { email: true },
    });
    const estimate = new Set(activeSubscribers.map((s) => s.email.trim().toLowerCase())).size;
    return NextResponse.json({
      message: `Scheduled ${workspace.name} for ${formatCentral(scheduledFor)} to about ${estimate.toLocaleString()} subscribers. It renders fresh at send time; cancel or reschedule any time before then in Admin > Scheduled.`,
      scheduled: serialize(row, workspace.name),
    });
  } catch (error) {
    // Idempotent retry: same key returns the existing schedule instead
    // of creating a second one (double click, network retry).
    if (idempotencyKey) {
      const existing = await basePrisma.scheduledNewsletter.findUnique({
        where: { idempotencyKey },
      });
      if (existing && existing.workspaceId === workspace.id) {
        return NextResponse.json({
          message: `Already scheduled ${workspace.name} for ${formatCentral(existing.scheduledFor)}. No second copy was created.`,
          scheduled: serialize(existing, workspace.name),
        });
      }
    }
    console.error("Schedule newsletter failed", error);
    return NextResponse.json({ error: "Could not schedule the issue." }, { status: 500 });
  }
}
