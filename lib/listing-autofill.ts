// Website auto-fill for directory listings (Phase 1 follow-up).
//
// Script-first extraction: JSON-LD structured data, meta tags, and
// conservative parsing of the business's own homepage plus its
// about/contact/services pages. Nothing here invents facts: badges
// and offers are only returned when the site states them.
//
// AI polish: Chad approved Qwen via Vercel AI Gateway (Dec 9, 2026),
// model alibaba/qwen4-35b-a3b on the free-credit tier
// ($0.06/$0.36 per million input/output tokens, well under a cent
// per fill). Auth is AI_GATEWAY_API_KEY if set, else the
// VERCEL_OIDC_TOKEN Vercel injects into deployments. With neither,
// or on any AI error, auto-fill gracefully falls back to the
// script-extracted fields and says so in the result notice.

import { lookup } from "dns/promises";
import { PARTNER_CATEGORIES } from "./partner-categories";

export type ExtractedListing = {
  businessName?: string;
  description?: string;
  aboutLong?: string;
  offerings?: string;
  hours?: string;
  address?: string;
  publicPhone?: string;
  facebookUrl?: string;
  instagramUrl?: string;
  category?: string;
  badges?: string;
  currentOffer?: string;
  coverUrl?: string;
  logoUrl?: string;
  logoSource?: "website" | "facebook";
  ctaUrl?: string;
};

export type AiStatus = "ai" | "script-only-no-auth" | "script-only-error";

type AiResult = { fields: ExtractedListing; status: AiStatus };

const AI_MODEL = "alibaba/qwen4-35b-a3b";
const AI_ENDPOINT = "https://ai-gateway.vercel.sh/v1/chat/completions";
const AI_TIMEOUT_MS = 20000;
const AI_MAX_INPUT_CHARS = 12000;

function aiAuthToken(): string {
  return process.env.AI_GATEWAY_API_KEY || process.env.VERCEL_OIDC_TOKEN || "";
}

function parseAiJson(content: string): Record<string, unknown> | null {
  const start = content.indexOf("{");
  const end = content.lastIndexOf("}");
  if (start < 0 || end <= start) return null;
  try {
    const parsed = JSON.parse(content.slice(start, end + 1));
    return parsed && typeof parsed === "object"
      ? (parsed as Record<string, unknown>)
      : null;
  } catch {
    return null;
  }
}

// Qwen polish pass. Only copy fields may change: short/long about,
// offerings, category suggestion, and a current offer the site
// explicitly states. Hours, address, phone, and badges stay
// script-extracted only, so the model can never invent them.
async function aiEnhancer(
  extracted: ExtractedListing,
  pageText: string
): Promise<AiResult> {
  const token = aiAuthToken();
  if (!token) return { fields: extracted, status: "script-only-no-auth" };

  const categories = PARTNER_CATEGORIES.filter(
    (c) => c.slug !== "from-the-gist"
  )
    .map((c) => `${c.slug} (${c.label})`)
    .join(", ");
  const system =
    "You polish directory listing copy for a local business, using ONLY " +
    "the website text provided. Never invent facts, claims, hours, " +
    "addresses, phone numbers, or offers. Reply with strict JSON only, " +
    "no markdown, with exactly these keys: " +
    '"description" (string, at most 300 characters, one or two plain ' +
    'sentences), "aboutLong" (string, two short factual paragraphs ' +
    'separated by a blank line), "offerings" (array of at most 8 short ' +
    'strings naming products or services the site mentions), ' +
    '"category" (one slug from this list: ' +
    categories +
    '), "currentOffer" (string only if the site explicitly states an ' +
    "offer or discount, otherwise empty string). If the text does not " +
    "support a field, use an empty string or empty array for it.";
  const user =
    "Script-extracted fields (JSON):\n" +
    JSON.stringify(extracted).slice(0, 3000) +
    "\n\nWebsite text:\n" +
    pageText.slice(0, AI_MAX_INPUT_CHARS);

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), AI_TIMEOUT_MS);
  try {
    const res = await fetch(AI_ENDPOINT, {
      method: "POST",
      signal: controller.signal,
      headers: {
        "content-type": "application/json",
        authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({
        model: AI_MODEL,
        temperature: 0.2,
        max_tokens: 900,
        messages: [
          { role: "system", content: system },
          { role: "user", content: user },
        ],
      }),
    });
    if (!res.ok) return { fields: extracted, status: "script-only-error" };
    const data = (await res.json()) as {
      choices?: { message?: { content?: string } }[];
    };
    const content =
      data.choices && data.choices[0] && data.choices[0].message
        ? data.choices[0].message.content || ""
        : "";
    const parsed = parseAiJson(content);
    if (!parsed) return { fields: extracted, status: "script-only-error" };

    const merged: ExtractedListing = { ...extracted };
    const description = asString(parsed["description"]).slice(0, 300);
    if (description) merged.description = description;
    const aboutLong = asString(parsed["aboutLong"]).slice(0, 4000);
    if (aboutLong) merged.aboutLong = aboutLong;
    const rawOfferings = parsed["offerings"];
    const offerings = (Array.isArray(rawOfferings) ? rawOfferings : [])
      .map((o) => asString(o))
      .filter((o) => o.length >= 3 && o.length <= 70)
      .slice(0, 8);
    if (offerings.length) merged.offerings = offerings.join("\n");
    const category = asString(parsed["category"]);
    if (
      PARTNER_CATEGORIES.some(
        (c) => c.slug === category && c.slug !== "from-the-gist"
      )
    ) {
      merged.category = category;
    }
    // Accept an AI-found offer only when the site text itself carries
    // offer language, so a hallucinated deal cannot slip through.
    const currentOffer = asString(parsed["currentOffer"]).slice(0, 200);
    if (
      currentOffer &&
      /(\d+%\s*off|mention this|special offer|limited[- ]time|discount|free [a-z]+ with)/i.test(
        pageText
      )
    ) {
      merged.currentOffer = currentOffer;
    }
    return { fields: merged, status: "ai" };
  } catch {
    return { fields: extracted, status: "script-only-error" };
  } finally {
    clearTimeout(timer);
  }
}

