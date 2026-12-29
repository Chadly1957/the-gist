import { NextRequest, NextResponse } from "next/server";
import { basePrisma } from "@/lib/db-base";
import { withWorkspace } from "@/lib/workspace";
import Stripe from "stripe";
import { alertBookingFailureOnce } from "@/lib/sponsor-booking-alerts";
import { recordPaidProductOrder, shippingFromSession } from "@/lib/products";
import { awardPurchasePoints, refundPointsForCheckout } from "@/lib/rewards";
import { isProductSize } from "@/lib/product-sizes";
import { boardRunDays, clampBoardRunWeeks } from "@/lib/board-constants";
import {
  couponBookPrepaidYearEnd,
  couponBookPurchaseHasAccess,
} from "@/lib/coupon-book";
import { remainingDays } from "@/lib/plus";
import {
  getBookSubscriptionState,
  subscriptionPeriodEnd,
  type BookSubscriptionState,
} from "@/lib/stripe-subscriptions";

export const dynamic = "force-dynamic";

async function fulfillWeekBooking(workspaceId: string, session: Stripe.Checkout.Session) {
  const booking = await basePrisma.sponsorWeekBooking.findFirst({
    where: { workspaceId, stripeSessionId: session.id },
    include: { week: { select: { weekStart: true } }, sponsor: { select: { magicToken: true } } },
  });

  const { getWorkspaceUrl } = await import("@/lib/workspace");
  const workspace = await basePrisma.workspace.findUnique({ where: { id: workspaceId } });
  const appUrl = workspace ? await withWorkspace(workspace, () => getWorkspaceUrl()) : "";

  if (!booking) {
    // The booking row is missing but Stripe says payment completed. This can
    // happen if checkout.session.expired was processed out of order and
    // deleted the pending row. Money is captured with no booking: alert loudly.
    if (session.payment_status === "paid") {
      console.error(`Sponsor week payment captured but no booking row for session ${session.id}`);
      await alertBookingFailureOnce(
        workspaceId,
        {
          id: session.id,
          businessName: session.customer_details?.name || "Unknown business",
          tier: session.metadata?.tier || "standard",
          weekStart: session.metadata?.weekStart || "",
          amountCents: session.amount_total ?? 0,
          contactName: session.customer_details?.name || "",
          email: session.customer_details?.email || "",
          fulfillmentAlertSentAt: null,
        },
        `Stripe reports payment captured for checkout session ${session.id}, but no matching sponsor week booking exists. The slot was never locked and no ad was placed.`,
        `${appUrl}/admin/sponsors?tab=weekly`,
      );
    }
    return;
  }

  const { fulfillPaidWeekBooking } = await import("@/lib/sponsor-week-fulfillment");
  await fulfillPaidWeekBooking(workspaceId, booking);
}

async function fulfillBundleWeekBookings(session: Stripe.Checkout.Session) {
  // One session paid for one campaign booking per bundle market. Fulfill
  // each in its own workspace; fulfillPaidWeekBooking is idempotent.
  const bookings = await basePrisma.sponsorWeekBooking.findMany({
    where: { stripeSessionId: session.id },
    include: { week: { select: { weekStart: true } }, sponsor: { select: { magicToken: true } } },
  });
  if (bookings.length === 0) {
    if (session.payment_status === "paid") {
      console.error(`Sponsor bundle payment captured but no booking rows for session ${session.id}`);
      await alertBookingFailureOnce(
        session.metadata?.workspaceId || "decatur",
        {
          id: session.id,
          businessName: session.customer_details?.name || "Unknown business",
          tier: "standard",
          weekStart: session.metadata?.weekStart || "",
          amountCents: session.amount_total ?? 0,
          contactName: session.customer_details?.name || "",
          email: session.customer_details?.email || "",
          fulfillmentAlertSentAt: null,
        },
        `Stripe reports payment captured for bundle checkout session ${session.id}, but no matching sponsor week bookings exist in any city. No ads were placed.`,
        "https://www.thegistdecatur.com/admin/sponsors?tab=weekly",
      );
    }
    return;
  }
  const { fulfillPaidWeekBooking } = await import("@/lib/sponsor-week-fulfillment");
  for (const booking of bookings) {
    await fulfillPaidWeekBooking(booking.workspaceId, booking);
  }
}

async function fulfillCouponBookPurchase(stripe: Stripe, workspaceId: string, session: Stripe.Checkout.Session) {
  const email = (session.customer_details?.email || session.metadata?.email || "").trim().toLowerCase();
  if (!email || !email.includes("@")) {
    // Money is captured but we have no address to deliver the book to.
    console.error(`Coupon book payment captured but no email for session ${session.id}`);
    return;
  }
  if (session.mode === "subscription") {
    // Annual billing (2026-10-29 switch): the row is NOT lifetime; access
    // runs through the subscription's paid-through date.
    const subscriptionId = typeof session.subscription === "string" ? session.subscription : null;
    const state = subscriptionId ? await getBookSubscriptionState(stripe, subscriptionId) : null;
    // Year one is paid even if the subscription lookup failed: fall back to
    // a prepaid year from today rather than granting nothing.
    const annual: BookSubscriptionState = state ?? {
      stripeSubscriptionId: subscriptionId,
      subscriptionStatus: "active",
      accessUntil: couponBookPrepaidYearEnd(new Date()),
      cancelAtPeriodEnd: false,
    };
    // Idempotent: the same session completing twice reuses the purchase row.
    const purchase = await basePrisma.couponBookPurchase.upsert({
      where: { stripeSessionId: session.id },
      update: {
        active: true,
        email,
        stripeSubscriptionId: annual.stripeSubscriptionId ?? undefined,
        subscriptionStatus: annual.subscriptionStatus,
        ...(annual.accessUntil ? { accessUntil: annual.accessUntil } : {}),
        cancelAtPeriodEnd: annual.cancelAtPeriodEnd,
        ...(pointsAppliedFromSession(session) !== null
          ? { pointsApplied: pointsAppliedFromSession(session) }
          : {}),
      },
      create: {
        workspaceId,
        email,
        stripeSessionId: session.id,
        active: true,
        isLifetime: false,
        stripeSubscriptionId: annual.stripeSubscriptionId,
        subscriptionStatus: annual.subscriptionStatus,
        accessUntil: annual.accessUntil,
        cancelAtPeriodEnd: annual.cancelAtPeriodEnd,
        pointsApplied: pointsAppliedFromSession(session),
      },
    });
    const { sendCouponBookMagicLinkEmail } = await import("@/lib/coupon-book-email");
    await sendCouponBookMagicLinkEmail({ workspaceId, to: email, magicToken: purchase.magicToken });
    return;
  }
  // Legacy one-time sessions (started before the annual switch) complete
  // under the terms they were sold on: lifetime, exactly as before.
  // Idempotent: the same session completing twice reuses the purchase row.
  const purchase = await basePrisma.couponBookPurchase.upsert({
    where: { stripeSessionId: session.id },
    update: {
      active: true,
      email,
      ...(pointsAppliedFromSession(session) !== null
        ? { pointsApplied: pointsAppliedFromSession(session) }
        : {}),
    },
    create: {
      workspaceId,
      email,
      stripeSessionId: session.id,
      active: true,
      pointsApplied: pointsAppliedFromSession(session),
    },
  });
  const { sendCouponBookMagicLinkEmail } = await import("@/lib/coupon-book-email");
  await sendCouponBookMagicLinkEmail({ workspaceId, to: email, magicToken: purchase.magicToken });
}

