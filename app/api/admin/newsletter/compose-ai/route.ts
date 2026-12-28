import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { getAdminSession } from "@/lib/auth";
import { getWorkspace } from "@/lib/workspace";
import {
  cityDisplayName,
  generateIntro,
  generateSubject,
} from "@/lib/compose-ai";

// AI autowrite for the compose tab (Chad, Dec 22, 2026): intro blurb
// rewrite from Chad's jotted idea, and an email subject in the style
// of his past subject lines. Drafts only: never sends, never saves,
// never overwrites on its own. The compose field changes only when
// Chad clicks, and he edits before any send.
//
// Model: Qwen alibaba/qwen4-35b-a3b via Vercel AI Gateway, the route
// Chad approved Dec 9, 2026 for directory auto-fill, same as the
// preheader AI. One call is a fraction of a cent. No new vendor.
export async function POST(req: NextRequest) {
  const session = await getAdminSession();
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const body = await req.json().catch(() => ({}));
  const kind = body && body.kind === "subject" ? "subject" : "intro";
  const idea =
    body && typeof body.idea === "string" ? body.idea.slice(0, 2000) : "";
  const ids: string[] =
    body && Array.isArray(body.articleIds)
      ? body.articleIds
          .filter((id: unknown) => typeof id === "string")
          .slice(0, 12)
      : [];

  if (kind === "subject" && !ids.length) {
    return NextResponse.json(
      { error: "Select at least one article first, then I can draft a subject from it." },
      { status: 400 }
    );
  }
  if (kind === "intro" && !idea.trim() && !ids.length) {
    return NextResponse.json(
      {
        error:
          "Jot a quick idea in the intro box first, or select some articles, then I can draft the opening.",
      },
      { status: 400 }
    );
  }

  // Scoped prisma client limits this to the current workspace (city),
  // so a Decatur compose can never draft from Effingham articles.
  // Preserve Chad's selected list order (top first): the AI subject
  // cycle walks that order, so a publish-date sort would break it.
  const found = ids.length
    ? await prisma.article.findMany({
        where: { id: { in: ids } },
        select: { id: true, title: true, description: true },
      })
    : [];
  const byId = new Map(found.map((a) => [a.id, a]));
  const articles = ids
    .map((id) => byId.get(id))
    .filter((a): a is NonNullable<typeof a> => Boolean(a));
  if (kind === "subject" && !articles.length) {
    return NextResponse.json(
      { error: "Those articles could not be found. Select articles from the pool and try again." },
      { status: 400 }
    );
  }
  if (kind === "intro" && !idea.trim() && !articles.length) {
    return NextResponse.json(
      {
        error:
          "Jot a quick idea in the intro box first, or select some articles, then I can draft the opening.",
      },
      { status: 400 }
    );
  }

  const ws = await getWorkspace();
  const city = cityDisplayName(ws.name);
  // Same token chain as the preheader AI: explicit key, else the
  // per-request OIDC header, else the env copy.
  const token =
    process.env.AI_GATEWAY_API_KEY ||
    req.headers.get("x-vercel-oidc-token") ||
    process.env.VERCEL_OIDC_TOKEN ||
    "";

  if (kind === "subject") {
    // Client cycles presses down the selected list and names the
    // target article; fall back to the top article if it is missing
    // or no longer selected.
    const targetId =
      body && typeof body.targetArticleId === "string" ? body.targetArticleId : "";
    const targetIndex = Math.max(
      0,
      articles.findIndex((a) => a.id === targetId)
    );
    const result = await generateSubject(articles, city, ws.slug, { token }, targetIndex);
    if ("error" in result) {
      return NextResponse.json({ error: result.error }, { status: 502 });
    }
    return NextResponse.json({ subject: result.subject });
  }
  const result = await generateIntro(idea, articles, city, { token });
  if ("error" in result) {
    return NextResponse.json({ error: result.error }, { status: 502 });
  }
  return NextResponse.json({ intro: result.intro });
}
