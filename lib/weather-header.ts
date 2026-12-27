// Weather header GIFs (Chad approved Dec 27, 2026).
//
// An image block with content.weatherHeader === "true" is the daily
// header: at send time its src swaps to the animated GIF matching
// today's weather bucket for that workspace. GIFs live in
// public/weather-header/<slug>/<bucket>.gif and are referenced by
// absolute URL in email HTML (relative paths do not load in inboxes).
//
// Only Decatur has GIFs so far; Effingham has no emerald banner asset
// yet, so its header keeps the image Chad set until GIFs are added
// here (drop files in public/weather-header/effingham/ and add the
// slug below). Regenerate with the script noted in the PR/README:
// workspace gist-decatur/promo/weather-header/generate_weather_headers.py
import type { WeatherBucket } from "./weather";

export const WEATHER_HEADER_SLUGS = ["decatur"] as const;

export interface WeatherHeaderContext {
  workspaceSlug: string;
  // Absolute site origin for email HTML, e.g. https://www.thegistdecatur.com.
  // Empty string in admin previews, where a root-relative path loads fine.
  appUrl: string;
}

export function weatherHeaderUrl(
  ctx: WeatherHeaderContext | undefined,
  bucket: WeatherBucket | undefined
): string | null {
  if (!ctx || !bucket) return null;
  if (!(WEATHER_HEADER_SLUGS as readonly string[]).includes(ctx.workspaceSlug)) return null;
  return `${ctx.appUrl}/weather-header/${ctx.workspaceSlug}/${bucket}.gif`;
}

// True when any image block opted into the weather header, so send/test
// routes know to fetch weather even without a weather block.
export function hasWeatherHeaderBlock(
  blocks: { type: string; content: Record<string, unknown> }[]
): boolean {
  return blocks.some(
    (b) => b.type === "image" && (b.content.weatherHeader === true || b.content.weatherHeader === "true")
  );
}
