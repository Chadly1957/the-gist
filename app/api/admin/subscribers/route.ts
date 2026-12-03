import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { basePrisma } from "@/lib/db-base";
import { getAdminSession } from "@/lib/auth";
import { getWorkspace } from "@/lib/workspace";

export async function GET(req: NextRequest) {
  const session = await getAdminSession();
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const { searchParams } = new URL(req.url);
  const search = searchParams.get("search") || "";
  const page = parseInt(searchParams.get("page") || "1");
  const workspaceParam = searchParams.get("workspace") || "";
  const scopeAll = searchParams.get("scope") === "all" || workspaceParam === "all";
  const limit = 50;

  const searchFilter = search
    ? {
        OR: [
          { email: { contains: search, mode: "insensitive" as const } },
          { firstName: { contains: search, mode: "insensitive" as const } },
        ],
      }
    : {};

  if (scopeAll || workspaceParam) {
    // Cross-workspace (or explicit-workspace) view for the Lists page. Uses
    // the unscoped client with an explicit filter (the scoped `prisma`
    // client cannot go cross-workspace).
    const where: any = {};
    if (workspaceParam && workspaceParam !== "all") {
      const ws = await basePrisma.workspace.findUnique({
        where: { slug: workspaceParam },
        select: { id: true },
      });
      if (!ws) return NextResponse.json({ error: "Unknown workspace." }, { status: 400 });
      where.workspaceId = ws.id;
    }
    if (search) {
      where.OR = [
        { email: { contains: search, mode: "insensitive" } },
        { firstName: { contains: search, mode: "insensitive" } },
      ];
    }
    const [subscribers, total] = await Promise.all([
      basePrisma.subscriber.findMany({
        where,
        include: { workspace: { select: { slug: true, name: true } } },
        orderBy: { subscribedAt: "desc" },
        take: limit,
        skip: (page - 1) * limit,
      }),
      basePrisma.subscriber.count({ where }),
    ]);
    return NextResponse.json({ subscribers, total, page, limit, scope: "all" });
  }

  const where = searchFilter;

  const [subscribers, total] = await Promise.all([
    prisma.subscriber.findMany({
      where,
      orderBy: { subscribedAt: "desc" },
      take: limit,
      skip: (page - 1) * limit,
    }),
    prisma.subscriber.count({ where }),
  ]);

  return NextResponse.json({ subscribers, total, page, limit });
}

export async function DELETE(req: NextRequest) {
  const session = await getAdminSession();
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const { id } = await req.json();
  if (!id) return NextResponse.json({ error: "ID required" }, { status: 400 });

  await prisma.subscriber.delete({ where: { id } });
  return NextResponse.json({ ok: true });
}

export async function PATCH(req: NextRequest) {
  const session = await getAdminSession();
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const { id, email } = await req.json();
  if (!id || typeof email !== "string") {
    return NextResponse.json({ error: "Subscriber ID and new email are required." }, { status: 400 });
  }
  const nextEmail = email.trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(nextEmail)) {
    return NextResponse.json({ error: "That doesn't look like a valid email address." }, { status: 400 });
  }

  // In-place correction only. The same Subscriber row keeps its id and
  // subscribedAt, so this never counts as a new subscriber anywhere: no
  // re-signup, no welcome email, no new-subscriber counting.
  // basePrisma (not the workspace-scoped client) so the edit works from the
  // all-workspaces view too; the row's own workspaceId bounds the duplicate
  // check below.
  const existing = await basePrisma.subscriber.findUnique({ where: { id } });
  if (!existing) return NextResponse.json({ error: "Subscriber not found." }, { status: 404 });
  if (existing.email === nextEmail) {
    return NextResponse.json({ ok: true, email: nextEmail, unchanged: true });
  }

  const clash = await basePrisma.subscriber.findFirst({
    where: { workspaceId: existing.workspaceId, email: nextEmail },
    select: { id: true },
  });
  if (clash) {
    return NextResponse.json(
      { error: "That email is already subscribed in this workspace." },
      { status: 409 }
    );
  }

  const updated = await basePrisma.subscriber.update({
    where: { id },
    data: { email: nextEmail },
  });
  return NextResponse.json({ ok: true, email: updated.email });
}
