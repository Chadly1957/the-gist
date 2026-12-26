import { NextRequest, NextResponse } from "next/server";
import { getAdminSession } from "@/lib/auth";
import { getWorkspace } from "@/lib/workspace";
import { prisma } from "@/lib/db";
import Stripe from "stripe";
import { boardRunDays, clampBoardRunWeeks } from "@/lib/board";
import { BOARD_CATEGORIES } from "@/lib/board-constants";

export const dynamic = "force-dynamic";

// GET /api/admin/board — this workspace's board posts, newest first.
// Also returns the signed-in admin's email so the page can offer the
// expire action only on posts the admin made themself.
export async function GET() {
  const session = await getAdminSession();
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const workspace = await getWorkspace();
  const posts = await prisma.boardPost.findMany({
    where: { workspaceId: workspace.id },
    orderBy: { createdAt: "desc" },
    select: {
      id: true,
      title: true,
      description: true,
      category: true,
      intent: true,
      linkUrl: true,
      contactInfo: true,
      displayName: true,
      email: true,
      status: true,
      amountCents: true,
      runWeeks: true,
      paidAt: true,
      approvedAt: true,
      expiresAt: true,
      createdAt: true,
    },
  });
  const admin = await prisma.adminUser.findUnique({
    where: { id: session.sub },
    select: { email: true },
  });
  // Link clicks per post, split newsletter vs Board page. New clicks carry
  // boardPostId; newsletter board clicks recorded before Dec 26, 2026 have
  // no post id and are matched by label (title) + url. Board page clicks
  // only exist from that date, when this tracking shipped.
  const clickRows = await prisma.linkClick.groupBy({
    by: ["boardPostId", "linkType", "label", "url"],
    where: {
      workspaceId: workspace.id,
      linkType: { in: ["board", "board_page"] },
    },
    _count: { _all: true },
  });
  const withClicks = posts.map((p) => {
    let newsletterClicks = 0;
    let boardPageClicks = 0;
    for (const row of clickRows) {
      const mine =
        row.boardPostId === p.id ||
        (!row.boardPostId && row.label === p.title && p.linkUrl !== null && row.url === p.linkUrl);
      if (!mine) continue;
      if (row.linkType === "board_page") boardPageClicks += row._count._all;
      else newsletterClicks += row._count._all;
    }
    return { ...p, newsletterClicks, boardPageClicks, linkClicks: newsletterClicks + boardPageClicks };
  });
  return NextResponse.json({ posts: withClicks, adminEmail: admin?.email ?? null });
}