async function fulfillCouponBookGift(workspaceId: string, session: Stripe.Checkout.Session) {
  // The recipient's email is in metadata (set by gift-checkout). The buyer
  // paid on their own email, which Stripe receipts automatically.
  const email = (session.metadata?.email || "").trim().toLowerCase();
  if (!email || !email.includes("@")) {
    console.error(`Coupon book gift payment captured but no recipient email for session ${session.id}`);
    return;
  }
  // Idempotent: the same session completing twice reuses the purchase row.
  // A gift buys the recipient's FIRST YEAR (annual billing switch,
  // 2026-10-29): not lifetime. After the prepaid year the recipient renews
  // or lapses like any annual owner.
  const purchase = await basePrisma.couponBookPurchase.upsert({
    where: { stripeSessionId: session.id },
    update: { active: true, email },
    create: {
      workspaceId,
      email,
      stripeSessionId: session.id,
      active: true,
      isLifetime: false,
      accessUntil: couponBookPrepaidYearEnd(new Date()),
    },
  });
  const { sendCouponBookGiftEmail } = await import("@/lib/coupon-book-email");
  await sendCouponBookGiftEmail({
    workspaceId,
    to: email,
    magicToken: purchase.magicToken,
    gifterName: (session.metadata?.gifterName || "").trim(),
    gifterEmail: (session.metadata?.gifterEmail || "").trim(),
    giftMessage: (session.metadata?.giftMessage || "").trim(),
  });
}


// Gist Plus fulfillment (Dec 22, 2026). Creates or updates the membership,
// grants a Plus-sourced Deals row that tracks the Plus paid-through date
// (so the one Deals access rule covers book, QR, digest, and guides), and
// pauses a standalone annual Deals row on upgrade: remaining days are
// recorded and its $15 renewal is set to cancel at period end so the
// member is never double-billed. Grandfathered lifetime rows are never
// touched. Idempotent per checkout session: a re-delivered event updates
// status only and never re-pauses, re-credits, or re-emails.
async function fulfillPlusMembership(stripe: Stripe, workspaceId: string, session: Stripe.Checkout.Session) {
  const email = (session.metadata?.email || session.customer_details?.email || "").trim().toLowerCase();
  if (!email || !email.includes("@")) {
    console.error(`Plus payment captured but no email for session ${session.id}`);
    return;
  }
  const subscriptionId = typeof session.subscription === "string" ? session.subscription : null;
  const customerId = typeof session.customer === "string" ? session.customer : null;
  const state = subscriptionId ? await getBookSubscriptionState(stripe, subscriptionId) : null;
  const plan = session.metadata?.plan === "annual" ? "annual" : "monthly";
  const fallbackEnd = new Date();
  if (plan === "annual") fallbackEnd.setFullYear(fallbackEnd.getFullYear() + 1);
  else fallbackEnd.setMonth(fallbackEnd.getMonth() + 1);
  const periodEnd = state?.accessUntil ?? fallbackEnd;
  const status = state?.subscriptionStatus ?? "active";
  const cancelAtPeriodEnd = state?.cancelAtPeriodEnd ?? false;

  const existing = await basePrisma.plusMembership.findUnique({
    where: { workspaceId_email: { workspaceId, email } },
  });
  const isRedelivery = existing?.stripeSessionId === session.id;

  const member = await basePrisma.plusMembership.upsert({
    where: { workspaceId_email: { workspaceId, email } },
    update: {
      plan,
      founding: session.metadata?.founding === "true",
      liferDiscount: session.metadata?.liferDiscount === "true",
      prorateCreditCents: Number(session.metadata?.prorateCreditCents || 0) || 0,
      stripeCustomerId: customerId ?? undefined,
      stripeSubscriptionId: subscriptionId ?? undefined,
      stripeSessionId: session.id,
      subscriptionStatus: status,
      currentPeriodEnd: periodEnd,
      cancelAtPeriodEnd,
      ...(session.metadata?.displayName ? { displayName: session.metadata.displayName } : {}),
      nameOptOut: session.metadata?.nameOptOut === "true",
    },
    create: {
      workspaceId,
      email,
      plan,
      founding: session.metadata?.founding === "true",
      liferDiscount: session.metadata?.liferDiscount === "true",
      prorateCreditCents: Number(session.metadata?.prorateCreditCents || 0) || 0,
      stripeCustomerId: customerId,
      stripeSubscriptionId: subscriptionId,
      stripeSessionId: session.id,
      subscriptionStatus: status,
      currentPeriodEnd: periodEnd,
      cancelAtPeriodEnd,
      displayName: session.metadata?.displayName || null,
      nameOptOut: session.metadata?.nameOptOut === "true",
    },
  });

  // Plus-granted Deals row. Keyed by the checkout session so redelivery
  // reuses it. accessUntil mirrors the Plus paid-through date.
  const plusRow = await basePrisma.couponBookPurchase.upsert({
    where: { stripeSessionId: session.id },
    update: {
      active: true,
      email,
      source: "plus",
      isLifetime: false,
      stripeSubscriptionId: subscriptionId ?? undefined,
      subscriptionStatus: status,
      accessUntil: periodEnd,
      cancelAtPeriodEnd,
    },
    create: {
      workspaceId,
      email,
      stripeSessionId: session.id,
      active: true,
      source: "plus",
      isLifetime: false,
      stripeSubscriptionId: subscriptionId,
      subscriptionStatus: status,
      accessUntil: periodEnd,
      cancelAtPeriodEnd,
    },
  });
  if (member.plusDealsPurchaseId !== plusRow.id) {
    await basePrisma.plusMembership.update({
      where: { id: member.id },
      data: { plusDealsPurchaseId: plusRow.id },
    });
  }

  if (isRedelivery) return;

  // Pause standalone Deals on upgrade, once. Record remaining days for
  // restore if Plus ends, and stop the $15 renewal so there is no double
  // billing while Plus is active.
  const pausedPurchaseId = session.metadata?.pausedPurchaseId || "";
  if (pausedPurchaseId && member.dealsPausedDaysRemaining == null) {
    const paused = await basePrisma.couponBookPurchase.findFirst({
      where: { id: pausedPurchaseId, workspaceId, email },
    });
    if (paused && !paused.isLifetime && paused.source !== "plus") {
      const days = remainingDays(paused.accessUntil, new Date());
      await basePrisma.plusMembership.update({
        where: { id: member.id },
        data: { pausedDealsPurchaseId: paused.id, dealsPausedDaysRemaining: days },
      });
      if (paused.stripeSubscriptionId) {
        try {
          await stripe.subscriptions.update(paused.stripeSubscriptionId, {
            cancel_at_period_end: true,
          });
          await basePrisma.couponBookPurchase.update({
            where: { id: paused.id },
            data: { cancelAtPeriodEnd: true },
          });
        } catch (err) {
          console.error(
            `Plus upgrade: could not stop Deals renewal ${paused.stripeSubscriptionId} for ${email}; member may be double-billed at renewal. Fix in Stripe.`,
            err,
          );
        }
      }
    }
  }

  try {
    const { sendPlusWelcomeEmail } = await import("@/lib/plus-email");
    await sendPlusWelcomeEmail({
      workspaceId,
      to: email,
      magicToken: plusRow.magicToken,
      joinedAt: member.createdAt,
    });
  } catch (err) {
    console.error(`Plus welcome email failed for ${email}:`, err);
  }
}

