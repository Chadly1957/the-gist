import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { getAdminSession } from "@/lib/auth";
import { getWorkspace } from "@/lib/workspace";
import { generatePreheader } from "@/lib/preheader";

// AI preheader draft for the compose tab (Chad, Dec 18, 2026). Reads
// only the selected articles' titles and descriptions, returns one
// sentence for Chad to edit. Never sends, never saves, never
// overwrites: the compose field only changes when he clicks, and he
// can edit or clear it before any send.
//
// Model: Qwen alibaba/qwen4-35b-a3b via Vercel AI Gateway, the route
// Chad approved Dec 9, 2026 for directory auto-fill, on free credit
// ($0.06/$0.36 per million tokens; one call is a fraction of a cent).
export async function POST(req: NextRequest) {
  const session = await getAdminSession();
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const { articleIds } = await req.json().catch(() => ({}));
  const ids: string[] = Array.isArray(articleIds)
    ? articleIds.filter((id: unknown) => typeof id === "string").slice(0, 12)
    : [];
  if (!ids.length) {
    return NextResponse.json(
      { error: "Select at least one article first, then I can draft a preheader from it." },
      { status: 400 }
    );
  }

  // Scoped prisma client limits this to the current workspace (city),
  // so a Decatur compose can never draft from Effingham articles.
  const articles = await prisma.article.findMany({
    where: { id: { in: ids } },
    orderBy: { publishedAt: "desc" },
    select: { title: true, description: true },
  });
  if (!articles.length) {
    return NextResponse.json(
      { error: "Those articles could not be found. Select articles from the pool and try again." },
      { status: 400 }
    );
  }

  const ws = await getWorkspace();
  // Token chain: explicit AI_GATEWAY_API_KEY if Chad ever sets one,
  // else the per-request OIDC token Vercel injects as a header on
  // function invocations, else the env copy (build/local). Reading
  // only process.env can miss the runtime token.
  const token =
    process.env.AI_GATEWAY_API_KEY ||
    req.headers.get("x-vercel-oidc-token") ||
    process.env.VERCEL_OIDC_TOKEN ||
    "";
  const result = await generatePreheader(articles, ws.name, { token });
  if ("error" in result) {
    return NextResponse.json({ error: result.error }, { status: 502 });
  }
  return NextResponse.json({ preheader: result.preheader });
}
