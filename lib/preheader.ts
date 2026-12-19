// Deliberate email preheader (Chad, Dec 18, 2026).
//
// Before this, compose had no preheader at all: inbox preview text was
// whatever body text came first in the rendered HTML. Now Chad can
// write the preview line on purpose in the compose tab, or click the
// AI button to draft one from the selected articles and edit it.
//
// Empty preheader renders nothing extra, so existing templates and
// sends behave exactly as before.

export const PREHEADER_MAX_CHARS = 200;

export function normalizePreheader(value: unknown): string {
  if (typeof value !== "string") return "";
  return value.replace(/\s+/g, " ").trim().slice(0, PREHEADER_MAX_CHARS);
}

function escapeHtml(s: string): string {
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

// Standard hidden preheader: invisible in the opened email, picked up
// by inbox clients as preview text. The padding run of zero-width
// joiners plus non-breaking spaces stops body copy leaking into the
// preview after a short preheader.
export function preheaderHtml(value: unknown): string {
  const text = normalizePreheader(value);
  if (!text) return "";
  const padding = "&zwnj;&nbsp;".repeat(60);
  return (
    `<div style="display:none;font-size:1px;line-height:1px;max-height:0;` +
    `max-width:0;opacity:0;overflow:hidden;mso-hide:all;">` +
    `${escapeHtml(text)}${padding}</div>`
  );
}

// --- AI draft -----------------------------------------------------------
// Reuses the Qwen route Chad approved Dec 9, 2026 for directory
// auto-fill: alibaba/qwen4-35b-a3b via Vercel AI Gateway on free
// credit ($0.06/$0.36 per million input/output tokens). One call here
// is a few hundred tokens, a fraction of a cent. No new vendor.

const AI_MODEL = "alibaba/qwen4-35b-a3b";
const AI_ENDPOINT = "https://ai-gateway.vercel.sh/v1/chat/completions";
const AI_TIMEOUT_MS = 20000;

export interface PreheaderArticle {
  title: string;
  description?: string | null;
}

export function buildPreheaderPrompt(
  articles: PreheaderArticle[],
  cityName: string
): { system: string; user: string } {
  const system =
    `You write the email preheader (inbox preview line) for The Gist ${cityName}, ` +
    "a friendly local newsletter. Reply with ONE sentence only, under 100 " +
    "characters, no quotes, no markdown. Tease two or three of the stories " +
    "provided so a neighbor wants to open the email. Warm local voice. " +
    "Never use em dashes or en dashes. Use only facts in the titles and " +
    "descriptions provided; never invent names, dates, places, or numbers.";
  const user =
    "Stories in today's issue:\n" +
    articles
      .slice(0, 8)
      .map(
        (a, i) =>
          `${i + 1}. ${a.title}` +
          (a.description ? ` - ${String(a.description).slice(0, 200)}` : "")
      )
      .join("\n");
  return { system, user };
}

// Clean a model reply into a single editable sentence: strip quotes
// and markdown, collapse whitespace, drop dash characters Chad bans,
// cap length at a word boundary.
export function cleanAiPreheader(raw: string): string {
  let s = String(raw || "")
    .replace(/```[a-z]*|```/g, "")
    .replace(/\s+/g, " ")
    .trim()
    .replace(/^["'“”]+|["'“”]+$/g, "")
    .replace(/[—–]/g, ",")
    .replace(/\s+,/g, ",")
    .trim();
  if (s.length > 110) {
    const cut = s.slice(0, 110);
    const lastSpace = cut.lastIndexOf(" ");
    s = (lastSpace > 60 ? cut.slice(0, lastSpace) : cut).replace(/[,;:]$/, "") + "…";
  }
  return normalizePreheader(s);
}

export type FetchLike = (
  url: string,
  init: Record<string, unknown>
) => Promise<{
  ok: boolean;
  status?: number;
  json: () => Promise<unknown>;
  text?: () => Promise<string>;
}>;

export async function generatePreheader(
  articles: PreheaderArticle[],
  cityName: string,
  deps: { fetchImpl?: FetchLike; token?: string } = {}
): Promise<{ preheader: string } | { error: string }> {
  if (!articles.length) {
    return { error: "Select at least one article first, then I can draft a preheader from it." };
  }
  const token =
    deps.token !== undefined
      ? deps.token
      : process.env.AI_GATEWAY_API_KEY || process.env.VERCEL_OIDC_TOKEN || "";
  if (!token) {
    return { error: "AI is not configured on this deployment, so write the preheader by hand for now." };
  }
  const fetchImpl: FetchLike =
    deps.fetchImpl || ((url, init) => fetch(url, init as RequestInit));
  const { system, user } = buildPreheaderPrompt(articles, cityName);
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), AI_TIMEOUT_MS);
  try {
    const res = await fetchImpl(AI_ENDPOINT, {
      method: "POST",
      signal: controller.signal,
      headers: {
        "content-type": "application/json",
        authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({
        model: AI_MODEL,
        temperature: 0.7,
        // Qwen 4 reasons by default and reasoning tokens count against
        // max_tokens. The original 80-token cap could be spent entirely
        // on reasoning, returning empty content (Chad hit this Dec 18,
        // 2026, first live click). 1000 leaves room for reasoning plus
        // the sentence; worst case cost is still well under a tenth of
        // a cent at $0.36 per million output tokens.
        max_tokens: 1000,
        include_reasoning: false,
        messages: [
          { role: "system", content: system },
          { role: "user", content: user },
        ],
      }),
    });
    if (!res.ok) {
      const detail = res.text ? (await res.text().catch(() => "")).slice(0, 300) : "";
      console.error(
        `[preheader-ai] gateway error status=${res.status ?? "unknown"} body=${detail}`
      );
      return {
        error: `The AI draft failed (gateway ${res.status ?? "error"}). Try again, or write the preheader by hand.`,
      };
    }
    const data = (await res.json()) as {
      choices?: { message?: { content?: string }; finish_reason?: string }[];
    };
    const content =
      data.choices && data.choices[0] && data.choices[0].message
        ? data.choices[0].message.content || ""
        : "";
    const preheader = cleanAiPreheader(content);
    if (!preheader) {
      console.error(
        `[preheader-ai] empty content finish=${data.choices?.[0]?.finish_reason ?? "unknown"}`
      );
      return { error: "The AI came back empty. Try again, or write it by hand." };
    }
    return { preheader };
  } catch (err) {
    console.error("[preheader-ai] request failed", err);
    return { error: "The AI draft timed out. Try again, or write the preheader by hand." };
  } finally {
    clearTimeout(timer);
  }
}