// Plus subscription lifecycle. Keeps the membership and its Plus-granted
// Deals row in sync with Stripe. When the subscription is fully deleted,
// any paused standalone Deals days are restored to that row so the member
// keeps the Deals time they already paid for. Returns true when the event
// belonged to a Plus membership.
async function handlePlusSubscriptionEvent(event: Stripe.Event, stripe: Stripe): Promise<boolean> {
  const obj = event.data.object as unknown as Record<string, unknown>;
  let subscriptionId: string | null = null;
  if (event.type.startsWith("customer.subscription")) {
    subscriptionId = typeof obj.id === "string" ? obj.id : null;
  } else {
    if (typeof obj.subscription === "string") subscriptionId = obj.subscription;
    const parent = obj.parent as
      | { subscription_details?: { subscription?: string } }
      | undefined;
    if (!subscriptionId && typeof parent?.subscription_details?.subscription === "string") {
      subscriptionId = parent.subscription_details.subscription;
    }
  }
  if (!subscriptionId) return false;

  const member = await basePrisma.plusMembership.findUnique({
    where: { stripeSubscriptionId: subscriptionId },
  });
  if (!member) return false;

  const syncPlusRow = async (status: string, periodEnd: Date | null, cancelAtPeriodEnd: boolean) => {
    if (!member.plusDealsPurchaseId) return;
    await basePrisma.couponBookPurchase.update({
      where: { id: member.plusDealsPurchaseId },
      data: {
        subscriptionStatus: status,
        ...(periodEnd ? { accessUntil: periodEnd } : {}),
        cancelAtPeriodEnd,
      },
    });
  };

  if (event.type === "invoice.paid") {
    const state = await getBookSubscriptionState(stripe, subscriptionId);
    if (state) {
      await basePrisma.plusMembership.update({
        where: { id: member.id },
        data: {
          subscriptionStatus: state.subscriptionStatus,
          ...(state.accessUntil ? { currentPeriodEnd: state.accessUntil } : {}),
          cancelAtPeriodEnd: state.cancelAtPeriodEnd,
        },
      });
      await syncPlusRow(state.subscriptionStatus, state.accessUntil, state.cancelAtPeriodEnd);
    }
  } else if (event.type === "invoice.payment_failed") {
    await basePrisma.plusMembership.update({
      where: { id: member.id },
      data: { subscriptionStatus: "past_due" },
    });
    await syncPlusRow("past_due", null, member.cancelAtPeriodEnd);
    console.error(
      `Plus payment failed for subscription ${subscriptionId} (member ${member.id}); access runs through the paid-through date.`,
    );
  } else if (event.type === "customer.subscription.updated") {
    const sub = event.data.object as Stripe.Subscription;
    const periodEnd = subscriptionPeriodEnd(sub);
    await basePrisma.plusMembership.update({
      where: { id: member.id },
      data: {
        subscriptionStatus: sub.status,
        ...(periodEnd ? { currentPeriodEnd: periodEnd } : {}),
        cancelAtPeriodEnd: sub.cancel_at_period_end,
      },
    });
    await syncPlusRow(sub.status, periodEnd, sub.cancel_at_period_end);
  } else if (event.type === "customer.subscription.deleted") {
    const sub = event.data.object as Stripe.Subscription;
    const periodEnd = subscriptionPeriodEnd(sub) ?? member.currentPeriodEnd;
    await basePrisma.plusMembership.update({
      where: { id: member.id },
      data: {
        subscriptionStatus: "canceled",
        ...(periodEnd ? { currentPeriodEnd: periodEnd } : {}),
        cancelAtPeriodEnd: false,
      },
    });
    await syncPlusRow("canceled", periodEnd, false);
    // Restore paused standalone Deals time, once. The member can then renew
    // standalone Deals or rejoin Plus; the old Stripe subscription is not
    // resurrected.
    if (member.pausedDealsPurchaseId && member.dealsPausedDaysRemaining != null) {
      const restoreUntil = new Date(
        Date.now() + member.dealsPausedDaysRemaining * 24 * 60 * 60 * 1000,
      );
      await basePrisma.couponBookPurchase.updateMany({
        where: { id: member.pausedDealsPurchaseId, workspaceId: member.workspaceId },
        data: { accessUntil: restoreUntil, cancelAtPeriodEnd: false },
      });
      await basePrisma.plusMembership.update({
        where: { id: member.id },
        data: { pausedDealsPurchaseId: null, dealsPausedDaysRemaining: null },
      });
    }
  }
  return true;
}

// Presenting Partnership lifecycle: invoice.paid activates, invoice.payment_failed
// flags past_due, subscription deleted/cancelled marks cancelled. Returns true
// when the event belonged to a partnership (handled), false to fall through.
async function handlePartnershipEvent(event: Stripe.Event): Promise<boolean> {
  const obj = event.data.object as
    | Stripe.Invoice
    | Stripe.Subscription;
  const subscriptionId =
    "subscription" in obj && typeof obj.subscription === "string"
      ? obj.subscription
      : "id" in obj && event.type.startsWith("customer.subscription")
        ? (obj as Stripe.Subscription).id
        : null;
  if (!subscriptionId) return false;

  const partnership = await basePrisma.presentingPartnership.findUnique({
    where: { stripeSubscriptionId: subscriptionId },
  });
  if (!partnership) return false;

  if (event.type === "invoice.paid") {
    await basePrisma.presentingPartnership.update({
      where: { id: partnership.id },
      data: { status: "active" },
    });
  } else if (event.type === "invoice.payment_failed") {
    await basePrisma.presentingPartnership.update({
      where: { id: partnership.id },
      data: { status: "past_due" },
    });
    console.error(
      `Presenting Partnership payment failed: ${partnership.businessName} (${partnership.email}), subscription ${subscriptionId}`
    );
  } else if (event.type === "customer.subscription.deleted") {
    await basePrisma.presentingPartnership.update({
      where: { id: partnership.id },
      data: { status: "cancelled", cancelledAt: new Date() },
    });
  } else if (event.type === "customer.subscription.updated") {
    const sub = obj as Stripe.Subscription;
    const status =
      sub.status === "active" || sub.status === "trialing"
        ? "active"
        : sub.status === "past_due"
          ? "past_due"
          : sub.status === "canceled"
            ? "cancelled"
            : partnership.status;
    await basePrisma.presentingPartnership.update({
      where: { id: partnership.id },
      data: { status },
    });
  }
  return true;
}


// Premium Directory Placement: the checkout route creates the subscription
// row as pending_payment; fulfillment flips it to active on
// checkout.session.completed, so the spot shows at the top of /partners
// from that moment. Idempotent: re-delivered events no-op. The
// paid-through date is read off the subscription here (not only on the
// first invoice.paid) because the two events can arrive in either order.
async function fulfillPremiumDirectory(stripe: Stripe, workspaceId: string, session: Stripe.Checkout.Session) {
  const existing =
    (await basePrisma.premiumDirectorySubscription.findFirst({
      where: { stripeSessionId: session.id },
      select: { id: true, status: true },
    })) ??
    (session.metadata?.spotlightId
      ? await basePrisma.premiumDirectorySubscription.findFirst({
          where: { workspaceId, spotlightId: session.metadata.spotlightId, status: "pending_payment" },
          select: { id: true, status: true },
        })
      : null);
  if (!existing) {
    if (session.payment_status === "paid") {
      console.error(`Premium payment captured but no subscription row for session ${session.id}`);
    }
    return;
  }
  if (existing.status !== "pending_payment") return;
  const subscriptionId = typeof session.subscription === "string" ? session.subscription : null;
  const customerId = typeof session.customer === "string" ? session.customer : null;
  let periodEnd: Date | null = null;
  if (subscriptionId) {
    try {
      const stripeSub = await stripe.subscriptions.retrieve(subscriptionId);
      periodEnd = subscriptionPeriodEnd(stripeSub);
    } catch (err) {
      console.error(`Premium fulfillment could not load subscription ${subscriptionId}; paid-through date unset.`, err);
    }
  }
  await basePrisma.premiumDirectorySubscription.update({
    where: { id: existing.id },
    data: {
      status: "active",
      startedAt: new Date(),
      stripeSubscriptionId: subscriptionId ?? undefined,
      stripeCustomerId: customerId ?? undefined,
      stripeSessionId: session.id,
      ...(periodEnd ? { currentPeriodEnd: periodEnd } : {}),
    },
  });
}