const MAX_PAGES = 4;
const MAX_BYTES = 1500000;
const FETCH_TIMEOUT_MS = 8000;
const USER_AGENT =
  "Mozilla/5.0 (compatible; TheGistDirectoryAutofill/1.0; +https://thegistdecatur.com)";

function isPrivateIp(ip: string): boolean {
  const v4 = ip.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
  if (v4) {
    const a = Number(v4[1]);
    const b = Number(v4[2]);
    if (a === 0 || a === 10 || a === 127) return true;
    if (a === 169 && b === 254) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 192 && b === 168) return true;
    if (a === 100 && b >= 64 && b <= 127) return true;
    if (a === 198 && (b === 18 || b === 19)) return true;
    if (a >= 224) return true;
    if (a === 192 && b === 0) return true;
    if (a === 198 && b === 51) return true;
    if (a === 203 && b === 0) return true;
    return false;
  }
  const lower = ip.toLowerCase();
  if (lower === "::1" || lower === "::") return true;
  if (lower.indexOf("fe8") === 0 || lower.indexOf("fe9") === 0) return true;
  if (lower.indexOf("fea") === 0 || lower.indexOf("feb") === 0) return true;
  if (lower.indexOf("fc") === 0 || lower.indexOf("fd") === 0) return true;
  const mapped = lower.match(/::ffff:(\d+\.\d+\.\d+\.\d+)$/);
  if (mapped) return isPrivateIp(mapped[1]);
  return false;
}

// SSRF guard: public http/https only, no credentials, hostname must
// resolve exclusively to public addresses. Re-checked on redirects.
async function assertPublicUrl(url: URL): Promise<void> {
  if (url.protocol !== "http:" && url.protocol !== "https:") {
    throw new Error("Only http and https websites can be used.");
  }
  if (url.username || url.password) {
    throw new Error("That website link is not allowed.");
  }
  const host = url.hostname.toLowerCase();
  if (
    host === "localhost" ||
    host.slice(-6) === ".local" ||
    host.slice(-9) === ".internal" ||
    host.indexOf(".") < 0
  ) {
    throw new Error("That website link is not allowed.");
  }
  if (/^\d+\.\d+\.\d+\.\d+$/.test(host) || host.indexOf(":") >= 0) {
    if (isPrivateIp(host.replace(/^\[|\]$/g, ""))) {
      throw new Error("That website link is not allowed.");
    }
    return;
  }
  const records = await lookup(host, { all: true });
  if (!records.length || records.some((r) => isPrivateIp(r.address))) {
    throw new Error("That website link is not allowed.");
  }
}

