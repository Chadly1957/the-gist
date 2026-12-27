import { getWorkspace, getWorkspaceUrl } from "@/lib/workspace";
import { NextRequest, NextResponse } from "next/server";
import Stripe from "stripe";
import {
  COUPON_BOOK_STRIPE_KIND,
  couponBookPriceCents,
} from "@/lib/coupon-book";
import { basePrisma } from "@/lib/db-base";
import { isPlusLaunched } from "@/lib/plus-server";

export const dynamic = "force-dynamic";

// Start Stripe Checkout for a coupon book purchase: a $15/year subscription
// (annual billing since 2026-10-29; one-time buyers from before the switch
// are lifetime and never see this flow). The webhook fulfills it (creates
// the purchase row + emails the magic link) on checkout.session.completed.
export async function POST(req: NextRequest) {
  const { email, src } = await req.json();
  const normalizedEmail = email?.trim().toLowerCase();
  if (!normalizedEmail || !normalizedEmail.includes("@")) {
    return NextResponse.json({ error: "A valid email is required." }, { status: 400 });
  }
  // Attribution: which signup touchpoint drove this purchase. Allowlisted so
  // junk never lands in Stripe metadata.
  const attribution = src === "thankyou" || src === "welcome" ? src : undefined;
  if (!process.env.STRIPE_SECRET_KEY) {
    return NextResponse.json({ error: "Payments are not configured right now. Please try again later." }, { status: 503 });
  }

  const workspace = await getWorkspace();
  // Gist Plus launch: new standalone Deals sales close in this city.
  // Existing and lapsed standalone owners can still renew here, exactly
  // as grandfathered. Everyone else goes to Plus, which includes Deals.
  if (await isPlusLaunched(workspace.id)) {
    const existing = await basePrisma.couponBookPurchase.findFirst({
      where: { workspaceId: workspace.id, email: normalizedEmail, source: { not: "plus" } },
      select: { id: true },
    });
    if (!existing) {
      return NextResponse.json(
        { error: "Deals now comes with Gist Plus. Join Plus to get the book and everything with it.", plusUrl: "/plus" },
        { status: 403 },
      );
    }
  }
  const amountCents = couponBookPriceCents();

  const stripe = new Stripe(process.env.STRIPE_SECRET_KEY);
  const appUrl = await getWorkspaceUrl();

  let session;
  try {
    session = await stripe.checkout.sessions.create({
      mode: "subscription",
      payment_method_types: ["card"],
      expires_at: Math.floor(Date.now() / 1000) + 60 * 60, // 1 hour
      line_items: [
        {
          price_data: {
            currency: "usd",
            unit_amount: amountCents,
            recurring: { interval: "year" },
            product_data: {
              name: `${workspace.name} Deals Book`,
              description: `$15 a year — new deals every Monday, every guide included`,
            },
          },
          quantity: 1,
        },
      ],
      customer_email: normalizedEmail,
      success_url: `${appUrl}/deals/success?session_id={CHECKOUT_SESSION_ID}`,
      cancel_url: `${appUrl}/deals?cancelled=1`,
      metadata: {
        workspaceId: workspace.id,
        kind: COUPON_BOOK_STRIPE_KIND,
        email: normalizedEmail,
        ...(attribution ? { src: attribution } : {}),
      },
      // The subscription carries the same routing metadata so lifecycle
      // events stay attributable even without the session.
      subscription_data: {
        metadata: {
          workspaceId: workspace.id,
          kind: COUPON_BOOK_STRIPE_KIND,
          email: normalizedEmail,
        },
      },
    });
  } catch (err) {
    console.error("coupon checkout stripe error:", err);
    return NextResponse.json({ error: "Could not start checkout. Please try again." }, { status: 502 });
  }

  return NextResponse.json({ url: session.url });
}
