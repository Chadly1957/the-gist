import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { getAdminSession } from "@/lib/auth";
import { calloutSlotFree } from "@/lib/callouts";

export const dynamic = "force-dynamic";

export async function PATCH(req: NextRequest, { params }: { params: { id: string } }) {
  const session = await getAdminSession();
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const body = await req.json();
  const existing = await prisma.adBooking.findUnique({ where: { id: params.id } });
  if (!existing) return NextResponse.json({ error: "Booking not found." }, { status: 404 });
  const { status, isPaid, isComp, adminNotes, type, date, headline, body: adBody, ctaUrl, ctaLabel, imageUrl, presentingBlurb } = body;

  const data: Record<string, unknown> = {};
  if (status !== undefined) {
    data.status = status;
    if (status === "approved") data.approvedAt = new Date();
  }
  if (isPaid !== undefined) data.isPaid = isPaid;
  if (isComp !== undefined) data.isComp = isComp === true;
  if (adminNotes !== undefined) data.adminNotes = adminNotes;
  if (type !== undefined) data.type = type;
  if (date !== undefined) data.date = date;
  if (headline !== undefined) data.headline = headline;
  if (adBody !== undefined) data.body = adBody;
  if (ctaUrl !== undefined) data.ctaUrl = ctaUrl;
  if (ctaLabel !== undefined) data.ctaLabel = ctaLabel;
  if (imageUrl !== undefined) data.imageUrl = imageUrl;
  if (presentingBlurb !== undefined) data.presentingBlurb = presentingBlurb;

  // One callout per issue: approving a callout, converting a booking to
  // callout, or moving an approved callout to a taken date is rejected.
  const nextType = type !== undefined ? type : existing.type;
  const nextDate = date !== undefined ? date : existing.date;
  const nextStatus = status !== undefined ? status : existing.status;
  if (nextType === "callout" && nextStatus === "approved") {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(nextDate)) {
      return NextResponse.json({ error: `Invalid date: ${nextDate}` }, { status: 400 });
    }
    if (!(await calloutSlotFree(existing.workspaceId, nextDate, existing.id))) {
      return NextResponse.json(
        { error: `A callout is already scheduled for ${nextDate}. One callout per issue; pick another date or cancel that one first.` },
        { status: 409 }
      );
    }
  }

  const updated = await prisma.adBooking.update({
    where: { id: params.id },
    data,
  });

  return NextResponse.json({ booking: updated });
}

export async function DELETE(req: NextRequest, { params }: { params: { id: string } }) {
  const session = await getAdminSession();
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  await prisma.adBooking.delete({ where: { id: params.id } });
  return NextResponse.json({ ok: true });
}
