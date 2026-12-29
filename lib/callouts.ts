import { prisma } from "./db";
import { basePrisma } from "./db-base";
import type { CalloutItem } from "./template-renderer";

// Callout bookings (Dec 2026): AdBooking rows with type "callout",
// scheduled ahead of time in Admin > Sponsors > Bookings (multi-date
// create, same modal as Standard/Presenting) and woven between articles
// on their date. One callout per issue date per city, enforced in the
// admin booking APIs like the Presenting hard cap.

export interface CalloutBookingRow {
  id: string;
  headline: string;
  body: string;
  ctaUrl: string;
  ctaLabel: string;
  imageUrl: string | null;
  sponsor: { businessName: string; logoUrl: string | null };
}

export function toCalloutItem(b: CalloutBookingRow): CalloutItem {
  return {
    bookingId: b.id,
    businessName: b.sponsor.businessName,
    headline: b.headline,
    body: b.body,
    ctaUrl: b.ctaUrl,
    ctaLabel: b.ctaLabel,
    // Booking image wins (Chad can upload a logo per callout); otherwise
    // the sponsor profile logo.
    logoUrl: b.imageUrl || b.sponsor.logoUrl,
  };
}

// Is the callout slot free for this city/date? Counts only approved
// bookings (pending_review rows do not hold the slot), optionally
// excluding one booking (the one being edited/approved).
export async function calloutSlotFree(
  workspaceId: string,
  date: string,
  excludeBookingId?: string
): Promise<boolean> {
  const existing = await basePrisma.adBooking.findFirst({
    where: {
      workspaceId,
      date,
      type: "callout",
      status: "approved",
      ...(excludeBookingId ? { id: { not: excludeBookingId } } : {}),
    },
    select: { id: true },
  });
  return !existing;
}

// After a real send is queued, stamp the callouts that ran so Admin >
// Bookings can prove each scheduled date delivered. Test sends never
// call this. Status stays "approved" so a same-date resend still
// renders the card; deliveredAt is the proof, not a state change.
export async function markCalloutsDelivered(
  bookingIds: string[],
  newsletterSendId: string
): Promise<void> {
  if (bookingIds.length === 0) return;
  try {
    await prisma.adBooking.updateMany({
      where: { id: { in: bookingIds }, type: "callout", deliveredAt: null },
      data: { deliveredAt: new Date(), deliveredSendId: newsletterSendId },
    });
  } catch {
    // Ledger stamp never blocks a send that already queued (e.g. the
    // deliveredAt column is not migrated yet).
  }
}