async function fetchPage(
  start: URL,
  opts?: { hostSuffix?: string; userAgent?: string; allowJson?: boolean }
): Promise<{ url: URL; html: string }> {
  let url = start;
  for (let hop = 0; hop <= 3; hop++) {
    await assertPublicUrl(url);
    if (opts && opts.hostSuffix) {
      const h = url.hostname.toLowerCase();
      if (h !== opts.hostSuffix && h.slice(-(opts.hostSuffix.length + 1)) !== "." + opts.hostSuffix) {
        throw new Error("That link is not allowed.");
      }
    }
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);
    try {
      const res = await fetch(url.toString(), {
        redirect: "manual",
        signal: controller.signal,
        headers: { "user-agent": (opts && opts.userAgent) || USER_AGENT, accept: "text/html,*/*" },
      });
      if (res.status >= 300 && res.status < 400) {
        const loc = res.headers.get("location");
        if (!loc) throw new Error("The website redirected without a destination.");
        url = new URL(loc, url);
        continue;
      }
      if (!res.ok) throw new Error(`The website returned ${res.status}.`);
      const type = res.headers.get("content-type") || "";
      if (type && type.indexOf("html") < 0 && type.indexOf("text") < 0 && !(opts && opts.allowJson && type.indexOf("json") >= 0)) {
        throw new Error("That link is not a web page we can read.");
      }
      const reader = res.body ? res.body.getReader() : null;
      if (!reader) return { url, html: await res.text() };
      const chunks: Uint8Array[] = [];
      let total = 0;
      for (;;) {
        const part = await reader.read();
        if (part.done) break;
        total += part.value.length;
        if (total > MAX_BYTES) {
          await reader.cancel();
          break;
        }
        chunks.push(part.value);
      }
      const buf = Buffer.concat(chunks.map((c) => Buffer.from(c)));
      return { url, html: buf.toString("utf-8") };
    } finally {
      clearTimeout(timer);
    }
  }
  throw new Error("The website redirected too many times.");
}

function decodeEntities(s: string): string {
  return s
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#0?39;|&apos;/g, "'")
    .replace(/&nbsp;/g, " ")
    .replace(/&#(\d+);/g, (_m, n) => String.fromCharCode(Number(n)));
}

function stripTags(html: string): string {
  return decodeEntities(
    html
      .replace(/<script[\s\S]*?<\/script>/gi, " ")
      .replace(/<style[\s\S]*?<\/style>/gi, " ")
      .replace(/<br\s*\/?>/gi, "\n")
      .replace(/<\/(p|div|li|h[1-6]|tr|section|article)>/gi, "\n")
      .replace(/<[^>]+>/g, " ")
  )
    .split("\n")
    .map((l) => l.replace(/\s+/g, " ").trim())
    .filter(Boolean)
    .join("\n");
}

function metaContent(html: string, key: string): string {
  const re = new RegExp(
    `<meta[^>]+(?:property|name)=["']${key}["'][^>]*>`,
    "i"
  );
  const tag = html.match(re);
  if (!tag) return "";
  const content = tag[0].match(/content=["']([^"']*)["']/i);
  return content ? decodeEntities(content[1]).trim() : "";
}

function jsonLdObjects(html: string): Record<string, unknown>[] {
  const out: Record<string, unknown>[] = [];
  const re = /<script[^>]+type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi;
  let m: RegExpExecArray | null;
  while ((m = re.exec(html))) {
    try {
      const parsed = JSON.parse(m[1].trim());
      const items = Array.isArray(parsed) ? parsed : [parsed];
      for (const item of items) {
        if (item && typeof item === "object") {
          out.push(item as Record<string, unknown>);
          const graph = (item as Record<string, unknown>)["@graph"];
          if (Array.isArray(graph)) {
            for (const g of graph) {
              if (g && typeof g === "object") out.push(g as Record<string, unknown>);
            }
          }
        }
      }
    } catch {
      // Ignore malformed structured data.
    }
  }
  return out;
}

function asString(v: unknown): string {
  return typeof v === "string" ? decodeEntities(v).trim() : "";
}

function formatTime(t: string): string {
  const m = t.match(/^(\d{1,2}):(\d{2})/);
  if (!m) return t;
  let h = Number(m[1]);
  const suffix = h >= 12 ? "PM" : "AM";
  h = h % 12 === 0 ? 12 : h % 12;
  return `${h}:${m[2]} ${suffix}`;
}

const DAY_ORDER = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];

