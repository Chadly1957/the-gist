import { NextRequest, NextResponse } from "next/server";
import { basePrisma } from "@/lib/db-base";
import { getAdminSession } from "@/lib/auth";
import { canModifyScheduled, validateComposePayload } from "@/lib/newsletter-scheduling";
import {
  centralWallTimeToUtc,
  centralDateString,
  formatCentral,
} from "@/lib/schedule-time";

export const dynamic = "force-dynamic";

// Cancel / reschedule / edit a scheduled issue. Every mutation is a
// conditional update guarded on status="scheduled": if the queue cron
// claimed it first, the update matches zero rows and nothing changes,
// so a cancel can never race a send into a double or a half-send.
export async function PATCH(
  req: NextRequest,
  { params }: { params: { id: string } }
) {
  const session = await getAdminSession();
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const body = await req.json().catch(() => null);
  const action = String(body?.action ?? "");
  const existing = await basePrisma.scheduledNewsletter.findUnique({
    where: { id: params.id },
  });
  if (!existing) {
    return NextResponse.json({ error: "Scheduled issue not found." }, { status: 404 });
  }
  if (!canModifyScheduled(existing)) {
    return NextResponse.json(
      { error: `This issue is already ${existing.status} and can no longer be changed.` },
      { status: 409 }
    );
  }

  if (action === "cancel") {
    const updated = await basePrisma.scheduledNewsletter.updateMany({
      where: { id: params.id, status: "scheduled" },
      data: { status: "cancelled" },
    });
    if (updated.count === 0) {
      return NextResponse.json(
        { error: "This issue just started sending and can no longer be cancelled." },
        { status: 409 }
      );
    }
    return NextResponse.json({ message: `Cancelled "${existing.subject}". It will not send.` });
  }

  if (action === "reschedule") {
    const scheduledFor = centralWallTimeToUtc(String(body?.scheduledLocal ?? ""));
    if (!scheduledFor || scheduledFor.getTime() <= Date.now()) {
      return NextResponse.json(
        { error: "Pick a future date and time (Central)." },
        { status: 400 }
      );
    }
    const payload = {
      ...(existing.payload as Record<string, unknown>),
      newsletterDate: centralDateString(scheduledFor),
    };
    const updated = await basePrisma.scheduledNewsletter.updateMany({
      where: { id: params.id, status: "scheduled" },
      data: { scheduledFor, payload },
    });
    if (updated.count === 0) {
      return NextResponse.json(
        { error: "This issue just started sending and can no longer be rescheduled." },
        { status: 409 }
      );
    }
    return NextResponse.json({
      message: `Rescheduled "${existing.subject}" to ${formatCentral(scheduledFor)}.`,
    });
  }

  if (action === "edit") {
    const parsed = validateComposePayload(body?.payload);
    if (!parsed.ok) {
      return NextResponse.json({ error: parsed.error }, { status: 400 });
    }
    const payload = {
      ...parsed.payload,
      newsletterDate: centralDateString(existing.scheduledFor),
    };
    const updated = await basePrisma.scheduledNewsletter.updateMany({
      where: { id: params.id, status: "scheduled" },
      data: { subject: payload.subject, payload },
    });
    if (updated.count === 0) {
      return NextResponse.json(
        { error: "This issue just started sending and can no longer be edited." },
        { status: 409 }
      );
    }
    return NextResponse.json({ message: `Updated scheduled issue "${payload.subject}".` });
  }

  return NextResponse.json({ error: "Unknown action." }, { status: 400 });
}