// PATCH /api/admin/board { id, action: "approve" | "reject" | "reup" | "expire" | "edit" }
// Edit updates only the listing text/link fields (title, description,
// category, linkUrl, contactInfo, displayName) with the same limits as
// creation in lib/board.ts. Payment, status, dates and buyer email are
// never touched.
// Approve starts the post's run (its purchased weeks) now. Reject refunds
// what the buyer paid (when a payment
// intent is on file) and marks the post rejected; a failed refund still
// rejects but reports it so it can be refunded manually in Stripe.
// Re-up restarts an expired post for a fresh free 7-day run from today:
// only on Chad's click, never automatic.
// Expire ends a live post's run right now with no refund, for posts the
// admin made themself (the post's email must match the signed-in admin's
// email). It just pulls expiresAt forward to now: the post stops showing
// in the newsletter and on the Board page, the admin list shows it as
// Expired, and Re-up stays available as the undo.
export async function PATCH(req: NextRequest) {
  const session = await getAdminSession();
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const workspace = await getWorkspace();
  const body = await req.json().catch(() => ({}));
  const { id, action } = body;
  if (!id || (action !== "approve" && action !== "reject" && action !== "reup" && action !== "expire" && action !== "edit")) {
    return NextResponse.json({ error: "Post id and a valid action are required." }, { status: 400 });
  }
  const post = await prisma.boardPost.findFirst({
    where: { id, workspaceId: workspace.id },
  });
  if (!post) return NextResponse.json({ error: "Post not found." }, { status: 404 });

  if (action === "edit") {
    const str = (v: unknown) => (typeof v === "string" ? v.trim() : "");
    const title = str(body.title);
    const description = str(body.description);
    const category = str(body.category);
    const linkUrl = str(body.linkUrl);
    const contactInfo = str(body.contactInfo);
    const displayName = str(body.displayName);
    if (!title) return NextResponse.json({ error: "A title is required." }, { status: 400 });
    if (title.length > 80) return NextResponse.json({ error: "Keep the title under 80 characters." }, { status: 400 });
    if (!description) return NextResponse.json({ error: "A short description is required." }, { status: 400 });
    if (description.length > 350) return NextResponse.json({ error: "Keep the description under 350 characters." }, { status: 400 });
    if (!BOARD_CATEGORIES.some((c) => c.key === category)) {
      return NextResponse.json({ error: "Pick a valid category." }, { status: 400 });
    }
    if (!linkUrl && !contactInfo) {
      return NextResponse.json({ error: "Add a link or contact info so readers can reach out." }, { status: 400 });
    }
    if (linkUrl && !/^https?:\/\//i.test(linkUrl)) {
      return NextResponse.json({ error: "Links must start with http:// or https://" }, { status: 400 });
    }
    if (linkUrl.length > 500) return NextResponse.json({ error: "That link is too long." }, { status: 400 });
    if (contactInfo.length > 120) return NextResponse.json({ error: "Keep the contact info under 120 characters." }, { status: 400 });
    if (displayName.length > 40) return NextResponse.json({ error: "Keep the display name under 40 characters." }, { status: 400 });
    const updated = await prisma.boardPost.update({
      where: { id: post.id },
      data: {
        title,
        description,
        category,
        linkUrl: linkUrl || null,
        contactInfo: contactInfo || null,
        displayName: displayName || null,
      },
    });
    return NextResponse.json({ post: updated });
  }

  if (action === "approve") {
    if (post.status !== "pending_approval") {
      return NextResponse.json({ error: "Only posts awaiting approval can be approved." }, { status: 400 });
    }
    const approvedAt = new Date();
    const runDays = boardRunDays(clampBoardRunWeeks(post.runWeeks));
    const expiresAt = new Date(approvedAt.getTime() + runDays * 24 * 60 * 60 * 1000);
    const updated = await prisma.boardPost.update({
      where: { id: post.id },
      data: { status: "active", approvedAt, expiresAt },
    });
    return NextResponse.json({ post: updated });
  }

  if (action === "reup") {
    if (post.status !== "active") {
      return NextResponse.json({ error: "Only posts on the Board can be re-upped." }, { status: 400 });
    }
    if (post.expiresAt && new Date(post.expiresAt) > new Date()) {
      return NextResponse.json({ error: "This post is still running. Only expired posts can be re-upped." }, { status: 400 });
    }
    const approvedAt = new Date();
    const expiresAt = new Date(approvedAt.getTime() + boardRunDays(1) * 24 * 60 * 60 * 1000);
    const updated = await prisma.boardPost.update({
      where: { id: post.id },
      data: { status: "active", approvedAt, expiresAt, runWeeks: 1 },
    });
    return NextResponse.json({ post: updated });
  }

  if (action === "expire") {
    if (post.status !== "active") {
      return NextResponse.json({ error: "Only live posts can be expired." }, { status: 400 });
    }
    const admin = await prisma.adminUser.findUnique({
      where: { id: session.sub },
      select: { email: true },
    });
    if (!admin || post.email.toLowerCase() !== admin.email.toLowerCase()) {
      return NextResponse.json({ error: "Only posts you made yourself can be expired." }, { status: 403 });
    }
    const updated = await prisma.boardPost.update({
      where: { id: post.id },
      data: { expiresAt: new Date() },
    });
    return NextResponse.json({ post: updated });
  }

  if (post.status !== "pending_approval" && post.status !== "active") {
    return NextResponse.json({ error: "Only awaiting or active posts can be rejected." }, { status: 400 });
  }
  let refunded = false;
  let refundError: string | null = null;
  if (post.stripePaymentIntent && process.env.STRIPE_SECRET_KEY) {
    try {
      const stripe = new Stripe(process.env.STRIPE_SECRET_KEY);
      await stripe.refunds.create({ payment_intent: post.stripePaymentIntent });
      refunded = true;
    } catch (e) {
      refundError = e instanceof Error ? e.message : "Refund failed.";
    }
  }
  const updated = await prisma.boardPost.update({
    where: { id: post.id },
    data: { status: "rejected" },
  });
  return NextResponse.json({ post: updated, refunded, refundError });
}