function hoursFromJsonLd(obj: Record<string, unknown>): string {
  const spec = obj["openingHoursSpecification"];
  if (Array.isArray(spec)) {
    const lines: string[] = [];
    for (const entry of spec) {
      if (!entry || typeof entry !== "object") continue;
      const e = entry as Record<string, unknown>;
      const daysRaw = e["dayOfWeek"];
      const days = (Array.isArray(daysRaw) ? daysRaw : [daysRaw])
        .map((d) => asString(d).split("/").pop() || "")
        .filter((d) => DAY_ORDER.indexOf(d) >= 0);
      const opens = asString(e["opens"]);
      const closes = asString(e["closes"]);
      if (days.length && opens && closes) {
        lines.push(`${days.join(", ")}: ${formatTime(opens)} - ${formatTime(closes)}`);
      }
    }
    if (lines.length) return lines.join("\n");
  }
  const plain = obj["openingHours"];
  if (Array.isArray(plain)) return plain.map(asString).filter(Boolean).join("\n");
  return asString(plain);
}

function addressFromJsonLd(obj: Record<string, unknown>): string {
  const addr = obj["address"];
  if (typeof addr === "string") return asString(addr);
  if (addr && typeof addr === "object") {
    const a = addr as Record<string, unknown>;
    const cityState = [asString(a["addressLocality"]), asString(a["addressRegion"])]
      .filter(Boolean)
      .join(", ");
    return [asString(a["streetAddress"]), cityState, asString(a["postalCode"])]
      .filter(Boolean)
      .join(cityState ? " " : ", ")
      .replace(/, ([A-Z]{2}) /, ", $1 ");
  }
  return "";
}

function offeringsFromJsonLd(obj: Record<string, unknown>): string[] {
  const out: string[] = [];
  const collect = (v: unknown) => {
    if (!v || out.length >= 8) return;
    if (Array.isArray(v)) {
      v.forEach(collect);
      return;
    }
    if (typeof v === "object") {
      const o = v as Record<string, unknown>;
      const name = asString(o["name"]);
      if (name && name.length <= 80 && out.indexOf(name) < 0) out.push(name);
      collect(o["itemListElement"]);
      collect(o["itemOffered"]);
    }
  };
  collect(obj["makesOffer"]);
  collect(obj["hasOfferCatalog"]);
  return out;
}

const CATEGORY_KEYWORDS: { slug: string; words: string[] }[] = [
  { slug: "food-drink", words: ["restaurant", "bakery", "cafe", "coffee", "pizza", "brewery", "bar and grill", "diner", "catering"] },
  { slug: "health-wellness", words: ["dental", "dentist", "clinic", "chiropractic", "massage", "salon", "spa", "fitness", "gym", "yoga", "pharmacy"] },
  { slug: "home-services", words: ["hvac", "plumbing", "roofing", "electric", "landscaping", "remodeling", "heating", "cooling", "cleaning service", "pest control"] },
  { slug: "shopping-retail", words: ["shop", "store", "boutique", "retail", "gift shop", "florist"] },
  { slug: "entertainment-recreation", words: ["bowling", "theater", "theatre", "arcade", "golf", "recreation"] },
  { slug: "events-venues", words: ["venue", "banquet", "wedding", "event center"] },
  { slug: "farms-agriculture", words: ["farm", "greenhouse", "nursery", "orchard"] },
  { slug: "nonprofits-community", words: ["nonprofit", "non-profit", "501(c)", "charity", "foundation"] },
  { slug: "professional-services", words: ["law firm", "attorney", "accounting", "insurance", "real estate", "marketing", "consulting"] },
];

function suggestCategory(text: string, schemaType: string): string {
  const hay = `${schemaType} ${text}`.toLowerCase();
  let best = "";
  let bestScore = 0;
  for (const c of CATEGORY_KEYWORDS) {
    let score = 0;
    for (const w of c.words) if (hay.indexOf(w) >= 0) score++;
    if (score > bestScore) {
      bestScore = score;
      best = c.slug;
    }
  }
  return bestScore > 0 ? best : "";
}

function discoverSubpages(html: string, base: URL): URL[] {
  const wanted = ["about", "contact", "services", "menu", "hours", "visit"];
  const found: { url: URL; rank: number }[] = [];
  const re = /<a[^>]+href=["']([^"'#]+)["'][^>]*>/gi;
  let m: RegExpExecArray | null;
  while ((m = re.exec(html))) {
    try {
      const u = new URL(decodeEntities(m[1]), base);
      if (u.origin !== base.origin) continue;
      const path = u.pathname.toLowerCase();
      for (let i = 0; i < wanted.length; i++) {
        if (path.indexOf(wanted[i]) >= 0 && path !== base.pathname.toLowerCase()) {
          if (!found.some((f) => f.url.pathname === u.pathname)) {
            found.push({ url: u, rank: i });
          }
          break;
        }
      }
    } catch {
      // Skip unparseable links.
    }
  }
  found.sort((a, b) => a.rank - b.rank);
  return found.slice(0, MAX_PAGES - 1).map((f) => f.url);
}

