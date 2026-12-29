import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { verifyTrackingUrl } from "@/lib/tracking";

export const dynamic = "force-dynamic";

// Tracked redirect for newsletter links (r = recipient) and public Board
// page listing links (b = board post, no recipient). The destination is
// HMAC-signed at render time, so this cannot be used as an open redirect.
// Board clicks carry the post id so Admin > Board can report clicks per
// listing, split newsletter (t=board) vs Board page (t=board_page).
export async function GET(req: NextRequest) {
  const { searchParams } = new URL(req.url);
  const recipientId = searchParams.get("r");
  const boardPostId = searchParams.get("b");
  const adBookingId = searchParams.get("a");
  const target = searchParams.get("u");
  const type = searchParams.get("t") || "other";
  const label = searchParams.get("l");
  const signature = searchParams.get("s");

  if (!target || !signature || !verifyTrackingUrl(target, signature)) {
    return NextResponse.json({ error: "Invalid tracking link" }, { status: 400 });
  }

  if (recipientId || boardPostId || adBookingId) {
    try {
      // Workspace comes from the recipient or the board post, never the
      // query string, so Effingham clicks are not filed under Decatur.
      let workspaceId = "decatur";
      if (boardPostId) {
        const post = await prisma.boardPost.findUnique({
          where: { id: boardPostId },
          select: { workspaceId: true },
        });
        if (post) workspaceId = post.workspaceId;
      } else if (recipientId) {
        const recipient = await prisma.newsletterRecipient.findUnique({
          where: { id: recipientId },
          select: { workspaceId: true },
        });
        if (recipient) workspaceId = recipient.workspaceId;
      }
      // Callout clicks: only attribute to a booking in the same city as
      // the recipient, so a tampered id cannot file clicks cross-city.
      let verifiedAdBookingId: string | null = null;
      if (adBookingId) {
        const booking = await prisma.adBooking.findUnique({
          where: { id: adBookingId },
          select: { workspaceId: true },
        });
        if (booking && booking.workspaceId === workspaceId) {
          verifiedAdBookingId = adBookingId;
        }
      }
      const writes: Promise<unknown>[] = [
        prisma.linkClick.create({
          data: {
            workspaceId,
            newsletterRecipientId: recipientId || null,
            boardPostId: boardPostId || null,
            adBookingId: verifiedAdBookingId,
            url: target,
            linkType: type,
            label,
          },
        }),
      ];
      if (recipientId) {
        writes.push(
          prisma.newsletterRecipient.update({
            where: { id: recipientId },
            data: { clickCount: { increment: 1 }, clickedAt: new Date() },
          })
        );
      }
      await Promise.all(writes);
    } catch {
      // Unknown recipient/post (e.g. stale link) — still honor the redirect.
    }
  }

  return NextResponse.redirect(target, { status: 302 });
}