// Premium Directory Placement lifecycle: invoice.paid activates (and syncs
// the paid-through date), invoice.payment_failed flags past_due, a
// subscription deleted at period end marks cancelled, updated syncs
// status + cancelAtPeriodEnd. Returns true when the event belonged to a
// premium subscription (handled), false to fall through.
async function handlePremiumDirectoryEvent(event: Stripe.Event, stripe: Stripe): Promise<boolean> {
  const obj = event.data.object as unknown as Record<string, unknown>;
  let subscriptionId: string | null = null;
  if (event.type.startsWith("customer.subscription")) {
    subscriptionId = typeof obj.id === "string" ? obj.id : null;
  } else {
    // invoice.* events: the subscription id has lived in different places
    // across Stripe API versions; check both shapes (same as the book handler).
    if (typeof obj.subscription === "string") subscriptionId = obj.subscription;
    const parent = obj.parent as
      | { subscription_details?: { subscription?: string } }
      | undefined;
    if (!subscriptionId && typeof parent?.subscription_details?.subscription === "string") {
      subscriptionId = parent.subscription_details.subscription;
    }
  }
  if (!subscriptionId) return false;

  const sub = await basePrisma.premiumDirectorySubscription.findUnique({
    where: { stripeSubscriptionId: subscriptionId },
    include: { spotlight: { select: { businessName: true } } },
  });
  if (!sub) return false;

  if (event.type === "invoice.paid") {
    // A renewal (or the first payment) landed: re-sync the paid-through
    // date from Stripe so a cancelled-at-period-end spot stops on time.
    let periodEnd: Date | null = null;
    try {
      const stripeSub = await stripe.subscriptions.retrieve(subscriptionId);
      periodEnd = subscriptionPeriodEnd(stripeSub);
    } catch (err) {
      console.error(`Premium renewal paid for subscription ${subscriptionId} but its state could not be loaded; paid-through date unchanged.`, err);
    }
    await basePrisma.premiumDirectorySubscription.update({
      where: { id: sub.id },
      data: {
        status: "active",
        // Invoice-billed subscriptions (admin-sent) never pass through
        // checkout fulfillment, so the first invoice.paid is what sets
        // their start date.
        ...(sub.startedAt ? {} : { startedAt: new Date() }),
        ...(periodEnd ? { currentPeriodEnd: periodEnd } : {}),
      },
    });
    await markSponsorInvoicePaid(obj.id);
  } else if (event.type === "invoice.payment_failed") {
    await basePrisma.premiumDirectorySubscription.update({
      where: { id: sub.id },
      data: { status: "past_due" },
    });
    console.error(
      `Premium Directory payment failed: ${sub.spotlight.businessName}, subscription ${subscriptionId}`
    );
  } else if (event.type === "customer.subscription.deleted") {
    await basePrisma.premiumDirectorySubscription.update({
      where: { id: sub.id },
      data: { status: "cancelled", cancelledAt: new Date(), cancelAtPeriodEnd: false },
    });
  } else if (event.type === "customer.subscription.updated") {
    const stripeSub = event.data.object as Stripe.Subscription;
    const status =
      stripeSub.status === "active" || stripeSub.status === "trialing"
        ? "active"
        : stripeSub.status === "past_due"
          ? "past_due"
          : stripeSub.status === "canceled"
            ? "cancelled"
            : sub.status;
    const periodEnd = subscriptionPeriodEnd(stripeSub);
    await basePrisma.premiumDirectorySubscription.update({
      where: { id: sub.id },
      data: {
        status,
        ...(periodEnd ? { currentPeriodEnd: periodEnd } : {}),
        cancelAtPeriodEnd: stripeSub.cancel_at_period_end,
      },
    });
  }
  return true;
}

// Deals book subscription lifecycle (annual billing, 2026-10-29). Runs after
// the partnership handler: finds the book purchase by its Stripe
// subscription id and keeps the row's paid-through state in sync. Returns
// true when the subscription belonged to a book purchase. Access itself is
// always derived from isLifetime / accessUntil at read time, so a failed
// renewal never cuts a reader off before the date they paid through.
async function handleCouponBookSubscriptionEvent(event: Stripe.Event, stripe: Stripe): Promise<boolean> {
  const obj = event.data.object as unknown as Record<string, unknown>;
  let subscriptionId: string | null = null;
  if (event.type.startsWith("customer.subscription")) {
    subscriptionId = typeof obj.id === "string" ? obj.id : null;
  } else {
    // invoice.* events: the subscription id has lived in different places
    // across Stripe API versions; check both shapes.
    if (typeof obj.subscription === "string") subscriptionId = obj.subscription;
    const parent = obj.parent as
      | { subscription_details?: { subscription?: string } }
      | undefined;
    if (!subscriptionId && typeof parent?.subscription_details?.subscription === "string") {
      subscriptionId = parent.subscription_details.subscription;
    }
  }
  if (!subscriptionId) return false;

  const purchase = await basePrisma.couponBookPurchase.findUnique({
    where: { stripeSubscriptionId: subscriptionId },
    select: { id: true },
  });
  if (!purchase) return false;

  if (event.type === "invoice.paid") {
    // A renewal landed: re-sync status + paid-through date from Stripe.
    const state = await getBookSubscriptionState(stripe, subscriptionId);
    if (state) {
      await basePrisma.couponBookPurchase.update({
        where: { id: purchase.id },
        data: {
          subscriptionStatus: state.subscriptionStatus,
          ...(state.accessUntil ? { accessUntil: state.accessUntil } : {}),
          cancelAtPeriodEnd: state.cancelAtPeriodEnd,
        },
      });
    } else {
      console.error(`Book renewal paid for subscription ${subscriptionId} but its state could not be loaded; paid-through date unchanged.`);
    }
  } else if (event.type === "invoice.payment_failed") {
    // Flag it, but access continues through the paid-through date.
    await basePrisma.couponBookPurchase.update({
      where: { id: purchase.id },
      data: { subscriptionStatus: "past_due" },
    });
    console.error(`Deals book payment failed for subscription ${subscriptionId} (purchase ${purchase.id}); access runs through the paid-through date.`);
  } else if (event.type === "customer.subscription.updated") {
    const sub = event.data.object as Stripe.Subscription;
    const periodEnd = subscriptionPeriodEnd(sub);
    await basePrisma.couponBookPurchase.update({
      where: { id: purchase.id },
      data: {
        subscriptionStatus: sub.status,
        ...(periodEnd ? { accessUntil: periodEnd } : {}),
        cancelAtPeriodEnd: sub.cancel_at_period_end,
      },
    });
  } else if (event.type === "customer.subscription.deleted") {
    // The subscription is over; access ends at the paid-through date on the
    // final subscription object (or the date we already hold).
    const sub = event.data.object as Stripe.Subscription;
    const periodEnd = subscriptionPeriodEnd(sub);
    await basePrisma.couponBookPurchase.update({
      where: { id: purchase.id },
      data: {
        subscriptionStatus: "canceled",
        ...(periodEnd ? { accessUntil: periodEnd } : {}),
        cancelAtPeriodEnd: false,
      },
    });
  }
  return true;
}

