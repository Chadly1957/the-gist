import { NextRequest, NextResponse } from "next/server";
import { getAdminSession } from "@/lib/auth";
import { queueNewsletterSend, NewsletterQueueError } from "@/lib/newsletter-send";
import { validateComposePayload } from "@/lib/newsletter-scheduling";

// Allow up to 5 minutes — rendering and queueing a large list still takes
// a while, even though the SES send itself now runs in the background
// (see /api/cron/newsletter-queue).
export const maxDuration = 300;

export async function POST(req: NextRequest) {
  const session = await getAdminSession();
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const parsed = validateComposePayload(await req.json().catch(() => null));
  if (!parsed.ok) {
    return NextResponse.json({ error: parsed.error }, { status: 400 });
  }

  try {
    const result = await queueNewsletterSend(parsed.payload);
    return NextResponse.json({ message: result.message, sendId: result.sendId });
  } catch (error) {
    if (error instanceof NewsletterQueueError) {
      return NextResponse.json({ error: error.message }, { status: error.status });
    }
    console.error("Newsletter send queue failed", error);
    return NextResponse.json(
      { error: "Could not queue the send. Check Recent Sends before sending again." },
      { status: 500 }
    );
  }
}
