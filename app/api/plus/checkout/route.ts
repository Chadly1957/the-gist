import { getWorkspace, getWorkspaceUrl } from "@/lib/workspace";
import { NextRequest, NextResponse } from "next/server";
import Stripe from "stripe";
import { PLUS_STRIPE_KIND, plusPriceCents } from "@/lib/plus";
import { isPlusFoundingOpen, isPlusLaunched, normalizePlusPlan, recognizePlusBuyer } from "@/lib/plus-server";

export const dynamic = "force-dynamic";

// Start Stripe Checkout for Gist Plus. Pricing is recognized server-side by
// email in this city: paid lifetime Deals owners get $8/month or $75/year,
// annual Deals owners get prorate credit as Stripe customer balance (so
// credit larger than the first month carries to the next invoice), and
// everyone else gets $10/month or $99 for the founding year. No coupon
// codes to enter or share. Refuses until Chad flips the launch toggle for
// this city in Admin > Plus, so merging this code sells nothing early.
export async function POST(req: NextRequest) {
  const body = await req.json().catch(() => ({}));
  const email = typeof body.email === "string" ? body.email.trim().toLowerCase() : "";
  const plan = normalizePlusPlan(body.plan);
  const displayName =
    typeof body.displayName === "string" ? body.displayName.trim().slice(0, 80) : "";
  const nameOptOut = body.nameOptOut === true;
  if (!email || !email.includes("@")) {
    return NextResponse.json({ error: "A valid email is required." }, { status: 400 });
  }
  if (!process.env.STRIPE_SECRET_KEY) {
    return NextResponse.json(
      { error: "Payments are not configured right now. Please try again later." },
      { status: 503 },
    );
  }

  const workspace = await getWorkspace();
  if (!(await isPlusLaunched(workspace.id))) {
    return NextResponse.json(
      { error: "Gist Plus is not open yet. Check back soon." },
      { status: 403 },
    );
  }

  const foundingOpen = await isPlusFoundingOpen(workspace.id);
  if (plan === "annual" && !foundingOpen) {
    return NextResponse.json(
      { error: "The founding year offer has closed. Monthly Plus is still open." },
      { status: 403 },
    );
  }

  const recognition = await recognizePlusBuyer(workspace.id, email);
  if (recognition.alreadyPlusActive) {
    return NextResponse.json(
      { error: "That email already has Gist Plus in this city. Use your member link to manage it." },
      { status: 409 },
    );
  }

  const stripe = new Stripe(process.env.STRIPE_SECRET_KEY);
  const appUrl = await getWorkspaceUrl();
  const amountCents = plusPriceCents(plan, recognition.liferDiscount);

  try {
    // A real Stripe customer is required to hold prorate balance credit.
    // Reuse the customer for this email when one exists so an abandoned
    // checkout does not strand or double the credit.
    const existing = await stripe.customers.list({ email, limit: 1 });
    const customer =
      existing.data[0] ??
      (await stripe.customers.create({
        email,
        metadata: { workspaceId: workspace.id, kind: PLUS_STRIPE_KIND },
      }));

    if (recognition.prorateCreditCents > 0) {
      // Stripe customer balance: negative means credit owed to the
      // customer, applied to the next invoice and carried forward.
      const balance = customer.balance ?? 0;
      const needed = -recognition.prorateCreditCents - balance;
      if (needed < 0) {
        await stripe.customers.createBalanceTransaction(customer.id, {
          amount: needed,
          currency: "usd",
          description: "Gist Plus upgrade credit for remaining Deals time",
          metadata: {
            workspaceId: workspace.id,
            kind: PLUS_STRIPE_KIND,
            pausedPurchaseId: recognition.pausedPurchaseId || "",
          },
        });
      }
    }

    const metadata: Record<string, string> = {
      workspaceId: workspace.id,
      kind: PLUS_STRIPE_KIND,
      email,
      plan,
      founding: plan === "annual" && foundingOpen ? "true" : "false",
      liferDiscount: recognition.liferDiscount ? "true" : "false",
      prorateCreditCents: String(recognition.prorateCreditCents),
      pausedPurchaseId: recognition.pausedPurchaseId || "",
      displayName,
      nameOptOut: nameOptOut ? "true" : "false",
    };

    const session = await stripe.checkout.sessions.create({
      mode: "subscription",
      payment_method_types: ["card"],
      expires_at: Math.floor(Date.now() / 1000) + 60 * 60,
      customer: customer.id,
      line_items: [
        {
          price_data: {
            currency: "usd",
            unit_amount: amountCents,
            recurring: { interval: plan === "annual" ? "year" : "month" },
            product_data: {
              name: `${workspace.name} Plus`,
              description:
                plan === "annual"
                  ? "Founding year: half-price Dinner Club, Deals included, quarterly goodie drop, name in the newsletter"
                  : "Half-price Dinner Club, Deals included, quarterly goodie drop, name in the newsletter",
            },
          },
          quantity: 1,
        },
      ],
      success_url: `${appUrl}/plus/success?session_id={CHECKOUT_SESSION_ID}`,
      cancel_url: `${appUrl}/plus?cancelled=1`,
      metadata,
      subscription_data: { metadata },
    });

    return NextResponse.json({
      url: session.url,
      priceCents: amountCents,
      liferDiscount: recognition.liferDiscount,
      prorateCreditCents: recognition.prorateCreditCents,
    });
  } catch (err) {
    console.error("plus checkout stripe error:", err);
    return NextResponse.json(
      { error: "Could not start checkout. Please try again." },
      { status: 502 },
    );
  }
}