// --- Logo discovery -------------------------------------------------
// Priority: JSON-LD Organization logo, header/nav logo image,
// apple-touch-icon, web manifest icons, favicon. If the website
// yields nothing (or only a tiny favicon), fall back to the public
// Facebook page profile picture (og:image). No Facebook credentials
// are used; a blocked fetch just means no logo candidate.

type LogoCandidate = { url: string; tier: number; size: number };

function tagAttr(tag: string, name: string): string {
  const m = tag.match(new RegExp(name + "\\s*=\\s*[\"']([^\"']*)[\"']", "i"));
  return m ? decodeEntities(m[1]).trim() : "";
}

function sizeHint(text: string): number {
  let best = 0;
  const re = /(\d{2,4})\s*x\s*(\d{2,4})/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(text))) {
    best = Math.max(best, Number(m[1]), Number(m[2]));
  }
  return best;
}

function usableImageUrl(raw: string, base: URL): string {
  if (!raw || /^data:/i.test(raw)) return "";
  if (/pixel|spacer|tracking|1x1|blank\.|transparent\./i.test(raw)) return "";
  try {
    const u = new URL(raw, base);
    if (u.protocol !== "http:" && u.protocol !== "https:") return "";
    return u.toString();
  } catch {
    return "";
  }
}

function candidateScore(c: LogoCandidate): number {
  // Lower is better: tier first, then prefer known >=128px (or SVG,
  // recorded as 512), then unknown size, then known small.
  const sizeRank = c.size >= 128 ? 0 : c.size === 0 ? 1 : 2;
  return c.tier * 10 + sizeRank - Math.min(c.size, 1024) / 100000;
}

function pickLogo(candidates: LogoCandidate[]): LogoCandidate | null {
  const usable = candidates.filter((c) => c.url);
  if (!usable.length) return null;
  usable.sort((a, b) => candidateScore(a) - candidateScore(b));
  return usable[0];
}

function srcsetBest(srcset: string): { url: string; size: number } {
  let best = { url: "", size: 0 };
  for (const part of srcset.split(",")) {
    const bits = part.trim().split(/\s+/);
    if (!bits[0]) continue;
    const w = bits[1] ? parseInt(bits[1], 10) : 0;
    const size = isNaN(w) ? 0 : w;
    if (!best.url || size > best.size) best = { url: bits[0], size };
  }
  return best;
}

