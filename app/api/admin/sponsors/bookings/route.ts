import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { getAdminSession } from "@/lib/auth";
import { getDayDiscount } from "@/lib/discount";
import { presentingSlotFree } from "@/lib/sponsor-weeks";
import { calloutSlotFree } from "@/lib/callouts";
import { getWorkspace } from "@/lib/workspace";

export const dynamic = "force-dynamic";

export async function POST(req: NextRequest) {
  const session = await getAdminSession();
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const { profileId, type, dates, date, headline, body, ctaUrl, ctaLabel, imageUrl, presentingBlurb, status, isComp, adminNotes } = await req.json();

  // Accept either `dates` array or single `date`
  const bookingDates: string[] = dates?.length ? dates : date ? [date] : [];

  if (!profileId || !type || bookingDates.length === 0 || !headline || !body || !ctaUrl || !ctaLabel) {
    return NextResponse.json({ error: "Missing required fields." }, { status: 400 });
  }
  if (!["presenting", "in_article", "callout"].includes(type)) {
    return NextResponse.json({ error: "Unknown booking type." }, { status: 400 });
  }
  for (const d of bookingDates) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(d)) {
      return NextResponse.json({ error: `Invalid date: ${d}` }, { status: 400 });
    }
  }
  // Same date picked twice in the multi-date modal would double-book.
  const uniqueDates = Array.from(new Set(bookingDates));
  const workspace = await getWorkspace();
  const resolvedStatusEarly = status || "approved";

  // Presenting is a hard cap: 1 per issue, no exceptions, on any path
  // including admin. Reject before creating anything.
  if (type === "presenting") {
    for (const d of uniqueDates) {
      if (!(await presentingSlotFree(workspace.id, d))) {
        return NextResponse.json(
          { error: `Presenting slot is already taken for ${d}. Hard cap: 1 per issue, no exceptions.` },
          { status: 409 }
        );
      }
    }
  }

  // Callout is one per issue, same hard-cap shape as Presenting: a
  // second approved callout on a date is rejected before creating
  // anything, with the date named so Chad can pick another.
  if (type === "callout" && resolvedStatusEarly === "approved") {
    for (const d of uniqueDates) {
      if (!(await calloutSlotFree(workspace.id, d))) {
        return NextResponse.json(
          { error: `A callout is already scheduled for ${d}. One callout per issue; pick another date or cancel that one first.` },
          { status: 409 }
        );
      }
    }
  }

  const profile = await prisma.sponsorProfile.findUnique({ where: { id: profileId } });
  if (!profile) return NextResponse.json({ error: "Sponsor not found." }, { status: 404 });

  const discountPct = getDayDiscount(uniqueDates.length);
  const resolvedStatus = status || "approved";
  const approvedAt = resolvedStatus === "approved" ? new Date() : null;
  const comp = isComp === true;

  const bookings = await Promise.all(
    uniqueDates.map((d) =>
      prisma.adBooking.create({
        data: {
          sponsorId: profile.id,
          type,
          date: d,
          discountPct,
          headline,
          body,
          ctaUrl,
          ctaLabel,
          imageUrl: imageUrl || null,
          presentingBlurb: presentingBlurb || null,
          status: resolvedStatus,
          isPaid: false,
          isComp: comp,
          adminNotes: adminNotes || null,
          approvedAt,
        },
      })
    )
  );

  return NextResponse.json({ booking: bookings[0], bookings });
}