// Board posts: the checkout route creates the BoardPost row as
// pending_payment; fulfillment flips it straight to active (auto-approved
// 2026-11-07, so a time-sensitive post is never stuck waiting on a manual
// approval; the admin bell just notes the new post). The run (the number
// of weeks purchased) starts at payment. Idempotent: re-delivered events no-op.
async function fulfillBoardPost(workspaceId: string, session: Stripe.Checkout.Session) {
  const paidAt = new Date();
  const postId = session.metadata?.boardPostId;
  const existing = postId
    ? await basePrisma.boardPost.findFirst({
        where: { id: postId, workspaceId },
        select: { id: true, status: true, runWeeks: true },
      })
    : await basePrisma.boardPost.findFirst({
        where: { stripeSessionId: session.id },
        select: { id: true, status: true, runWeeks: true },
      });
  if (existing && existing.status === "pending_payment") {
    // The stored runWeeks (set at checkout) decides the run length; legacy
    // rows without one fall back to a single week.
    const runDays = boardRunDays(clampBoardRunWeeks(existing.runWeeks));
    await basePrisma.boardPost.update({
      where: { id: existing.id },
      data: {
        status: "active",
        paidAt,
        approvedAt: paidAt,
        expiresAt: new Date(paidAt.getTime() + runDays * 24 * 60 * 60 * 1000),
        stripeSessionId: session.id,
        stripePaymentIntent:
          typeof session.payment_intent === "string" ? session.payment_intent : undefined,
      },
    });
  }
}

// Starred Community Board: the checkout route creates the subscription
// row as pending_payment; fulfillment flips it to active on
// checkout.session.completed, so the spot shows from the next issue.
// Idempotent: re-delivered events no-op. The paid-through date is read
// off the subscription here (not only on the first invoice.paid) because
// the two events can arrive in either order.
async function fulfillStarredBoard(stripe: Stripe, workspaceId: string, session: Stripe.Checkout.Session) {
  const existing =
    (await basePrisma.starredBoardSubscription.findFirst({
      where: { stripeSessionId: session.id },
      select: { id: true, status: true },
    })) ??
    (session.metadata?.spotlightId
      ? await basePrisma.starredBoardSubscription.findFirst({
          where: { workspaceId, spotlightId: session.metadata.spotlightId, status: "pending_payment" },
          select: { id: true, status: true },
        })
      : null);
  if (!existing) {
    if (session.payment_status === "paid") {
      console.error(`Starred payment captured but no subscription row for session ${session.id}`);
    }
    return;
  }
  if (existing.status !== "pending_payment") return;
  const subscriptionId = typeof session.subscription === "string" ? session.subscription : null;
  const customerId = typeof session.customer === "string" ? session.customer : null;
  let periodEnd: Date | null = null;
  if (subscriptionId) {
    try {
      const stripeSub = await stripe.subscriptions.retrieve(subscriptionId);
      periodEnd = subscriptionPeriodEnd(stripeSub);
    } catch (err) {
      console.error(`Starred fulfillment could not load subscription ${subscriptionId}; paid-through date unset.`, err);
    }
  }
  await basePrisma.starredBoardSubscription.update({
    where: { id: existing.id },
    data: {
      status: "active",
      startedAt: new Date(),
      stripeSubscriptionId: subscriptionId ?? undefined,
      stripeCustomerId: customerId ?? undefined,
      stripeSessionId: session.id,
      ...(periodEnd ? { currentPeriodEnd: periodEnd } : {}),
    },
  });
}

// Starred Community Board lifecycle: invoice.paid activates (and syncs
// the paid-through date), invoice.payment_failed flags past_due, a
// subscription deleted at period end marks cancelled, updated syncs
// status + cancelAtPeriodEnd. Returns true when the event belonged to a
// starred subscription (handled), false to fall through.
async function handleStarredBoardEvent(event: Stripe.Event, stripe: Stripe): Promise<boolean> {
  const obj = event.data.object as unknown as Record<string, unknown>;
  let subscriptionId: string | null = null;
  if (event.type.startsWith("customer.subscription")) {
    subscriptionId = typeof obj.id === "string" ? obj.id : null;
  } else {
    // invoice.* events: the subscription id has lived in different places
    // across Stripe API versions; check both shapes (same as the book handler).
    if (typeof obj.subscription === "string") subscriptionId = obj.subscription;
    const parent = obj.parent as
      | { subscription_details?: { subscription?: string } }
      | undefined;
    if (!subscriptionId && typeof parent?.subscription_details?.subscription === "string") {
      subscriptionId = parent.subscription_details.subscription;
    }
  }
  if (!subscriptionId) return false;

  const sub = await basePrisma.starredBoardSubscription.findUnique({
    where: { stripeSubscriptionId: subscriptionId },
    include: { spotlight: { select: { businessName: true } } },
  });
  if (!sub) return false;

  if (event.type === "invoice.paid") {
    // A renewal (or the first payment) landed: re-sync the paid-through
    // date from Stripe so a cancelled-at-period-end spot stops on time.
    let periodEnd: Date | null = null;
    try {
      const stripeSub = await stripe.subscriptions.retrieve(subscriptionId);
      periodEnd = subscriptionPeriodEnd(stripeSub);
    } catch (err) {
      console.error(`Starred renewal paid for subscription ${subscriptionId} but its state could not be loaded; paid-through date unchanged.`, err);
    }
    await basePrisma.starredBoardSubscription.update({
      where: { id: sub.id },
      data: {
        status: "active",
        // Invoice-billed subscriptions (admin-sent) never pass through
        // checkout fulfillment, so the first invoice.paid is what sets
        // their start date.
        ...(sub.startedAt ? {} : { startedAt: new Date() }),
        ...(periodEnd ? { currentPeriodEnd: periodEnd } : {}),
      },
    });
    await markSponsorInvoicePaid(obj.id);
  } else if (event.type === "invoice.payment_failed") {
    await basePrisma.starredBoardSubscription.update({
      where: { id: sub.id },
      data: { status: "past_due" },
    });
    console.error(
      `Starred Community Board payment failed: ${sub.spotlight.businessName}, subscription ${subscriptionId}`
    );
  } else if (event.type === "customer.subscription.deleted") {
    await basePrisma.starredBoardSubscription.update({
      where: { id: sub.id },
      data: { status: "cancelled", cancelledAt: new Date(), cancelAtPeriodEnd: false },
    });
  } else if (event.type === "customer.subscription.updated") {
    const stripeSub = event.data.object as Stripe.Subscription;
    const status =
      stripeSub.status === "active" || stripeSub.status === "trialing"
        ? "active"
        : stripeSub.status === "past_due"
          ? "past_due"
          : stripeSub.status === "canceled"
            ? "cancelled"
            : sub.status;
    const periodEnd = subscriptionPeriodEnd(stripeSub);
    await basePrisma.starredBoardSubscription.update({
      where: { id: sub.id },
      data: {
        status,
        ...(periodEnd ? { currentPeriodEnd: periodEnd } : {}),
        cancelAtPeriodEnd: stripeSub.cancel_at_period_end,
      },
    });
  }
  return true;
}