async function websiteLogoCandidates(
  home: { url: URL; html: string },
  objects: Record<string, unknown>[]
): Promise<LogoCandidate[]> {
  const out: LogoCandidate[] = [];
  const html = home.html;
  const base = home.url;
  const add = (raw: string, tier: number, size: number) => {
    const url = usableImageUrl(raw, base);
    if (!url) return;
    const ext = url.split("?")[0].toLowerCase();
    const hinted = size || sizeHint(url);
    out.push({
      url,
      tier,
      size: ext.slice(-4) === ".svg" ? Math.max(hinted, 512) : hinted,
    });
  };

  // 1. JSON-LD logo (Organization/LocalBusiness/publisher).
  for (const obj of objects) {
    const holders: Record<string, unknown>[] = [obj];
    const pub = obj["publisher"];
    if (pub && typeof pub === "object") holders.push(pub as Record<string, unknown>);
    for (const h of holders) {
      const logo = h["logo"];
      if (typeof logo === "string") add(logo, 1, 0);
      else if (logo && typeof logo === "object") {
        const l = logo as Record<string, unknown>;
        add(asString(l["url"]) || asString(l["contentUrl"]), 1, Number(l["width"]) || 0);
      }
    }
  }

  // 2. Header/nav logo image, then any logo-ish img on the page.
  const headerHtml = (html.match(/<header[\s\S]*?<\/header>/i) || [""])[0] +
    (html.match(/<nav[\s\S]*?<\/nav>/i) || [""])[0];
  const scanImgs = (chunk: string, tier: number) => {
    const re = /<img[^>]*>/gi;
    let m: RegExpExecArray | null;
    while ((m = re.exec(chunk))) {
      const tag = m[0];
      const marker = [
        tagAttr(tag, "alt"),
        tagAttr(tag, "class"),
        tagAttr(tag, "id"),
        tagAttr(tag, "src"),
      ].join(" ");
      if (!/logo/i.test(marker)) continue;
      if (/facebook|instagram|twitter|youtube|tiktok|linkedin/i.test(marker)) continue;
      const fromSrcset = srcsetBest(tagAttr(tag, "srcset"));
      const width = parseInt(tagAttr(tag, "width"), 10) || 0;
      add(fromSrcset.url || tagAttr(tag, "src"), tier, Math.max(fromSrcset.size, width));
    }
  };
  scanImgs(headerHtml, 2);
  scanImgs(html, 3);

  // 3-5. Icon links: apple-touch-icon, then favicon (rel=icon).
  const linkRe = /<link[^>]*>/gi;
  let lm: RegExpExecArray | null;
  let manifestHref = "";
  while ((lm = linkRe.exec(html))) {
    const tag = lm[0];
    const rel = tagAttr(tag, "rel").toLowerCase();
    const href = tagAttr(tag, "href");
    if (!href) continue;
    const size = sizeHint(tagAttr(tag, "sizes"));
    if (rel.indexOf("apple-touch-icon") >= 0) add(href, 4, size || 180);
    else if (rel.indexOf("manifest") >= 0) manifestHref = href;
    else if (rel.indexOf("icon") >= 0) add(href, 6, size);
  }

  // 4. Web manifest icons (largest first via size scoring).
  if (manifestHref) {
    try {
      const manifestUrl = new URL(manifestHref, base);
      const res = await fetchPage(manifestUrl, { allowJson: true });
      const manifest = JSON.parse(res.html) as { icons?: unknown };
      const icons = Array.isArray(manifest.icons) ? manifest.icons : [];
      for (const icon of icons) {
        if (!icon || typeof icon !== "object") continue;
        const i = icon as Record<string, unknown>;
        const purpose = asString(i["purpose"]);
        if (purpose && purpose.indexOf("maskable") >= 0 && purpose.indexOf("any") < 0) continue;
        const src = asString(i["src"]);
        if (src) {
          const url = usableImageUrl(new URL(src, res.url).toString(), base);
          if (url) out.push({ url, tier: 5, size: sizeHint(asString(i["sizes"])) });
        }
      }
    } catch {
      // A broken manifest should not sink the fill.
    }
  }
  return out;
}

// Public Facebook page profile picture, no credentials. Primary
// route is graph.facebook.com/<page>/picture, which redirects to
// the current profile picture; we return the graph URL itself (not
// the signed CDN target, which expires), so the logo stays fresh.
// og:image on the public page is the backup. Host-locked to
// facebook.com, same SSRF guards. Facebook blocks many bots; any
// failure returns "" and the fill continues.
async function facebookProfilePicture(facebookUrl: string): Promise<string> {
  let url: URL;
  try {
    url = new URL(/^https?:\/\//i.test(facebookUrl) ? facebookUrl : `https://${facebookUrl}`);
  } catch {
    return "";
  }
  const host = url.hostname.toLowerCase();
  if (host !== "facebook.com" && host.slice(-13) !== ".facebook.com") return "";
  if (/^\/(sharer|share|dialog|login|plugins)\b/i.test(url.pathname)) return "";

  const segments = url.pathname.split("/").filter(Boolean);
  let pageId = "";
  if (segments[0] === "profile.php") pageId = url.searchParams.get("id") || "";
  else if (segments[0] === "people" && segments.length >= 3) pageId = segments[2];
  else if (segments.length && segments[0] !== "pages") pageId = segments[0];
  else if (segments[0] === "pages" && segments.length >= 3) pageId = segments[2];

  if (pageId && /^[A-Za-z0-9._-]+$/.test(pageId)) {
    const graphUrl = `https://graph.facebook.com/${pageId}/picture?width=512&height=512`;
    try {
      await assertPublicUrl(new URL(graphUrl));
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);
      try {
        const res = await fetch(graphUrl, {
          method: "HEAD",
          redirect: "manual",
          signal: controller.signal,
          headers: { "user-agent": USER_AGENT },
        });
        const type = res.headers.get("content-type") || "";
        const loc = res.headers.get("location") || "";
        if (
          (res.status === 200 && type.indexOf("image") >= 0) ||
          (res.status >= 300 && res.status < 400 && /fbcdn\.net/i.test(loc))
        ) {
          return graphUrl;
        }
      } finally {
        clearTimeout(timer);
      }
    } catch {
      // Fall through to og:image.
    }
  }

  try {
    const page = await fetchPage(url, {
      hostSuffix: "facebook.com",
      userAgent:
        "Mozilla/5.0 (compatible; facebookexternalhit/1.1; +http://www.facebook.com/externalhit_uatext.php)",
    });
    const og =
      metaContent(page.html, "og:image") || metaContent(page.html, "twitter:image");
    if (!og) return "";
    const img = new URL(decodeEntities(og), page.url);
    if (img.protocol !== "https:" && img.protocol !== "http:") return "";
    // Facebook serves a generic logo og:image for blocked/login pages.
    if (/facebook\.com\/images\/|static\.xx\.fbcdn\.net\/rsrc\.php/i.test(img.toString())) {
      return "";
    }
    return img.toString();
  } catch {
    return "";
  }
}

