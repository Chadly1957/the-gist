// AI autowrite for the compose tab (Chad, Dec 22, 2026).
//
// Two drafts, both fill-in-the-field only, never auto-send:
// 1. Intro blurb: Chad jots a general idea, AI rewrites it into his
//    opening layout: "Good morning, <City>!" then 1 to 3 sentences,
//    then a short outro line. Empty field plus selected articles
//    drafts from the articles instead.
// 2. Email subject: each button press targets the next selected
//    article in list order (top first, then down, wrapping), Chad
//    Dec 28, 2026, so reused articles do not hog every option. The
//    model writes about that one story only, in the style of Chad's
//    real past subject lines, one emoji first, short playful phrase.
//
// Model: Qwen alibaba/qwen4-35b-a3b via Vercel AI Gateway, the same
// route Chad approved Dec 9, 2026 for directory auto-fill and that
// the preheader AI (lib/preheader.ts) already uses. No new vendor.

const AI_MODEL = "alibaba/qwen4-35b-a3b";
const AI_ENDPOINT = "https://ai-gateway.vercel.sh/v1/chat/completions";
const AI_TIMEOUT_MS = 20000;

export interface ComposeArticle {
  title: string;
  description?: string | null;
}

// "The Gist Decatur" -> "Decatur", "The Gist Coles County" ->
// "Coles County". Future cities get their greeting for free.
export function cityDisplayName(workspaceName: string): string {
  const name = String(workspaceName || "").trim();
  const stripped = name.replace(/^the gist\s+/i, "").trim();
  return stripped || name || "neighbors";
}

// Real subject lines Chad sent, pulled from NewsletterSend Dec 22,
// 2026. Style: one emoji, then a short playful Title Case phrase,
// usually 2 to 6 words, no city name, no date, rarely punctuation
// beyond a question mark. City lists first, generic fallback mixes
// both so a future city still gets the voice.
const DECATUR_SUBJECTS = [
  "🎅 Santa is in Town, But Not For Long",
  "🧯 Battle of the Guns & Hose",
  "🛍️ A One Stop Christmas",
  "🍪 Cookies & Carols at Millikin",
  "🐻 Bears? You Mean the Staleys?",
  "🍣 Should We Get Sushi?",
  "⚡ Pikachu Overtakes Decatur",
  "🎩 Decatur's Hat Trick",
  "🏀 Balling at Mt Zion",
  "🌿 Time to Get Holistic in Mt Zion",
];
const EFFINGHAM_SUBJECTS = [
  "🎁 Wrap Em Up",
  "🛴 Scoot, Scoot, Zoom",
  "👁️ Gimme Those Forensics",
  "🏆 Teen of the Year",
  "☀️ Solar in Sigel",
  "🎄 Golf Cart Light Rides, Count Me In",
  "🎩 New Mayor?",
  "💚 The Grinch Was Here",
  "🐮 A One Cow Town",
  "🎄 Small Town Christmas",
];

export function pastSubjectExamples(workspaceSlug: string): string[] {
  if (workspaceSlug === "decatur") return DECATUR_SUBJECTS;
  if (workspaceSlug === "effingham") return EFFINGHAM_SUBJECTS;
  return DECATUR_SUBJECTS.slice(0, 5).concat(EFFINGHAM_SUBJECTS.slice(0, 5));
}

function articleLines(articles: ComposeArticle[]): string {
  return articles
    .slice(0, 8)
    .map(
      (a, i) =>
        `${i + 1}. ${a.title}` +
        (a.description ? ` - ${String(a.description).slice(0, 200)}` : "")
    )
    .join("\n");
}

// --- Intro ---------------------------------------------------------------

export function buildIntroPrompt(
  idea: string,
  articles: ComposeArticle[],
  city: string
): { system: string; user: string } {
  const system =
    `You write the opening intro for The Gist ${city}, a friendly local ` +
    "newsletter written by Chad, a real person talking to his town. " +
    "Reply in EXACTLY this layout, nothing else:\n" +
    `Good morning, ${city}!\n\n` +
    "<1 to 3 sentences>\n\n" +
    "<one short outro line, under 8 words, like: Let's get into it.>\n\n" +
    "Rules: keep Chad's idea and meaning, expand it warmly in plain " +
    "first-person voice, contractions welcome. No hype, no sales talk, " +
    "no cliches. Never use em dashes or en dashes. Never invent names, " +
    "dates, places, or numbers that are not in the idea or the stories. " +
    "No quotes around the reply, no markdown, no extra paragraphs.";
  const parts: string[] = [];
  if (idea.trim()) {
    parts.push("Chad's idea for today's intro:\n" + idea.trim().slice(0, 2000));
  } else {
    parts.push(
      "Chad left the intro blank. Draft the opening from today's stories below, " +
        "welcoming readers and teasing what is inside without summarizing everything."
    );
  }
  if (articles.length) {
    parts.push("Stories in today's issue:\n" + articleLines(articles));
  }
  return { system, user: parts.join("\n\n") };
}