// Admin-sent sponsor invoices (Admin > Sponsors > Invoices): keep the
// SponsorInvoice record truthful when one of its invoices is paid. Only
// the recorded invoice id matches (for monthly items that is the first,
// activation-relevant invoice); renewal invoices no-op here.
async function markSponsorInvoicePaid(invoiceId: unknown): Promise<boolean> {
  if (typeof invoiceId !== "string" || !invoiceId) return false;
  const res = await basePrisma.sponsorInvoice.updateMany({
    where: { stripeInvoiceId: invoiceId, status: { not: "paid" } },
    data: { status: "paid", paidAt: new Date() },
  });
  return res.count > 0;
}

// Custom admin invoices (kind "custom") and any other recorded
// SponsorInvoice no lifecycle handler claimed: payment flips the
// record to paid and turns nothing on. Also keeps the record truthful
// if the invoice is voided or marked uncollectible in Stripe. Returns
// true only when a recorded invoice actually changed, so renewal
// invoices (never recorded) fall through untouched.
async function handleRecordedSponsorInvoiceEvent(event: Stripe.Event): Promise<boolean> {
  const invoice = event.data.object as Stripe.Invoice;
  if (typeof invoice.id !== "string" || !invoice.id) return false;
  if (event.type === "invoice.paid") {
    if (invoice.metadata?.kind === "custom_invoice") {
      await markSponsorInvoicePaid(invoice.id);
      return true;
    }
    return markSponsorInvoicePaid(invoice.id);
  }
  if (event.type === "invoice.voided" || event.type === "invoice.marked_uncollectible") {
    const res = await basePrisma.sponsorInvoice.updateMany({
      where: { stripeInvoiceId: invoice.id, status: { notIn: ["paid", "void", "uncollectible"] } },
      data: { status: event.type === "invoice.voided" ? "void" : "uncollectible" },
    });
    return res.count > 0;
  }
  return false;
}

// Admin-sent campaign invoices: a one-off Stripe invoice carries no
// subscription, so the lifecycle handlers above cannot match it. Its
// metadata names the pending booking; on invoice.paid, fulfill it
// exactly like a checkout payment (the shared fulfillPaidWeekBooking the
// webhook and the admin mark-paid action both use) and mark the
// SponsorInvoice record paid. Returns true when the event was one of
// these invoices. Idempotent: fulfillment no-ops once the booking is
// paid, and the record flip is a plain status update.
async function handleSponsorWeekInvoiceEvent(event: Stripe.Event): Promise<boolean> {
  if (event.type !== "invoice.paid") return false;
  const invoice = event.data.object as Stripe.Invoice;
  if (invoice.metadata?.kind !== "sponsor_week_invoice") return false;
  const bookingId = invoice.metadata?.bookingId;
  const workspaceId = invoice.metadata?.workspaceId;
  if (!bookingId || !workspaceId) return false;

  const booking = await basePrisma.sponsorWeekBooking.findFirst({
    where: { id: bookingId, workspaceId },
    include: { week: { select: { weekStart: true } }, sponsor: { select: { magicToken: true } } },
  });
  if (!booking) {
    // Money captured for a booking that no longer exists (an admin
    // cancelled the invoice, which deletes the pending booking, but the
    // business paid anyway). Loud, like the checkout missing-row case.
    console.error(
      `Sponsor week invoice ${invoice.id} paid but booking ${bookingId} not found in ${workspaceId}; no ad was placed.`
    );
    return true;
  }
  const { fulfillPaidWeekBooking } = await import("@/lib/sponsor-week-fulfillment");
  await fulfillPaidWeekBooking(workspaceId, booking);
  await markSponsorInvoicePaid(invoice.id);
  return true;
}

// Product orders: the checkout route creates the ProductOrder row as
// pending_payment; fulfillment just flips it to paid. Idempotent: re-delivered
// events no-op. If the pending row is missing (edge case), create it from
// session metadata so a captured payment never goes unrecorded.
async function fulfillProductOrder(workspaceId: string, session: Stripe.Checkout.Session) {
  const paidAt = new Date();
  // Shipping address collected at checkout (physical products); null for
  // digital products or sessions that collected none.
  const shipping = shippingFromSession(session);
  // Apparel size from the checkout session metadata, when the product
  // offered sizes. The pending order row normally already carries it (the
  // checkout route stored it); this is the backfill for a missing row.
  const rawSize = session.metadata?.size;
  const sizeFromMeta = isProductSize(rawSize) ? rawSize : null;
  // Reader Rewards points the buyer spent on this order, when the portal
  // storefront checkout applied them (session metadata). The pending row
  // the checkout route created already carries it; this is the record for
  // a missing-row fallback and a backfill if the row predates it.
  const pointsFromMeta = pointsAppliedFromSession(session);
  const existing = await basePrisma.productOrder.findUnique({
    where: { stripeSessionId: session.id },
    select: { id: true, status: true, size: true, pointsApplied: true },
  });
  if (existing) {
    const sizeFill: { size?: string } = !existing.size && sizeFromMeta ? { size: sizeFromMeta } : {};
    const pointsFill: { pointsApplied?: number } =
      existing.pointsApplied === null && pointsFromMeta !== null
        ? { pointsApplied: pointsFromMeta }
        : {};
    if (existing.status !== "paid") {
      await basePrisma.productOrder.update({
        where: { id: existing.id },
        data: { status: "paid", paidAt, ...(shipping ?? {}), ...sizeFill, ...pointsFill },
      });
    } else if (shipping || sizeFill.size || pointsFill.pointsApplied !== undefined) {
      // Redelivery after the flip: backfill the address, size, or points
      // if missing.
      await basePrisma.productOrder.update({
        where: { id: existing.id },
        data: { ...(shipping ?? {}), ...sizeFill, ...pointsFill },
      });
    }
    return;
  }
  const productId = session.metadata?.productId;
  const email = (session.customer_details?.email || session.metadata?.email || "").trim().toLowerCase();
  if (!productId || !email) {
    console.error(`Product payment captured but order row missing and metadata incomplete for session ${session.id}`);
    return;
  }
  await basePrisma.productOrder.create({
    data: {
      workspaceId,
      productId,
      email,
      amountCents: session.amount_total ?? 0,
      pointsApplied: pointsFromMeta,
      stripeSessionId: session.id,
      status: "paid",
      paidAt,
      ...(shipping ?? {}),
      ...(sizeFromMeta ? { size: sizeFromMeta } : {}),
    },
  });
}

// Reader Rewards points spent on a checkout, from the session metadata
// the portal storefront checkout writes. Null when the session used no
// points (every other checkout flow).
function pointsAppliedFromSession(session: Stripe.Checkout.Session): number | null {
  const raw = session.metadata?.pointsApplied;
  if (!raw) return null;
  const n = parseInt(raw, 10);
  return Number.isFinite(n) && n > 0 ? n : null;
}