export async function extractListingFromWebsite(
  rawUrl: string,
  opts?: { facebookUrl?: string }
): Promise<{
  fields: ExtractedListing;
  sources: string[];
  aiUsed: boolean;
  aiStatus: AiStatus;
}> {
  let start: URL;
  try {
    start = new URL(/^https?:\/\//i.test(rawUrl) ? rawUrl : `https://${rawUrl}`);
  } catch {
    throw new Error("Enter a valid website, like yourbusiness.com.");
  }
  const home = await fetchPage(start);
  const pages = [home];
  for (const sub of discoverSubpages(home.html, home.url)) {
    try {
      pages.push(await fetchPage(sub));
    } catch {
      // A dead subpage should not sink the whole fill.
    }
  }

  const fields: ExtractedListing = { ctaUrl: home.url.toString() };
  const allHtml = pages.map((p) => p.html).join("\n");
  const allText = pages.map((p) => stripTags(p.html)).join("\n");
  const objects: Record<string, unknown>[] = [];
  for (const p of pages) objects.push.apply(objects, jsonLdObjects(p.html));
  const biz =
    objects.filter((o) => {
      const t = asString(o["@type"]).toLowerCase();
      return t && t !== "website" && t !== "webpage" && t !== "breadcrumblist";
    })[0] || objects[0] || {};

  fields.businessName =
    asString(biz["name"]) || metaContent(home.html, "og:site_name") || undefined;
  const metaDesc =
    metaContent(home.html, "description") || metaContent(home.html, "og:description");
  const schemaDesc = asString(biz["description"]);
  const paragraphs = allText
    .split("\n")
    .filter((l) => l.length >= 80 && l.length <= 900)
    .filter((l) => !/copyright|privacy policy|terms of/i.test(l));
  const short = (schemaDesc || metaDesc || paragraphs[0] || "").slice(0, 300);
  if (short) fields.description = short;
  const longParts: string[] = [];
  if (schemaDesc && schemaDesc.length > 80) longParts.push(schemaDesc);
  for (const p of paragraphs) {
    if (longParts.join(" ").length >= 1400) break;
    if (longParts.indexOf(p) < 0) longParts.push(p);
    if (longParts.length >= 3) break;
  }
  if (longParts.length) fields.aboutLong = longParts.join("\n\n").slice(0, 4000);

  fields.publicPhone = asString(biz["telephone"]) || undefined;
  if (!fields.publicPhone) {
    const phone = allText.match(/(?:\+?1[\s.-]?)?\(?\d{3}\)?[\s.-]\d{3}[\s.-]\d{4}/);
    if (phone) fields.publicPhone = phone[0].trim();
  }
  fields.address = addressFromJsonLd(biz) || undefined;
  if (!fields.address) {
    const addr = allText.match(
      /\d{1,6}\s+[A-Za-z0-9 .'-]+(?:Street|St|Avenue|Ave|Road|Rd|Drive|Dr|Boulevard|Blvd|Lane|Ln|Court|Ct|Highway|Hwy|Parkway|Pkwy|Place|Pl)\.?(?:\s*(?:Suite|Ste|#)\s*\w+)?,?\s+[A-Za-z .'-]+,\s*[A-Z]{2}\s+\d{5}/
    );
    if (addr) fields.address = addr[0].replace(/\s+/g, " ").trim();
  }
  fields.hours = hoursFromJsonLd(biz) || undefined;
  if (!fields.hours) {
    const lines = allText.split("\n").filter((l) =>
      /^(mon|tue|wed|thu|fri|sat|sun)/i.test(l) &&
      /(\d{1,2}(:\d{2})?\s*(am|pm)|closed)/i.test(l) &&
      l.length <= 80
    );
    const unique: string[] = [];
    for (const l of lines) if (unique.indexOf(l) < 0) unique.push(l);
    if (unique.length) fields.hours = unique.slice(0, 7).join("\n");
  }

  const social = (domain: string): string => {
    const sameAs = biz["sameAs"];
    const list = Array.isArray(sameAs) ? sameAs.map(asString) : [asString(sameAs)];
    const fromSchema = list.filter((u) => u.indexOf(domain) >= 0)[0];
    if (fromSchema) return fromSchema;
    const re = new RegExp(`href=["'](https?://(?:www\\.)?${domain}/[^"']+)["']`, "i");
    const m = allHtml.match(re);
    return m ? decodeEntities(m[1]) : "";
  };
  fields.facebookUrl = social("facebook.com") || undefined;
  fields.instagramUrl = social("instagram.com") || undefined;

  let offerings = offeringsFromJsonLd(biz);
  if (!offerings.length) {
    const servicePage = pages.filter((p) =>
      /services|menu/i.test(p.url.pathname)
    )[0];
    if (servicePage) {
      const items: string[] = [];
      const re = /<(?:li|h[23])[^>]*>([\s\S]*?)<\/(?:li|h[23])>/gi;
      let m: RegExpExecArray | null;
      while ((m = re.exec(servicePage.html)) && items.length < 8) {
        const text = stripTags(m[1]).replace(/\n/g, " ").trim();
        if (
          text.length >= 3 &&
          text.length <= 70 &&
          !/home|about|contact|privacy|copyright/i.test(text) &&
          items.indexOf(text) < 0
        ) {
          items.push(text);
        }
      }
      offerings = items;
    }
  }
  if (offerings.length) fields.offerings = offerings.join("\n");

  const badgeChecks: { slug: string; re: RegExp }[] = [
    { slug: "family-owned", re: /family[- ]owned/i },
    { slug: "woman-owned", re: /woman[- ]owned|women[- ]owned/i },
    { slug: "veteran-owned", re: /veteran[- ]owned/i },
    { slug: "locally-owned", re: /locally[- ]owned/i },
  ];
  const badges = badgeChecks.filter((b) => b.re.test(allText)).map((b) => b.slug);
  if (badges.length) fields.badges = badges.join(",");

  const offerLine = allText
    .split("\n")
    .filter((l) => l.length >= 10 && l.length <= 160)
    .filter((l) => /(\d+%\s*off|mention this|special offer|limited[- ]time offer)/i.test(l))[0];
  if (offerLine) fields.currentOffer = offerLine;

  const ogImage = metaContent(home.html, "og:image");
  if (ogImage) {
    try {
      fields.coverUrl = new URL(ogImage, home.url).toString();
    } catch {
      // Ignore bad image URLs.
    }
  }
  const logoCandidate = pickLogo(await websiteLogoCandidates(home, objects));
  // Facebook profile picture beats nothing, a bare favicon, or a
  // known-tiny icon; a real website logo always wins.
  const weakWebsiteLogo =
    !logoCandidate || logoCandidate.tier >= 6 ||
    (logoCandidate.size > 0 && logoCandidate.size < 128);
  let facebookLogo = "";
  if (weakWebsiteLogo) {
    const fbUrl = (opts && opts.facebookUrl) || fields.facebookUrl || "";
    if (fbUrl) facebookLogo = await facebookProfilePicture(fbUrl);
  }
  if (facebookLogo) {
    fields.logoUrl = facebookLogo;
    fields.logoSource = "facebook";
  } else if (logoCandidate) {
    fields.logoUrl = logoCandidate.url;
    fields.logoSource = "website";
  }

  fields.category =
    suggestCategory(allText.slice(0, 6000), asString(biz["@type"])) || undefined;

  // Drop empty values so the portal only fills what was found.
  const clean: ExtractedListing = {};
  (Object.keys(fields) as (keyof ExtractedListing)[]).forEach((k) => {
    const v = fields[k];
    if (typeof v === "string" && v.trim()) (clean as Record<string, string>)[k] = v.trim();
  });

  const enhanced = await aiEnhancer(clean, allText);
  return {
    fields: enhanced.fields,
    sources: pages.map((p) => p.url.toString()),
    aiUsed: enhanced.status === "ai",
    aiStatus: enhanced.status,
  };
}
