import { getWorkspaceUrl } from "@/lib/workspace";
import { getWorkspace } from "@/lib/workspace";
import { workspaceUnique } from "@/lib/workspace";
import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { getAdminSession } from "@/lib/auth";
import { getEmailClient, htmlToText } from "@/lib/email";
import { renderTemplate, Block, SpotlightItem, PresentingSponsorItem, InArticleAdItem, EventItem, getDealsBlockCopy } from "@/lib/template-renderer";
import { loadDealsVariantMaps, resolveDealsForRecipient } from "@/lib/plus-newsletter";
import { plusRollNames } from "@/lib/plus-server";
import { resolveProductSpotlightItems } from "@/lib/products";
import { resolveGuideSpotlightItems } from "@/lib/minis";
import { getActiveBoardPosts } from "@/lib/board";
import { fetchWeatherSnapshot, WeatherSnapshot } from "@/lib/weather";
import { hasWeatherHeaderBlock } from "@/lib/weather-header";
import { blurbToHtml } from "@/lib/url";
import { normalizePreheader } from "@/lib/preheader";
import { loadIssuePlacements, insertPlacementBlocks } from "@/lib/package-placements";
import { toCalloutItem } from "@/lib/callouts";

export async function POST(req: NextRequest) {
  const session = await getAdminSession();
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const { testEmail, subject, preheader: rawPreheader, templateId, articleIds, blurb, newsletterDate } = await req.json();
  const preheader = normalizePreheader(rawPreheader);

  if (!testEmail) return NextResponse.json({ error: "Test email address is required." }, { status: 400 });
  if (!subject || !templateId) {
    return NextResponse.json(
      { error: "Subject and template are required." },
      { status: 400 }
    );
  }

  const template = await prisma.template.findUnique({ where: { id: templateId } });
  if (!template) return NextResponse.json({ error: "Template not found." }, { status: 404 });

  const articles = await prisma.article.findMany({
    where: { id: { in: articleIds ?? [] } },
    orderBy: { publishedAt: "desc" },
  });

  let blocks: Block[] = JSON.parse(template.blocks);

  if (blurb) {
    blocks = blocks.map((b, i) =>
      b.type === "text" && i === blocks.findIndex((x) => x.type === "text")
        ? { ...b, content: { ...b.content, html: `${b.content.html}${blurbToHtml(blurb)}` } }
        : b
    ) as Block[];
  }

  const date = newsletterDate || new Date().toISOString().split("T")[0];

  const allSettings = Object.fromEntries(
    (await prisma.setting.findMany()).map((r) => [r.key, r.value])
  );
  const spotlightCount = Math.max(1, parseInt(allSettings.spotlight_count || "5") || 5);
  // Standard slots are a soft cap (spec section 12): per-issue override wins.
  const dayConfig = await prisma.sponsorDayConfig.findUnique({
    where: await workspaceUnique("date", date),
  });
  const inArticleCount = Math.max(1, dayConfig?.maxInArticle ?? (parseInt(allSettings.in_article_count || "1") || 1));

  const dateEnd = new Date(date + "T00:00:00");
  dateEnd.setDate(dateEnd.getDate() + 30);
  const dateEndStr = dateEnd.toISOString().split("T")[0];

  const [rawSpotlights, dateBookings] = await Promise.all([
    prisma.spotlightListing.findMany({
      where: { status: { in: ["approved", "active"] } },
      orderBy: [{ lastShownAt: { sort: "asc", nulls: "first" } }, { shownCount: "asc" }],
      take: spotlightCount,
      // Rotation picks the placement row; the business copy comes from
      // the profile (single source of truth, unified 2026-11-12). The
      // listing columns are legacy snapshots kept as a fallback.
      include: {
        sponsor: { select: { businessName: true, logoUrl: true, description: true, website: true } },
      },
    }),
    prisma.adBooking.findMany({
      where: { date, status: "approved" },
      include: { sponsor: { select: { businessName: true, logoUrl: true } } },
    }),
  ]);

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const events: EventItem[] = await (prisma as any).event.findMany({
    where: { status: "approved", eventDate: { gte: date, lte: dateEndStr } },
    orderBy: { eventDate: "asc" },
  });

  const spotlights: SpotlightItem[] = rawSpotlights.map((s) => ({
    businessName: s.sponsor.businessName,
    logoUrl: s.sponsor.logoUrl ?? s.logoUrl,
    description: s.sponsor.description ?? s.description,
    ctaLabel: s.ctaLabel,
    ctaUrl: s.sponsor.website ?? s.ctaUrl,
  }));

  const presentingRaw = dateBookings.find((b) => b.type === "presenting");
  const presentingSponsor: PresentingSponsorItem | null = presentingRaw
    ? {
        businessName: presentingRaw.sponsor.businessName,
        headline: presentingRaw.headline,
        body: presentingRaw.body,
        ctaUrl: presentingRaw.ctaUrl,
        ctaLabel: presentingRaw.ctaLabel,
        imageUrl: presentingRaw.imageUrl,
        presentingBlurb: presentingRaw.presentingBlurb,
      }
    : null;

  const inArticleAds: InArticleAdItem[] = dateBookings
    .filter((b) => b.type === "in_article")
    .slice(0, inArticleCount)
    .map((b) => ({
      businessName: b.sponsor.businessName,
      headline: b.headline,
      body: b.body,
      ctaUrl: b.ctaUrl,
      ctaLabel: b.ctaLabel,
      imageUrl: b.imageUrl,
    }));

  // Callouts for this date, same as the real send (test sends show the
  // card but never stamp it delivered).
  const callouts = dateBookings.filter((b) => b.type === "callout").map(toCalloutItem);

  const appUrl = await getWorkspaceUrl();
  const themeWs = await getWorkspace();
  const theme = { primary: themeWs.primaryColor, secondary: themeWs.secondaryColor };

  // Dual-purpose Deals block: show the buyer variant when the test address
  // belongs to a Deals buyer.
  const dealsCopy = getDealsBlockCopy(blocks);
  const dealsMaps = await loadDealsVariantMaps(themeWs.id);
  const plusSupporters = dealsMaps.launched ? await plusRollNames(themeWs.id) : [];

  // Fetch the weather snapshot at send time (if the template has a weather block).
  // Wrapped in try/catch so a weather API hiccup never blocks the test send.
  const weatherBlock = blocks.find((b) => b.type === "weather");
  let weatherData: WeatherSnapshot | undefined;
  if (weatherBlock || hasWeatherHeaderBlock(blocks)) {
    try {
      const ws = await getWorkspace();
      const blockLat = parseFloat(String(weatherBlock?.content.latitude || ""));
      const blockLon = parseFloat(String(weatherBlock?.content.longitude || ""));
      // Block-level coordinates override the workspace location when set
      const lat = !Number.isNaN(blockLat) ? blockLat : ws.latitude ?? 39.8403;
      const lon = !Number.isNaN(blockLon) ? blockLon : ws.longitude ?? -88.9454;
      const locationName = String(weatherBlock?.content.locationName || "") || ws.area || "Decatur";
      const timezone = ws.timezone || "America/Chicago";
      weatherData = await fetchWeatherSnapshot(lat, lon, locationName, timezone);
    } catch {
      // Weather unavailable — the block renders a graceful placeholder
    }
  }

  // Resolve any manually selected product_spotlight products for this
  // workspace. Missing/inactive selections render empty; never blocks a send.
  const productSpotlights = await resolveProductSpotlightItems(blocks, appUrl);

  // Same for guide_spotlight blocks: only active guides in this workspace
  // resolve. Missing/inactive selections render empty; never blocks a send.
  const guideSpotlights = await resolveGuideSpotlightItems(blocks, appUrl);

  // Gist Board, same as the real send: live posts above the spotlight block,
  // or the invite section when the board is empty.
  let boardItems: Awaited<ReturnType<typeof getActiveBoardPosts>> = [];
  try {
    const ws = await getWorkspace();
    boardItems = await getActiveBoardPosts(ws.id);
    if (!blocks.some((b) => b.type === "board")) {
      const boardBlock: Block = { id: "board-auto", type: "board", content: {} };
      const spotlightIdx = blocks.findIndex((b) => b.type === "spotlight");
      if (spotlightIdx >= 0) blocks.splice(spotlightIdx, 0, boardBlock);
      else blocks.push(boardBlock);
    }
  } catch {
    // Board lookup never blocks a test send.
  }

  const placements = await loadIssuePlacements(date);
  blocks = insertPlacementBlocks(blocks, placements);

  const htmlBody = resolveDealsForRecipient(
    renderTemplate(
      blocks,
      articles.map((a) => ({ ...a, publishedAt: a.publishedAt })),
      { spotlights, presentingSponsor, inArticleAds, callouts, boardItems, featuredAd: placements.featuredAd, compactReminder: placements.compactReminder, plusSupporters },
      undefined,
      events,
      undefined,
      undefined,
      weatherData,
      theme,
      productSpotlights,
      guideSpotlights,
      preheader,
      { workspaceSlug: themeWs.slug, appUrl }
    )
      .replace(/\{\{UNSUBSCRIBE_URL\}\}/g, `${appUrl}/unsubscribe`)
      .replace(/\{\{PROFILE_URL\}\}/g, `${appUrl}/profile?r=preview`)
      .replace(/\{\{APP_URL\}\}/g, appUrl)
      .replace(/REFCODEPLACEHOLDER/g, "preview")
      .replace(/EMAILPLACEHOLDER/g, "preview"),
    testEmail,
    dealsCopy,
    appUrl,
    dealsMaps,
  );

  const emailClient = await getEmailClient(allSettings);
  if (!emailClient) {
    return NextResponse.json(
      { error: "SMTP is not configured. Add your credentials in Settings." },
      { status: 503 }
    );
  }

  const unsubUrl = `${appUrl}/api/unsubscribe`;
  const result = await emailClient.sendEmail({
    to: testEmail,
    subject: `[TEST] ${subject}`,
    htmlBody,
    textBody: htmlToText(htmlBody),
    headers: {
      "List-Unsubscribe": `<${unsubUrl}>`,
      "List-Unsubscribe-Post": "List-Unsubscribe=One-Click",
    },
  });
  if (!result.success) {
    return NextResponse.json({ error: `Send failed: ${result.error}` }, { status: 502 });
  }

  return NextResponse.json({ message: `Test email sent to ${testEmail}` });
}