// Legacy Payment Link sales: sessions bought through a standalone Stripe
// Payment Link carry no workspace/product metadata, but the session names
// its link (session.payment_link). When a product has claimed that link ID
// (Product.stripePaymentLinkId), the sale files under that product in that
// product's workspace. Returns true when the link is claimed (handled),
// false when no product claims it (caller falls through to normal handling).
async function fulfillPaymentLinkOrder(session: Stripe.Checkout.Session): Promise<boolean> {
  const linkId =
    typeof session.payment_link === "string" ? session.payment_link : session.payment_link?.id;
  if (!linkId) return false;
  const product = await basePrisma.product.findFirst({
    where: { stripePaymentLinkId: linkId },
    select: { id: true, workspaceId: true },
  });
  if (!product) return false;
  if (session.payment_status !== "paid") return true; // claimed, but nothing paid yet
  const email = (session.customer_details?.email || session.metadata?.email || "").trim().toLowerCase();
  if (!email) {
    console.error(`Payment Link product payment captured but no email for session ${session.id}`);
    return true;
  }
  await recordPaidProductOrder(basePrisma, {
    workspaceId: product.workspaceId,
    productId: product.id,
    email,
    amountCents: session.amount_total ?? 0,
    sessionId: session.id,
    paidAt: new Date(),
    // The legacy Decatur-opoly link required a shipping address at
    // checkout, so these sessions carry one; store it for fulfillment.
    shipping: shippingFromSession(session),
  });
  // Reader Rewards: the buyer earns purchase points (idempotent per
  // session). Points must never break fulfillment, so failures only log.
  try {
    await awardPurchasePoints(basePrisma, {
      workspaceId: product.workspaceId,
      email,
      amountCents: session.amount_total ?? 0,
      sessionId: session.id,
    });
  } catch (error) {
    console.error(`Reader Rewards: purchase points failed for session ${session.id}`, error);
  }
  return true;
}

// Guide purchase: the checkout route never creates the row; fulfillment
// does, so a captured payment never goes unrecorded. Idempotent: a
// re-delivered event reuses the row by session id.
async function fulfillMiniPurchase(workspaceId: string, session: Stripe.Checkout.Session) {
  const email = (session.customer_details?.email || session.metadata?.email || "").trim().toLowerCase();
  const miniId = session.metadata?.miniId || "";
  if (!email || !email.includes("@") || !miniId) {
    console.error(`Guide payment captured but metadata incomplete for session ${session.id}`);
    return;
  }
  const mini = await basePrisma.mini.findFirst({
    where: { id: miniId, workspaceId },
    select: { title: true, slug: true },
  });
  if (!mini) {
    console.error(`Guide payment captured but no guide ${miniId} in workspace ${workspaceId} for session ${session.id}`);
    return;
  }
  const purchase = await basePrisma.miniPurchase.upsert({
    where: { stripeSessionId: session.id },
    update: {},
    create: { workspaceId, email, miniId, stripeSessionId: session.id },
  });
  const { sendMiniMagicLinkEmail } = await import("@/lib/coupon-book-email");
  await sendMiniMagicLinkEmail({
    workspaceId,
    to: email,
    magicToken: purchase.magicToken,
    miniTitle: mini.title,
    miniSlug: mini.slug,
  });
}

// Upgrade to the full Deals book (flat $10, Option B). A re-delivered event
// for the same session just resends the link; only a genuinely different
// session for an email that already owns Deals is flagged for manual refund.
async function fulfillMiniUpgrade(stripe: Stripe, workspaceId: string, session: Stripe.Checkout.Session) {
  const email = (session.customer_details?.email || session.metadata?.email || "").trim().toLowerCase();
  if (!email || !email.includes("@")) {
    console.error(`Guide upgrade payment captured but no email for session ${session.id}`);
    return;
  }
  const sameSession = await basePrisma.couponBookPurchase.findUnique({
    where: { stripeSessionId: session.id },
    select: { magicToken: true },
  });
  if (sameSession) {
    const { sendCouponBookMagicLinkEmail } = await import("@/lib/coupon-book-email");
    await sendCouponBookMagicLinkEmail({ workspaceId, to: email, magicToken: sameSession.magicToken });
    return;
  }
  // Only an access-VALID purchase counts as "already owns": a lapsed annual
  // row must not block the new subscription (the upgrade is their renewal).
  const existingRows = await basePrisma.couponBookPurchase.findMany({
    where: { workspaceId, email, active: true },
    select: { magicToken: true, isLifetime: true, accessUntil: true },
  });
  const existing = existingRows.find((row) => couponBookPurchaseHasAccess(row));
  if (existing) {
    console.error(`Guide upgrade payment captured but Deals purchase already exists for ${email} in ${workspaceId}; flagging session ${session.id} for manual refund.`);
    const { sendCouponBookMagicLinkEmail } = await import("@/lib/coupon-book-email");
    await sendCouponBookMagicLinkEmail({ workspaceId, to: email, magicToken: existing.magicToken });
    return;
  }
  // Annual billing (2026-10-29 switch): subscription sessions create an
  // annual row (year one is $10 after the $5 guide credit discount on the
  // checkout). Legacy one-time upgrade sessions still in flight when the
  // switch shipped complete as lifetime, exactly as sold.
  let annualFields: {
    isLifetime?: boolean;
    stripeSubscriptionId?: string | null;
    subscriptionStatus?: string;
    accessUntil?: Date | null;
    cancelAtPeriodEnd?: boolean;
  } = {};
  if (session.mode === "subscription") {
    const subscriptionId = typeof session.subscription === "string" ? session.subscription : null;
    const state = subscriptionId ? await getBookSubscriptionState(stripe, subscriptionId) : null;
    const annual: BookSubscriptionState = state ?? {
      stripeSubscriptionId: subscriptionId,
      subscriptionStatus: "active",
      accessUntil: couponBookPrepaidYearEnd(new Date()),
      cancelAtPeriodEnd: false,
    };
    annualFields = {
      isLifetime: false,
      stripeSubscriptionId: annual.stripeSubscriptionId,
      subscriptionStatus: annual.subscriptionStatus,
      accessUntil: annual.accessUntil,
      cancelAtPeriodEnd: annual.cancelAtPeriodEnd,
    };
  }
  const purchase = await basePrisma.couponBookPurchase.upsert({
    where: { stripeSessionId: session.id },
    update: {
      active: true,
      email,
      ...annualFields,
      // Never clear a paid-through date we already hold.
      ...(session.mode === "subscription" && !annualFields.accessUntil
        ? { accessUntil: undefined }
        : {}),
    },
    create: { workspaceId, email, stripeSessionId: session.id, active: true, ...annualFields },
  });
  // Record-keeping: the consumed guide credits can never be spent twice.
  // Gating checks hasDeals first anyway, so this flag is belt and braces.
  await basePrisma.miniPurchase.updateMany({
    where: { workspaceId, email, upgradedAt: null },
    data: { upgradedAt: new Date() },
  });
  const { sendCouponBookMagicLinkEmail } = await import("@/lib/coupon-book-email");
  await sendCouponBookMagicLinkEmail({ workspaceId, to: email, magicToken: purchase.magicToken });
}