function stripDashes(s: string): string {
  return s.replace(/[—–]/g, ",").replace(/\s+,/g, ",");
}

// Force the reply into Chad's layout no matter what the model did:
// greeting line for this city, blank line, 1 to 3 sentences, blank
// line, one short outro. Returns "" if there is no usable body.
export function cleanAiIntro(raw: string, city: string): string {
  const text = stripDashes(
    String(raw || "")
      .replace(/```[a-z]*|```/g, "")
      .replace(/\r\n/g, "\n")
      .trim()
      .replace(/^["'“”]+|["'“”]+$/g, "")
  );
  if (!text) return "";
  let paras = text
    .split(/\n[ \t]*\n/)
    .map((p) => p.replace(/\s+/g, " ").trim())
    .filter(Boolean);
  // Drop a model greeting paragraph; we write the real one ourselves
  // so the city is always right.
  if (paras.length && /^good (morning|afternoon|evening)\b/i.test(paras[0])) {
    paras = paras.slice(1);
  }
  if (!paras.length) return "";
  let outro = "";
  if (paras.length >= 2) {
    outro = paras[paras.length - 1];
    paras = paras.slice(0, paras.length - 1);
  }
  // Body is everything left, flattened to one paragraph, max 3 sentences.
  let body = paras.join(" ").replace(/\s+/g, " ").trim();
  const sentences = body.match(/[^.!?]+[.!?]+["')\]]*\s*/g);
  if (sentences && sentences.length > 3) {
    body = sentences.slice(0, 3).join("").trim();
  }
  if (!body) return "";
  if (body.length > 600) {
    const cut = body.slice(0, 600);
    const lastSpace = cut.lastIndexOf(" ");
    body = (lastSpace > 300 ? cut.slice(0, lastSpace) : cut).trim();
  }
  // Outro: one short line. If the model folded it into the body or
  // wrote a second paragraph instead, fall back to a plain sign-off
  // Chad can edit, so the layout he asked for always holds.
  outro = outro.replace(/\s+/g, " ").trim();
  if (!outro || outro.length > 80 || /[.!?].+[.!?]/.test(outro)) {
    outro = "Let's get into it.";
  }
  return `Good morning, ${city}!\n\n${body}\n\n${outro}`;
}

// --- Subject -------------------------------------------------------------

// Which selected article a subject press targets. Index is the
// next-to-use position in Chad's selected list order; it wraps to
// the top after the last article. Pure helpers so the cycling,
// wrap, and reset rules are unit tested without the compose UI.
export function subjectTargetIndex(nextIndex: number, count: number): number {
  if (count <= 0) return 0;
  const i = Math.floor(nextIndex) % count;
  return i < 0 ? i + count : i;
}

export function advanceSubjectIndex(nextIndex: number, count: number): number {
  if (count <= 0) return 0;
  return (subjectTargetIndex(nextIndex, count) + 1) % count;
}

// Identity of the selected set in order. Any change to which
// articles are selected, or their order, changes the key and the
// compose UI resets the cycle to the top article.
export function subjectSelectionKey(articleIds: string[]): string {
  return articleIds.join("|");
}

export function buildSubjectPrompt(
  articles: ComposeArticle[],
  city: string,
  workspaceSlug: string,
  targetIndex: number = 0
): { system: string; user: string } {
  const examples = pastSubjectExamples(workspaceSlug)
    .map((s) => "- " + s)
    .join("\n");
  const target = articles[subjectTargetIndex(targetIndex, articles.length)];
  const system =
    `You write the email subject line for The Gist ${city}, a friendly ` +
    "local newsletter. Write the subject about the ONE story below " +
    "and no other topic, in Chad's style, exactly like his real " +
    "past subjects:\n" +
    examples +
    "\nRules: start with exactly one emoji that fits the topic, then a " +
    "short playful Title Case phrase of 2 to 6 words, under 45 " +
    "characters total. No city name unless it is part of the joke, no " +
    "date, no quotes, no markdown. A question is fine. Never use em " +
    "dashes or en dashes. Use only facts in the story provided; never " +
    "invent names, dates, places, or numbers. Reply with the subject " +
    "line only.";
  const user =
    "Write the subject about this story:\n" +
    (target
      ? target.title +
        (target.description
          ? " - " + String(target.description).slice(0, 200)
          : "")
      : "");
  return { system, user };
}

// One emoji first, then the phrase. Emoji detection without unicode
// property escapes (tsconfig target is ES5): surrogate pairs cover
// most pictographs, the BMP range covers symbols like ☀️ ❄️ ⚡.
const EMOJI_PATTERN =
  /[\uD800-\uDBFF][\uDC00-\uDFFF]\uFE0F?|[\u2600-\u27BF]\uFE0F?|\u2B50\uFE0F?/g;

export function cleanAiSubject(raw: string): string {
  const firstLine = String(raw || "")
    .replace(/```[a-z]*|```/g, "")
    .split("\n")
    .map((l) => l.trim())
    .filter(Boolean)[0];
  if (!firstLine) return "";
  const text = stripDashes(firstLine)
    .replace(/^["'“”]+|["'“”]+$/g, "")
    .replace(/^[-*]\s*/, "")
    .trim();
  const emojis = text.match(EMOJI_PATTERN);
  if (!emojis || !emojis.length) return "";
  const emoji = emojis[0];
  let phrase = text
    .replace(EMOJI_PATTERN, " ")
    .replace(/\s+/g, " ")
    .replace(/^[\s:;,.!?-]+|[\s:;,-]+$/g, "")
    .trim();
  if (!phrase) return "";
  let subject = `${emoji} ${phrase}`;
  if (subject.length > 60) {
    const cut = subject.slice(0, 60);
    const lastSpace = cut.lastIndexOf(" ");
    subject = (lastSpace > 30 ? cut.slice(0, lastSpace) : cut).trim();
  }
  return subject;
}

// --- Gateway call (same pattern as lib/preheader.ts) ---------------------

export type FetchLike = (
  url: string,
  init: Record<string, unknown>
) => Promise<{
  ok: boolean;
  status?: number;
  json: () => Promise<unknown>;
  text?: () => Promise<string>;
}>;

interface Deps {
  fetchImpl?: FetchLike;
  token?: string;
}

async function callQwen(
  system: string,
  user: string,
  noun: string,
  deps: Deps
): Promise<{ content: string } | { error: string }> {
  const token =
    deps.token !== undefined
      ? deps.token
      : process.env.AI_GATEWAY_API_KEY || process.env.VERCEL_OIDC_TOKEN || "";
  if (!token) {
    return {
      error: `AI is not configured on this deployment, so write the ${noun} by hand for now.`,
    };
  }
  const fetchImpl: FetchLike =
    deps.fetchImpl || ((url, init) => fetch(url, init as RequestInit));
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
        temperature: 0.8,
        // Qwen reasons by default and reasoning tokens count against
        // max_tokens; 1000 is the cap that fixed the preheader AI on
        // Dec 18, 2026. Reasoning off for this call.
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
        `[compose-ai] gateway error status=${res.status ?? "unknown"} body=${detail}`
      );
      return {
        error: `The AI draft failed (gateway ${res.status ?? "error"}). Try again, or write the ${noun} by hand.`,
      };
    }
    const data = (await res.json()) as {
      choices?: { message?: { content?: string }; finish_reason?: string }[];
    };
    const content =
      data.choices && data.choices[0] && data.choices[0].message
        ? data.choices[0].message.content || ""
        : "";
    if (!content.trim()) {
      console.error(
        `[compose-ai] empty content finish=${data.choices?.[0]?.finish_reason ?? "unknown"}`
      );
      return { error: "The AI came back empty. Try again, or write it by hand." };
    }
    return { content };
  } catch (err) {
    console.error("[compose-ai] request failed", err);
    return {
      error: `The AI draft timed out. Try again, or write the ${noun} by hand.`,
    };
  } finally {
    clearTimeout(timer);
  }
}

export async function generateIntro(
  idea: string,
  articles: ComposeArticle[],
  city: string,
  deps: Deps = {}
): Promise<{ intro: string } | { error: string }> {
  if (!idea.trim() && !articles.length) {
    return {
      error:
        "Jot a quick idea in the intro box first, or select some articles, then I can draft the opening.",
    };
  }
  const { system, user } = buildIntroPrompt(idea, articles, city);
  const result = await callQwen(system, user, "intro", deps);
  if ("error" in result) return result;
  const intro = cleanAiIntro(result.content, city);
  if (!intro) {
    return { error: "The AI came back empty. Try again, or write it by hand." };
  }
  return { intro };
}

export async function generateSubject(
  articles: ComposeArticle[],
  city: string,
  workspaceSlug: string,
  deps: Deps = {},
  targetIndex: number = 0
): Promise<{ subject: string } | { error: string }> {
  if (!articles.length) {
    return {
      error: "Select at least one article first, then I can draft a subject from it.",
    };
  }
  const { system, user } = buildSubjectPrompt(articles, city, workspaceSlug, targetIndex);
  const result = await callQwen(system, user, "subject", deps);
  if ("error" in result) return result;
  const subject = cleanAiSubject(result.content);
  if (!subject) {
    return {
      error: "The AI subject did not come back in the right shape. Try again, or write it by hand.",
    };
  }
  return { subject };
}
