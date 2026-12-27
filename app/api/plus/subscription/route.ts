import { getWorkspace } from "@/lib/workspace";
import { NextRequest, NextResponse } from "next/server";
import { basePrisma } from "@/lib/db-base";
import Stripe from "stripe";
import { subscriptionPeriodEnd } from "@/lib/stripe-subscriptions";
import { findPlusMemberByToken } from "@/lib/plus-member-auth";

export const dynamic = "force-dynamic";

// Self-serve Plus plan management: cancel or resume, authorized by the
// member's magic token. Cancel is at period end, access through the paid
// period. When Plus fully ends, the webhook restores any paused standalone
// Deals days. Annual founding memberships also cancel at period end; the
// paid year runs its course, per the offer terms.
export async function POST(req: NextRequest) {
  const body = await req.json().catch(() => ({}));
  const { token, action } = body;
  if (!token || (action !== "cancel" && action !== "resume")) {
    return NextResponse.json({ error: "Token and a valid action are required." }, { status: 400 });
  }
  if (!process.env.STRIPE_SECRET_KEY) {
    return NextResponse.json({ error: "Payments are not configured right now." }, { status: 503 });
  }
  const workspace = await getWorkspace();
  const member = await findPlusMemberByToken(workspace.id, token);
  if (!member || !member.stripeSubscriptionId) {
    return NextResponse.json({ error: "Invalid or expired link." }, { status: 404 });
  }

  const stripe = new Stripe(process.env.STRIPE_SECRET_KEY);
  try {
    const sub = await stripe.subscriptions.update(member.stripeSubscriptionId, {
      cancel_at_period_end: action === "cancel",
    });
    const periodEnd = subscriptionPeriodEnd(sub);
    await basePrisma.plusMembership.update({
      where: { id: member.id },
      data: {
        cancelAtPeriodEnd: sub.cancel_at_period_end,
        subscriptionStatus: sub.status,
        ...(periodEnd ? { currentPeriodEnd: periodEnd } : {}),
      },
    });
    return NextResponse.json({
      ok: true,
      cancelAtPeriodEnd: sub.cancel_at_period_end,
      status: sub.status,
      currentPeriodEnd: periodEnd?.toISOString() ?? null,
    });
  } catch (err) {
    console.error("plus subscription manage error:", err);
    return NextResponse.json(
      { error: "Could not update your membership. Please try again." },
      { status: 502 },
    );
  }
}