export async function POST(req: NextRequest) {
  if (!process.env.STRIPE_SECRET_KEY || !process.env.STRIPE_WEBHOOK_SECRET) {
    return NextResponse.json({ error: "Stripe not configured." }, { status: 503 });
  }

  const stripe = new Stripe(process.env.STRIPE_SECRET_KEY);
  const body = await req.text();
  const sig = req.headers.get("stripe-signature") ?? "";

  let event: Stripe.Event;
  try {
    event = stripe.webhooks.constructEvent(body, sig, process.env.STRIPE_WEBHOOK_SECRET);
  } catch {
    return NextResponse.json({ error: "Invalid signature." }, { status: 400 });
  }

  const session = event.data.object as Stripe.Checkout.Session;
  const sessionId = session.id;

  // Presenting Partnership subscription/invoice events are workspace-agnostic
  // (one partnership can span both cities), so handle them before the
  // workspaceId fail-closed check below.
  if (
    event.type === "invoice.paid" ||
    event.type === "invoice.voided" ||
    event.type === "invoice.marked_uncollectible" ||
    event.type === "invoice.payment_failed" ||
    event.type === "customer.subscription.updated" ||
    event.type === "customer.subscription.deleted"
  ) {
    const handled = await handlePartnershipEvent(event);
    if (handled) return NextResponse.json({ received: true, partnership: true });
    const starredHandled = await handleStarredBoardEvent(event, stripe);
    if (starredHandled) return NextResponse.json({ received: true, starredBoard: true });
    const premiumHandled = await handlePremiumDirectoryEvent(event, stripe);
    if (premiumHandled) return NextResponse.json({ received: true, premiumDirectory: true });
    const plusHandled = await handlePlusSubscriptionEvent(event, stripe);
    if (plusHandled) return NextResponse.json({ received: true, gistPlus: true });
    const bookHandled = await handleCouponBookSubscriptionEvent(event, stripe);
    if (bookHandled) return NextResponse.json({ received: true, couponBook: true });
    const sponsorInvoiceHandled = await handleSponsorWeekInvoiceEvent(event);
    if (sponsorInvoiceHandled) return NextResponse.json({ received: true, sponsorWeekInvoice: true });
    // Void/uncollectible only sync the recorded invoice status; check
    // that before the package handler, which claims any event naming
    // its subscription.
    if (event.type === "invoice.voided" || event.type === "invoice.marked_uncollectible") {
      const synced = await handleRecordedSponsorInvoiceEvent(event);
      if (synced) return NextResponse.json({ received: true, sponsorInvoice: true });
    }
    const { handlePackageSubscriptionEvent } = await import("@/lib/package-fulfillment");
    const packageHandled = await handlePackageSubscriptionEvent(event, stripe);
    if (packageHandled) return NextResponse.json({ received: true, packageSubscription: true });
    const recordedHandled = await handleRecordedSponsorInvoiceEvent(event);
    if (recordedHandled) return NextResponse.json({ received: true, sponsorInvoice: true });
    // Not a partnership or book event: fall through to normal handling.
  }

  // Legacy Payment Link sales carry no metadata; route them by link ID to
  // the product that claimed the link before the fail-closed check below.
  if (event.type === "checkout.session.completed" && !session.metadata?.workspaceId && session.payment_link) {
    const handled = await fulfillPaymentLinkOrder(session);
    if (handled) return NextResponse.json({ received: true, paymentLinkProduct: true });
  }

  const workspaceId = session.metadata?.workspaceId;
  if (!workspaceId) {
    // Fail closed: never silently attribute a purchase (and its magic-link
    // book email) to the default workspace when the checkout metadata is
    // missing. Every checkout session must carry metadata.workspaceId.
    console.error(
      `Stripe webhook: missing metadata.workspaceId on session ${sessionId} (${event.type}); skipping fulfillment.`
    );
    return NextResponse.json({ ok: true, skipped: "missing workspace metadata" });
  }

  if (event.type === "checkout.session.completed") {
    const approvedAt = new Date();
    if (session.metadata?.kind === "sponsor_week") {
      await fulfillWeekBooking(workspaceId, session);
    } else if (session.metadata?.kind === "sponsor_week_bundle") {
      await fulfillBundleWeekBookings(session);
    } else if (session.metadata?.kind === "coupon_book") {
      await fulfillCouponBookPurchase(stripe, workspaceId, session);
    } else if (session.metadata?.kind === "gist_plus") {
      await fulfillPlusMembership(stripe, workspaceId, session);
    } else if (session.metadata?.kind === "coupon_book_gift") {
      await fulfillCouponBookGift(workspaceId, session);
    } else if (session.metadata?.kind === "product") {
      await fulfillProductOrder(workspaceId, session);
    } else if (session.metadata?.kind === "board_post") {
      await fulfillBoardPost(workspaceId, session);
    } else if (session.metadata?.kind === "starred_board") {
      await fulfillStarredBoard(stripe, workspaceId, session);
    } else if (session.metadata?.kind === "premium_directory") {
      await fulfillPremiumDirectory(stripe, workspaceId, session);
    } else if (session.metadata?.kind === "deals_mini") {
      await fulfillMiniPurchase(workspaceId, session);
    } else if (session.metadata?.kind === "coupon_book_upgrade") {
      await fulfillMiniUpgrade(stripe, workspaceId, session);
    } else {
      await basePrisma.adBooking.updateMany({
        where: { workspaceId, stripeSessionId: sessionId, status: "pending_payment" },
        data: { isPaid: true, status: "approved", approvedAt },
      });
    }
    await basePrisma.tip.updateMany({
      where: { workspaceId, stripeSessionId: sessionId, status: "pending_payment" },
      data: { status: "paid", paidAt: approvedAt },
    });

    // Reader Rewards: product and Deals purchases earn the buyer points
    // (5 pts per $1 by default). For a gift, the BUYER earns, never the
    // recipient. Idempotent per session, so a re-delivered event pays
    // once; a buyer with no subscriber row earns nothing. Failures only
    // log: points must never break fulfillment.
    const rewardKind = session.metadata?.kind;
    if (
      rewardKind === "product" ||
      rewardKind === "coupon_book" ||
      rewardKind === "coupon_book_upgrade" ||
      rewardKind === "coupon_book_gift" ||
      rewardKind === "gist_plus"
    ) {
      const buyerEmail =
        rewardKind === "coupon_book_gift"
          ? session.customer_details?.email || session.metadata?.gifterEmail || ""
          : session.customer_details?.email || session.metadata?.email || "";
      try {
        await awardPurchasePoints(basePrisma, {
          workspaceId,
          email: buyerEmail,
          amountCents: session.amount_total ?? 0,
          sessionId,
        });
      } catch (error) {
        console.error(`Reader Rewards: purchase points failed for session ${sessionId}`, error);
      }
    }
  }

  if (event.type === "checkout.session.expired") {
    // Bundle sessions hold bookings in two workspaces under one session id;
    // the metadata workspace is only the buyer's starting city, so bundle
    // cleanup must not filter by it.
    const isBundle = session.metadata?.kind === "sponsor_week_bundle";
    await basePrisma.sponsorWeekBooking.deleteMany({
      where: isBundle
        ? { stripeSessionId: sessionId, status: "pending_payment" }
        : { workspaceId, stripeSessionId: sessionId, status: "pending_payment" },
    });
    await basePrisma.adBooking.deleteMany({
      where: { workspaceId, stripeSessionId: sessionId, status: "pending_payment" },
    });
    await basePrisma.starredBoardSubscription.deleteMany({
      where: { workspaceId, stripeSessionId: sessionId, status: "pending_payment" },
    });
    await basePrisma.premiumDirectorySubscription.deleteMany({
      where: { workspaceId, stripeSessionId: sessionId, status: "pending_payment" },
    });
    await basePrisma.tip.deleteMany({
      where: { workspaceId, stripeSessionId: sessionId, status: "pending_payment" },
    });
    // Reader Rewards: a portal storefront checkout debits its points when
    // the session is created, so an expired session gives them back. The
    // refund is keyed to the session's own debit (no debit, no refund)
    // and idempotent, so a re-delivered event returns nothing twice.
    // Points must never break webhook handling, so failures only log.
    if (pointsAppliedFromSession(session) !== null) {
      try {
        await refundPointsForCheckout(basePrisma, { workspaceId, sessionId });
      } catch (error) {
        console.error(`Reader Rewards: points refund failed for expired session ${sessionId}`, error);
      }
    }
  }

  return NextResponse.json({ received: true });
}
