"use client";
import { workspaceFetch, workspaceStorage } from "@/lib/workspace-client";

import { useWorkspace } from "@/components/workspace/WorkspaceProvider";
import { useEffect, useRef, useState } from "react";
import { renderTemplate, getDealsBlockCopy, resolveDealsPlaceholders, PLUS_PITCH_COPY } from "@/lib/template-renderer";
import { sampleWeatherSnapshot } from "@/lib/weather";
import { blurbToHtml } from "@/lib/url";
import { centralWallTimeValue, centralWallTimeToUtc, formatCentral } from "@/lib/schedule-time";
import {
  subjectSelectionKey,
  subjectTargetIndex,
  advanceSubjectIndex,
} from "@/lib/compose-ai";

interface Article {
  id: string;
  title: string;
  description: string;
  imageUrl: string | null;
  articleUrl: string;
  sourceName: string;
  publishedAt: string;
  selected: boolean;
  tags: string[];
}

interface Template {
  id: string;
  name: string;
  blocks: string;
  isDefault: boolean;
}

const DRAFT_KEY = "gist_compose_draft";

function todayStr() {
  return new Date().toISOString().split("T")[0];
}

function defaultSubject(name: string) {
  return `${name}: ${new Date().toLocaleDateString("en-US", { weekday: "long", month: "long", day: "numeric" })}`;
}

export default function ComposePage() {
  const { workspace } = useWorkspace();
  const [articles, setArticles] = useState<Article[]>([]);
  const [plusLaunched, setPlusLaunched] = useState(false);
  useEffect(() => {
    workspaceFetch("/api/plus/status")
      .then((r) => r.json())
      .then((d) => setPlusLaunched(Boolean(d.launched)))
      .catch(() => setPlusLaunched(false));
    workspaceFetch("/api/admin/newsletter/schedule")
      .then((r) => r.json())
      .then((d) => setRecipientEstimate(d.currentWorkspace?.recipientEstimate ?? null))
      .catch(() => setRecipientEstimate(null));
  }, []);
  const [templates, setTemplates] = useState<Template[]>([]);
  const [selectedTemplateId, setSelectedTemplateId] = useState<string>("");
  const [subject, setSubject] = useState(defaultSubject(workspace.name));
  const [preheader, setPreheader] = useState("");
  const [preheaderAiLoading, setPreheaderAiLoading] = useState(false);
  const [preheaderAiError, setPreheaderAiError] = useState("");
  const [subjectAiLoading, setSubjectAiLoading] = useState(false);
  const [subjectAiError, setSubjectAiError] = useState("");
  // AI subject cycle (Chad, Dec 28, 2026): presses walk the selected
  // articles top to bottom, then wrap. Keyed to the selected set in
  // order, so changing the selection resets to the top article.
  // nextIndex advances only after a successful generation.
  const [subjectCycle, setSubjectCycle] = useState<{
    key: string;
    nextIndex: number;
    lastTitle: string;
  }>({ key: "", nextIndex: 0, lastTitle: "" });
  const [introAiLoading, setIntroAiLoading] = useState(false);
  const [introAiError, setIntroAiError] = useState("");
  const [blurb, setBlurb] = useState("");
  const [newsletterDate, setNewsletterDate] = useState(todayStr());
  const savedDraftRef = useRef<{ selectedTemplateId?: string; selectedArticleIds?: string[] } | null>(null);
  const draftReadyRef = useRef(false);
  const [scraping, setScraping] = useState(false);
  const [sending, setSending] = useState(false);
  const [sendResult, setSendResult] = useState<{ ok: boolean; message: string } | null>(null);
  const [preview, setPreview] = useState(false);
  const [scrapeError, setScrapeError] = useState("");
  const [showTestForm, setShowTestForm] = useState(false);
  const [showScheduleForm, setShowScheduleForm] = useState(false);
  const [scheduleLocal, setScheduleLocal] = useState("");
  const [scheduling, setScheduling] = useState(false);
  const [recipientEstimate, setRecipientEstimate] = useState<number | null>(null);
  const scheduleKeyRef = useRef<string>("");
  const [testEmail, setTestEmail] = useState("");
  const [testSending, setTestSending] = useState(false);
  const [savedKeywords, setSavedKeywords] = useState<string[]>([]);
  const [activeKeyword, setActiveKeyword] = useState("");
  const [newKeyword, setNewKeyword] = useState("");
  const [localFirst, setLocalFirst] = useState(true);
  const [scrapeProgress, setScrapeProgress] = useState<{
    total: number;
    results: Array<{ name: string; count: number; error?: string }>;
  } | null>(null);
  const [clearingPool, setClearingPool] = useState(false);
  const [mobileTab, setMobileTab] = useState<"articles" | "compose">("articles");
  const [linkInput, setLinkInput] = useState("");
  const [addingLink, setAddingLink] = useState(false);
  const [linkError, setLinkError] = useState("");

  // Restore draft from localStorage on mount (runs before fetch effects)
  useEffect(() => {
    try {
      const raw = workspaceStorage.getItem(DRAFT_KEY);
      if (!raw) return;
      const saved = JSON.parse(raw);
      if (saved.date !== todayStr()) {
        workspaceStorage.removeItem(DRAFT_KEY);
        return;
      }
      if (saved.subject) setSubject(saved.subject);
      if (saved.preheader !== undefined) setPreheader(saved.preheader);
      if (saved.blurb !== undefined) setBlurb(saved.blurb);
      if (saved.newsletterDate) setNewsletterDate(saved.newsletterDate);
      savedDraftRef.current = {
        selectedTemplateId: saved.selectedTemplateId,
        selectedArticleIds: saved.selectedArticleIds || [],
      };
    } catch { /* ignore malformed storage */ }
  }, []);

  // Save draft whenever compose state changes (only after initial data has loaded)
  useEffect(() => {
    if (!draftReadyRef.current) return;
    const draft = {
      date: todayStr(),
      subject,
      preheader,
      blurb,
      newsletterDate,
      selectedTemplateId,
      selectedArticleIds: articles.filter((a) => a.selected).map((a) => a.id),
    };
    workspaceStorage.setItem(DRAFT_KEY, JSON.stringify(draft));
  }, [subject, preheader, blurb, newsletterDate, selectedTemplateId, articles]);

  useEffect(() => {
    const saved = workspaceStorage.getItem("gist_keyword_filters");
    if (saved) {
      try { setSavedKeywords(JSON.parse(saved)); } catch { /* ignore */ }
    }
    const savedLocal = workspaceStorage.getItem("gist_local_first");
    if (savedLocal !== null) setLocalFirst(savedLocal !== "false");
  }, []);

  useEffect(() => {
    workspaceStorage.setItem("gist_keyword_filters", JSON.stringify(savedKeywords));
  }, [savedKeywords]);

  useEffect(() => {
    workspaceStorage.setItem("gist_local_first", String(localFirst));
  }, [localFirst]);

  useEffect(() => {
    // Load templates
    workspaceFetch("/api/admin/templates")
      .then((r) => r.json())
      .then((data) => {
        setTemplates(data.templates || []);
        const savedId = savedDraftRef.current?.selectedTemplateId;
        const def = (data.templates || []).find((t: Template) => t.isDefault);
        if (savedId && (data.templates || []).find((t: Template) => t.id === savedId)) {
          setSelectedTemplateId(savedId);
        } else if (def) {
          setSelectedTemplateId(def.id);
        } else if (data.templates?.length) {
          setSelectedTemplateId(data.templates[0].id);
        }
      });
    // Load already-scraped articles
    workspaceFetch("/api/admin/articles")
      .then((r) => r.json())
      .then((data) => {
        const savedIds = new Set(savedDraftRef.current?.selectedArticleIds || []);
        setArticles(
          (data.articles || []).map((a: Article) => ({
            ...a,
            selected: savedIds.has(a.id),
          }))
        );
        draftReadyRef.current = true;
      });
  }, []);

  async function handleScrape() {
    setScraping(true);
    setScrapeError("");
    setScrapeProgress({ total: 0, results: [] });

    try {
      const res = await workspaceFetch("/api/admin/scrape", { method: "POST" });

      // Non-streaming error (auth, no sources, etc.)
      if (!res.body || res.headers.get("Content-Type")?.includes("application/json")) {
        const data = await res.json().catch(() => ({}));
        setScrapeError((data as { error?: string }).error || "Scrape failed.");
        return;
      }

      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      let buf = "";
      let finalArticles: Article[] | null = null;

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        buf += decoder.decode(value, { stream: true });
        const lines = buf.split("\n");
        buf = lines.pop() ?? "";
        for (const line of lines) {
          if (!line.trim()) continue;
          try {
            const evt = JSON.parse(line) as {
              type: string;
              total?: number;
              name?: string;
              count?: number;
              error?: string;
              message?: string;
              articles?: Article[];
            };
            if (evt.type === "start") {
              setScrapeProgress({ total: evt.total ?? 0, results: [] });
            } else if (evt.type === "source_done" || evt.type === "source_error") {
              setScrapeProgress((p) =>
                p
                  ? {
                      ...p,
                      results: [
                        ...p.results,
                        { name: evt.name!, count: evt.count ?? 0, error: evt.error },
                      ],
                    }
                  : p
              );
            } else if (evt.type === "done") {
              if (evt.articles) finalArticles = evt.articles;
              if (evt.error) setScrapeError(evt.error);
            } else if (evt.type === "error") {
              setScrapeError(evt.message || "Scrape failed.");
            }
          } catch {
            // ignore malformed lines
          }
        }
      }

      if (finalArticles) {
        const savedIds = new Set(savedDraftRef.current?.selectedArticleIds ?? []);
        setArticles(finalArticles.map((a) => ({ ...a, selected: savedIds.has(a.id) })));
      }
    } catch {
      setScrapeError("Network error — scrape may have timed out.");
    } finally {
      setScraping(false);
      setScrapeProgress(null);
    }
  }

  function toggleArticle(id: string) {
    setArticles((prev) =>
      prev.map((a) => (a.id === id ? { ...a, selected: !a.selected } : a))
    );
  }

  async function handleAddLink() {
    const url = linkInput.trim();
    if (!url) return;
    setAddingLink(true);
    setLinkError("");
    try {
      const res = await workspaceFetch("/api/admin/articles", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ url }),
      });
      const data = await res.json();
      if (!res.ok) {
        setLinkError(data.error || "Couldn't add that link.");
        return;
      }
      const added = data.article as Article;
      setArticles((prev) => {
        const withSelected = { ...added, selected: true };
        return prev.some((a) => a.id === added.id)
          ? prev.map((a) => (a.id === added.id ? withSelected : a))
          : [withSelected, ...prev];
      });
      setLinkInput("");
    } catch {
      setLinkError("Network error — try again.");
    } finally {
      setAddingLink(false);
    }
  }

  const sortedArticles = localFirst
    ? [
        ...articles.filter((a) => (a.tags?.length ?? 0) > 0),
        ...articles.filter((a) => (a.tags?.length ?? 0) === 0),
      ]
    : articles;

  const filteredArticles = activeKeyword
    ? sortedArticles.filter((a) =>
        `${a.title} ${a.description}`.toLowerCase().includes(activeKeyword.toLowerCase())
      )
    : sortedArticles;

  const localCount = articles.filter((a) => (a.tags?.length ?? 0) > 0).length;

  function selectAll() {
    const ids = new Set(filteredArticles.map((a) => a.id));
    setArticles((prev) => prev.map((a) => (ids.has(a.id) ? { ...a, selected: true } : a)));
  }

  function deselectAll() {
    const ids = new Set(filteredArticles.map((a) => a.id));
    setArticles((prev) => prev.map((a) => (ids.has(a.id) ? { ...a, selected: false } : a)));
  }

  function applyKeyword(keyword: string) {
    const kw = keyword.trim();
    if (!kw) return;
    setSavedKeywords((prev) => (prev.includes(kw) ? prev : [...prev, kw]));
    setActiveKeyword(kw);
    setNewKeyword("");
  }

  function removeSavedKeyword(keyword: string) {
    setSavedKeywords((prev) => prev.filter((k) => k !== keyword));
    if (activeKeyword === keyword) setActiveKeyword("");
  }

  function handleResetDraft() {
    workspaceStorage.removeItem(DRAFT_KEY);
    savedDraftRef.current = null;
    setSubject(defaultSubject(workspace.name));
    setPreheader("");
    setPreheaderAiError("");
    setSubjectAiError("");
    setSubjectCycle({ key: "", nextIndex: 0, lastTitle: "" });
    setIntroAiError("");
    setBlurb("");
    setNewsletterDate(todayStr());
    const def = templates.find((t) => t.isDefault);
    if (def) setSelectedTemplateId(def.id);
    else if (templates.length) setSelectedTemplateId(templates[0].id);
    setArticles((prev) => prev.map((a) => ({ ...a, selected: false })));
  }

  async function handleClearPool() {
    if (!confirm("Clear all saved articles from the pool? This can't be undone.")) return;
    setClearingPool(true);
    await workspaceFetch("/api/admin/articles", { method: "DELETE" });
    setArticles([]);
    setActiveKeyword("");
    setClearingPool(false);
  }

  const selectedArticles = articles.filter((a) => a.selected);
  const subjectKey = subjectSelectionKey(selectedArticles.map((a) => a.id));
  const subjectNextIndex =
    subjectCycle.key === subjectKey
      ? subjectTargetIndex(subjectCycle.nextIndex, selectedArticles.length)
      : 0;
  const subjectNextArticle = selectedArticles[subjectNextIndex];
  const subjectLastTitle =
    subjectCycle.key === subjectKey ? subjectCycle.lastTitle : "";

  function buildPreviewHtml() {
    const tmpl = templates.find((t) => t.id === selectedTemplateId);
    if (!tmpl) return "";
    let blocks = JSON.parse(tmpl.blocks);

    // Inject blurb into text blocks if provided
    if (blurb) {
      blocks = blocks.map((b: { type: string; content: Record<string, string> }) =>
        b.type === "text" && blocks.indexOf(b) === blocks.findIndex((x: { type: string }) => x.type === "text")
          ? { ...b, content: { ...b.content, html: `${b.content.html}${blurbToHtml(blurb)}` } }
          : b
      );
    }

    return resolveDealsPlaceholders(
      renderTemplate(
        blocks,
        selectedArticles.map((a) => ({
          ...a,
          publishedAt: new Date(a.publishedAt),
        })),
        plusLaunched ? { plusSupporters: ["Sample Member", "Preview Name"] } : undefined,
        undefined,
        undefined,
        undefined,
        undefined,
        sampleWeatherSnapshot(),
        { primary: workspace.primaryColor, secondary: workspace.secondaryColor },
        undefined,
        undefined,
        preheader,
        // Preview: sample weather is cloudy, so a weather header shows
        // the cloudy GIF here; the real send picks by that day's sky.
        { workspaceSlug: workspace.slug, appUrl: "" }
      ),
      // Preview shows the non-member pitch; member and owner variants are per-recipient at send time.
      plusLaunched ? PLUS_PITCH_COPY : getDealsBlockCopy(blocks),
      plusLaunched ? "{{APP_URL}}/plus?source=newsletter" : "{{APP_URL}}/deals?source=newsletter"
    );
  }

  async function handleAiPreheader() {
    if (selectedArticles.length === 0) {
      setPreheaderAiError("Select at least one article first, then I can draft a preheader from it.");
      return;
    }
    if (preheader.trim() && !confirm("Replace your current preheader with an AI draft? You can edit it after.")) {
      return;
    }
    setPreheaderAiLoading(true);
    setPreheaderAiError("");
    try {
      const res = await workspaceFetch("/api/admin/newsletter/preheader", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ articleIds: selectedArticles.map((a) => a.id) }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.preheader) {
        setPreheaderAiError(data.error || "The AI draft failed. Write the preheader by hand for now.");
        return;
      }
      setPreheader(data.preheader);
    } catch {
      setPreheaderAiError("Network error. Write the preheader by hand for now.");
    } finally {
      setPreheaderAiLoading(false);
    }
  }

  async function handleAiSubject() {
    if (selectedArticles.length === 0) {
      setSubjectAiError("Select at least one article first, then I can draft a subject from it.");
      return;
    }
    // Confirm before replacing a subject Chad actually wrote. The
    // untouched default (city plus date) is fair game without asking.
    if (
      subject.trim() &&
      subject.trim() !== defaultSubject(workspace.name).trim() &&
      !confirm("Replace your current subject with an AI draft? You can edit it after.")
    ) {
      return;
    }
    setSubjectAiLoading(true);
    setSubjectAiError("");
    try {
      const res = await workspaceFetch("/api/admin/newsletter/compose-ai", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          kind: "subject",
          articleIds: selectedArticles.map((a) => a.id),
          targetArticleId: subjectNextArticle?.id,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.subject) {
        setSubjectAiError(data.error || "The AI draft failed. Write the subject by hand for now.");
        return;
      }
      setSubject(data.subject);
      // Advance only on success: a failed draft or a cancelled
      // replace-confirm keeps the same target for the next press.
      setSubjectCycle({
        key: subjectKey,
        nextIndex: advanceSubjectIndex(subjectNextIndex, selectedArticles.length),
        lastTitle: subjectNextArticle ? subjectNextArticle.title : "",
      });
    } catch {
      setSubjectAiError("Network error. Write the subject by hand for now.");
    } finally {
      setSubjectAiLoading(false);
    }
  }

  async function handleAiIntro() {
    if (!blurb.trim() && selectedArticles.length === 0) {
      setIntroAiError("Jot a quick idea in the intro box first, or select some articles, then I can draft the opening.");
      return;
    }
    setIntroAiLoading(true);
    setIntroAiError("");
    try {
      const res = await workspaceFetch("/api/admin/newsletter/compose-ai", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          kind: "intro",
          idea: blurb,
          articleIds: selectedArticles.map((a) => a.id),
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.intro) {
        setIntroAiError(data.error || "The AI draft failed. Your idea is still in the box.");
        return;
      }
      setBlurb(data.intro);
    } catch {
      setIntroAiError("Network error. Your idea is still in the box.");
    } finally {
      setIntroAiLoading(false);
    }
  }

  async function handleSend() {
    if (!selectedTemplateId) {
      alert("Please select a template.");
      return;
    }

    setSending(true);
    setSendResult(null);

    try {
      const res = await workspaceFetch("/api/admin/newsletter/send", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          subject,
          preheader,
          templateId: selectedTemplateId,
          articleIds: selectedArticles.map((a) => a.id),
          blurb,
          newsletterDate,
        }),
      });
      const data = await res.json().catch(() => ({}));
      setSendResult({ ok: res.ok, message: data.message || data.error || "Unknown error" });
    } catch {
      // The send itself runs for minutes on a large list, and the request
      // can be cut off (e.g. Cloudflare's 100s proxy timeout) while the
      // server keeps sending in the background. Never leave the button
      // stuck, and never retry here: a second send would deliver the
      // issue twice. Check Recent Sends before sending again.
      setSendResult({
        ok: false,
        message:
          "The send request was interrupted, but the newsletter may still be sending in the background. Check Recent Sends before sending again.",
      });
    } finally {
      setSending(false);
    }
  }

  async function handleSchedule() {
    if (!selectedTemplateId) {
      alert("Please select a template.");
      return;
    }
    const when = centralWallTimeToUtc(scheduleLocal);
    if (!when || when.getTime() <= Date.now()) {
      alert("Pick a future date and time (Central) for the scheduled send.");
      return;
    }
    const estimate =
      recipientEstimate !== null ? ` to about ${recipientEstimate.toLocaleString()} subscribers` : "";
    if (
      !confirm(
        `Schedule ${workspace.name} for ${formatCentral(when)}${estimate}?\n\nSubject: ${subject}\n\nIt renders fresh at send time (weather, board, sponsors). You can cancel or reschedule in Admin > Scheduled any time before then.`
      )
    ) {
      return;
    }
    if (!scheduleKeyRef.current) {
      scheduleKeyRef.current = `sched_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 12)}`;
    }
    setScheduling(true);
    setSendResult(null);
    try {
      const res = await workspaceFetch("/api/admin/newsletter/schedule", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          subject,
          preheader,
          templateId: selectedTemplateId,
          articleIds: selectedArticles.map((a) => a.id),
          blurb,
          newsletterDate,
          scheduledLocal: scheduleLocal,
          idempotencyKey: scheduleKeyRef.current,
        }),
      });
      const data = await res.json().catch(() => ({}));
      setSendResult({ ok: res.ok, message: data.message || data.error || "Unknown error" });
      if (res.ok) {
        setShowScheduleForm(false);
        scheduleKeyRef.current = "";
      }
    } catch {
      // Keep the same idempotency key: a retry returns the existing
      // schedule instead of creating a second one.
      setSendResult({
        ok: false,
        message:
          "The schedule request was interrupted. Check Admin > Scheduled before scheduling again; retrying here is safe and will not create a duplicate.",
      });
    } finally {
      setScheduling(false);
    }
  }

  async function handleTestSend() {
    if (!testEmail) return;
    setTestSending(true);
    setSendResult(null);
    try {
      const res = await workspaceFetch("/api/admin/newsletter/test", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          testEmail,
          subject,
          preheader,
          templateId: selectedTemplateId,
          articleIds: selectedArticles.map((a) => a.id),
          blurb,
          newsletterDate,
        }),
      });
      const data = await res.json();
      setSendResult({ ok: res.ok, message: data.message || data.error || "Unknown error" });
      if (res.ok) setShowTestForm(false);
    } catch {
      setSendResult({ ok: false, message: "Request timed out or network error. Check Vercel logs for details." });
    } finally {
      setTestSending(false);
    }
  }

  const previewHtml = preview ? buildPreviewHtml() : "";

  return (
    <div className="flex flex-col h-screen overflow-hidden">
      {/* Mobile tab bar */}
      <div className="flex border-b border-gray-200 bg-white shrink-0 md:hidden">
        <button
          onClick={() => setMobileTab("articles")}
          className={`flex-1 py-2.5 text-sm font-medium transition-colors ${mobileTab === "articles" ? "text-green-700 border-b-2 border-green-700" : "text-gray-500"}`}
        >
          Articles
        </button>
        <button
          onClick={() => setMobileTab("compose")}
          className={`flex-1 py-2.5 text-sm font-medium transition-colors ${mobileTab === "compose" ? "text-green-700 border-b-2 border-green-700" : "text-gray-500"}`}
        >
          Compose
        </button>
      </div>

      <div className="flex flex-1 overflow-hidden">
      {/* Left panel: Article selection */}
      <div className={`${mobileTab === "articles" ? "flex" : "hidden"} md:flex w-full md:w-[420px] flex-col border-r border-gray-200 bg-white md:shrink-0 overflow-hidden`}>
        <div className="px-5 py-4 border-b border-gray-100 flex items-start justify-between gap-3">
          <div>
            <h2 className="text-base font-bold text-gray-900">Article Pool</h2>
            <p className="text-xs text-gray-400 mt-0.5">
              Select articles to include in today's issue
            </p>
          </div>
          {articles.length > 0 && (
            <button
              onClick={handleClearPool}
              disabled={clearingPool}
              className="text-xs text-red-400 hover:text-red-600 font-medium shrink-0 disabled:opacity-50"
            >
              {clearingPool ? "Clearing…" : "Clear"}
            </button>
          )}
        </div>

        {/* Scrape button */}
        <div className="px-5 py-3 border-b border-gray-100 flex items-center gap-3">
          <button
            onClick={handleScrape}
            disabled={scraping}
            className="flex items-center gap-2 bg-green-700 hover:bg-green-800 text-white px-4 py-2 rounded-lg text-sm font-semibold transition-colors disabled:opacity-60"
          >
            {scraping ? (
              <>
                <svg className="w-4 h-4 animate-spin" fill="none" viewBox="0 0 24 24">
                  <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" />
                  <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z" />
                </svg>
                Scraping…
              </>
            ) : (
              <>
                <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                  <path strokeLinecap="round" strokeLinejoin="round" d="M4 4v5h.582m15.356 2A8.001 8.001 0 004.582 9m0 0H9m11 11v-5h-.581m0 0a8.003 8.003 0 01-15.357-2m15.357 2H15" />
                </svg>
                Fetch Latest Articles
              </>
            )}
          </button>
          {articles.length > 0 && (
            <div className="flex items-center gap-2 ml-auto">
              <button onClick={selectAll} className="text-xs text-gray-400 hover:text-gray-700">
                {activeKeyword ? "All Shown" : "All"}
              </button>
              <span className="text-gray-200">|</span>
              <button onClick={deselectAll} className="text-xs text-gray-400 hover:text-gray-700">
                {activeKeyword ? "None Shown" : "None"}
              </button>
            </div>
          )}
        </div>

        {/* Add from link */}
        <div className="px-5 py-3 border-b border-gray-100">
          <form
            onSubmit={(e) => {
              e.preventDefault();
              handleAddLink();
            }}
            className="flex items-center gap-2"
          >
            <input
              type="text"
              value={linkInput}
              onChange={(e) => setLinkInput(e.target.value)}
              placeholder="Paste an article link to add it to the pool…"
              className="flex-1 min-w-0 px-2.5 py-1.5 border border-gray-200 rounded-lg text-xs focus:outline-none focus:ring-2 focus:ring-green-500"
            />
            <button
              type="submit"
              disabled={addingLink || !linkInput.trim()}
              className="text-xs font-semibold text-green-700 hover:text-green-800 disabled:text-gray-300 shrink-0 px-1"
            >
              {addingLink ? "Adding…" : "Add"}
            </button>
          </form>
          {linkError && <p className="text-xs text-red-500 mt-1.5">{linkError}</p>}
        </div>

        {/* Per-source scrape progress */}
        {scraping && scrapeProgress && scrapeProgress.total > 0 && (
          <div className="px-5 py-3 border-b border-gray-100 bg-gray-50 space-y-1.5">
            <p className="text-xs font-medium text-gray-500">
              {scrapeProgress.results.length < scrapeProgress.total
                ? `Scanning sources… ${scrapeProgress.results.length} / ${scrapeProgress.total}`
                : "Saving articles…"}
            </p>
            {scrapeProgress.results.map((r) => (
              <div key={r.name} className="flex items-center gap-2 text-xs">
                {r.error ? (
                  <svg className="w-3 h-3 shrink-0 text-red-400" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2.5}>
                    <path strokeLinecap="round" strokeLinejoin="round" d="M6 18L18 6M6 6l12 12" />
                  </svg>
                ) : (
                  <svg className="w-3 h-3 shrink-0 text-green-500" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2.5}>
                    <path strokeLinecap="round" strokeLinejoin="round" d="M5 13l4 4L19 7" />
                  </svg>
                )}
                <span className="text-gray-600 truncate flex-1 min-w-0">{r.name}</span>
                <span className={`shrink-0 ${r.error ? "text-red-400" : "text-gray-400"}`}>
                  {r.error ? r.error : `${r.count} found`}
                </span>
              </div>
            ))}
            {/* Pending placeholder rows */}
            {Array.from({ length: scrapeProgress.total - scrapeProgress.results.length }).map((_, i) => (
              <div key={`pending-${i}`} className="flex items-center gap-2 text-xs">
                <span className="w-3 h-3 shrink-0 rounded-full bg-gray-200 animate-pulse" />
                <span className="text-gray-300">scanning…</span>
              </div>
            ))}
          </div>
        )}

        {scrapeError && (
          <div className="px-5 py-2 bg-red-50 border-b border-red-100">
            <p className="text-xs text-red-500">{scrapeError}</p>
          </div>
        )}

        {/* Keyword filters */}
        <div className="px-5 py-3 border-b border-gray-100 space-y-2">
          {/* Local-first toggle */}
          <button
            onClick={() => setLocalFirst((v) => !v)}
            className={`flex items-center gap-1.5 text-xs font-medium px-2 py-1 rounded-md transition-colors ${
              localFirst
                ? "bg-green-50 text-green-700"
                : "text-gray-400 hover:text-gray-600"
            }`}
            title="Sort local articles to the top"
          >
            <svg className="w-3.5 h-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
              <path strokeLinecap="round" strokeLinejoin="round" d="M17.657 16.657L13.414 20.9a1.998 1.998 0 01-2.827 0l-4.244-4.243a8 8 0 1111.314 0z" />
              <path strokeLinecap="round" strokeLinejoin="round" d="M15 11a3 3 0 11-6 0 3 3 0 016 0z" />
            </svg>
            Local first
            {localFirst && localCount > 0 && (
              <span className="ml-0.5 bg-green-100 text-green-800 text-xs px-1.5 py-0.5 rounded-full font-semibold">
                {localCount}
              </span>
            )}
          </button>

          <div className="flex items-center gap-2">
            <select
              value={activeKeyword}
              onChange={(e) => setActiveKeyword(e.target.value)}
              className="flex-1 min-w-0 px-2.5 py-1.5 border border-gray-200 rounded-lg text-xs focus:outline-none focus:ring-2 focus:ring-green-500 bg-white"
            >
              <option value="">All articles</option>
              {savedKeywords.map((k) => (
                <option key={k} value={k}>
                  {k}
                </option>
              ))}
            </select>
            {activeKeyword && savedKeywords.includes(activeKeyword) && (
              <button
                onClick={() => removeSavedKeyword(activeKeyword)}
                title="Remove saved keyword"
                className="text-gray-300 hover:text-red-500 shrink-0"
              >
                <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                  <path strokeLinecap="round" strokeLinejoin="round" d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16" />
                </svg>
              </button>
            )}
          </div>
          <div className="flex items-center gap-2">
            <input
              type="text"
              value={newKeyword}
              onChange={(e) => setNewKeyword(e.target.value)}
              onKeyDown={(e) => e.key === "Enter" && applyKeyword(newKeyword)}
              placeholder="Filter by keyword (e.g. Decatur)…"
              className="flex-1 min-w-0 px-2.5 py-1.5 border border-gray-200 rounded-lg text-xs focus:outline-none focus:ring-2 focus:ring-green-500"
            />
            <button
              onClick={() => applyKeyword(newKeyword)}
              disabled={!newKeyword.trim()}
              className="text-xs font-semibold text-green-700 hover:text-green-800 disabled:text-gray-300 shrink-0 px-1"
            >
              Save
            </button>
          </div>
          {activeKeyword && (
            <p className="text-xs text-gray-400">
              Showing {filteredArticles.length} of {articles.length} matching &ldquo;{activeKeyword}&rdquo;{" "}
              <button onClick={() => setActiveKeyword("")} className="text-green-700 hover:underline">
                clear filter
              </button>
            </p>
          )}
        </div>

        {/* Article list */}
        <div className="flex-1 overflow-y-auto">
          {articles.length === 0 ? (
            <div className="p-8 text-center text-gray-400">
              <svg className="w-10 h-10 mx-auto mb-3 opacity-30" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.5}>
                <path strokeLinecap="round" strokeLinejoin="round" d="M19 20H5a2 2 0 01-2-2V6a2 2 0 012-2h10a2 2 0 012 2v1m2 13a2 2 0 01-2-2V7m2 13a2 2 0 002-2V9a2 2 0 00-2-2h-2m-4-3H9M7 16h6M7 8h6v4H7V8z" />
              </svg>
              <p className="text-sm font-medium">No articles yet</p>
              <p className="text-xs mt-1">Click "Fetch Latest Articles" to scrape your sources</p>
            </div>
          ) : filteredArticles.length === 0 ? (
            <div className="p-8 text-center text-gray-400">
              <p className="text-sm font-medium">No articles match &ldquo;{activeKeyword}&rdquo;</p>
              <button onClick={() => setActiveKeyword("")} className="text-xs mt-1 text-green-700 hover:underline">
                Clear filter
              </button>
            </div>
          ) : (
            <div className="divide-y divide-gray-100">
              {filteredArticles.map((article) => (
                <label
                  key={article.id}
                  className={`flex gap-3 p-4 cursor-pointer transition-colors ${
                    article.selected ? "bg-green-50" : "hover:bg-gray-50"
                  }`}
                >
                  <div className="mt-0.5 shrink-0">
                    <input
                      type="checkbox"
                      checked={article.selected}
                      onChange={() => toggleArticle(article.id)}
                      className="w-4 h-4 accent-green-700 rounded"
                    />
                  </div>
                  <div className="flex-1 min-w-0">
                    {article.imageUrl && (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img
                        src={article.imageUrl}
                        alt=""
                        className="w-full h-28 object-cover rounded-lg mb-2"
                        onError={(e) => (e.currentTarget.style.display = "none")}
                      />
                    )}
                    <div className="flex items-center gap-2 mb-0.5">
                      <p className="text-xs font-semibold text-green-700 uppercase tracking-wide">
                        {article.sourceName}
                      </p>
                      {(article.tags?.length ?? 0) > 0 && (
                        <span className="text-xs bg-green-100 text-green-700 px-1.5 py-0.5 rounded font-medium leading-none">
                          Local
                        </span>
                      )}
                    </div>
                    <p className="text-sm font-semibold text-gray-800 leading-snug mb-1">
                      {article.title}
                    </p>
                    <p className="text-xs text-gray-500 leading-relaxed line-clamp-2">
                      {article.description}
                    </p>
                    <div className="flex items-center justify-between mt-1.5">
                      <p className="text-xs text-gray-300">
                        {new Date(article.publishedAt).toLocaleDateString("en-US", {
                          month: "short",
                          day: "numeric",
                          hour: "numeric",
                          minute: "2-digit",
                        })}
                      </p>
                      <a
                        href={article.articleUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        onClick={(e) => e.stopPropagation()}
                        className="inline-flex items-center gap-1 text-xs font-semibold text-green-700 border border-green-200 rounded-md px-2 py-0.5 hover:bg-green-50 transition-colors shrink-0"
                      >
                        Read
                        <svg className="w-3 h-3" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2.5}>
                          <path strokeLinecap="round" strokeLinejoin="round" d="M10 6H6a2 2 0 00-2 2v10a2 2 0 002 2h10a2 2 0 002-2v-4M14 4h6m0 0v6m0-6L10 14" />
                        </svg>
                      </a>
                    </div>
                  </div>
                </label>
              ))}
            </div>
          )}
        </div>

        {/* Selection count */}
        {articles.length > 0 && (
          <div className="px-5 py-2.5 border-t border-gray-100 bg-gray-50">
            <p className="text-xs text-gray-500">
              <span className="font-semibold text-gray-700">{selectedArticles.length}</span> of {articles.length} articles selected
            </p>
          </div>
        )}
      </div>

      {/* Right panel: Compose & preview */}
      <div className={`${mobileTab === "compose" ? "flex" : "hidden"} md:flex flex-1 flex-col overflow-hidden`}>
        {/* Toolbar */}
        <div className="border-b border-gray-200 bg-white shrink-0">
          <div className="flex flex-col gap-3 px-4 py-3 md:flex-row md:items-center md:justify-between md:px-6 md:gap-4">
            <h2 className="text-base font-bold text-gray-900 shrink-0">Compose Issue</h2>
            <div className="grid grid-cols-2 gap-2 md:flex md:items-center md:ml-auto">
              <button
                onClick={handleResetDraft}
                title="Clear subject, blurb, and article selections"
                className="min-h-[44px] px-3 py-1.5 rounded-lg text-sm font-medium border border-gray-200 text-gray-400 hover:text-gray-700 hover:bg-gray-50 transition-colors whitespace-nowrap md:min-h-0"
              >
                Reset
              </button>
              <button
                onClick={() => setPreview(!preview)}
                className={`min-h-[44px] px-3 py-1.5 rounded-lg text-sm font-medium border transition-colors whitespace-nowrap md:min-h-0 ${
                  preview
                    ? "bg-gray-900 text-white border-gray-900"
                    : "text-gray-600 border-gray-200 hover:bg-gray-50"
                }`}
              >
                {preview ? "Edit" : "Preview Email"}
              </button>
              <button
                onClick={() => { setShowTestForm((v) => !v); setSendResult(null); }}
                className="min-h-[44px] px-3 py-1.5 rounded-lg text-sm font-medium border border-gray-200 text-gray-600 hover:bg-gray-50 transition-colors whitespace-nowrap md:min-h-0"
              >
                Send Test
              </button>
              <button
                onClick={() => {
                  setShowScheduleForm((v) => !v);
                  setSendResult(null);
                  if (!scheduleLocal) {
                    const next = new Date(Date.now() + 60 * 60 * 1000);
                    next.setMinutes(0, 0, 0);
                    setScheduleLocal(centralWallTimeValue(next));
                  }
                }}
                className="min-h-[44px] px-3 py-1.5 rounded-lg text-sm font-medium border border-green-200 text-green-700 hover:bg-green-50 transition-colors whitespace-nowrap md:min-h-0"
              >
                Schedule Send
              </button>
              <button
                onClick={handleSend}
                disabled={sending}
                className="col-span-2 min-h-[48px] bg-green-700 hover:bg-green-800 disabled:bg-green-300 text-white px-5 py-1.5 rounded-lg text-sm font-semibold transition-colors whitespace-nowrap md:col-span-1 md:min-h-0"
              >
                {sending ? "Sending…" : "Send to List"}
              </button>
            </div>
          </div>

          {/* Inline test send form */}
          {showTestForm && (
            <div className="px-4 md:px-6 pb-3 flex flex-wrap items-center gap-2 border-t border-gray-100 pt-3">
              <svg className="w-4 h-4 text-gray-400 shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                <path strokeLinecap="round" strokeLinejoin="round" d="M3 8l7.89 5.26a2 2 0 002.22 0L21 8M5 19h14a2 2 0 002-2V7a2 2 0 00-2-2H5a2 2 0 00-2 2v10a2 2 0 002 2z" />
              </svg>
              <input
                type="email"
                value={testEmail}
                onChange={(e) => setTestEmail(e.target.value)}
                placeholder="test@example.com"
                className="flex-1 min-w-0 max-w-xs px-3 py-1.5 border border-gray-200 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-green-500"
                onKeyDown={(e) => e.key === "Enter" && handleTestSend()}
              />
              <button
                onClick={handleTestSend}
                disabled={testSending || !testEmail}
                className="bg-gray-800 hover:bg-gray-900 text-white px-4 py-1.5 rounded-lg text-sm font-semibold transition-colors disabled:opacity-50"
              >
                {testSending ? "Sending…" : "Send Test Email"}
              </button>
              <p className="text-xs text-gray-400">Sends only to this address · subject prefixed with [TEST]</p>
            </div>
          )}
        </div>


          {/* Inline schedule form */}
          {showScheduleForm && (
            <div className="px-4 md:px-6 pb-3 flex flex-wrap items-center gap-2 border-t border-gray-100 pt-3">
              <label className="text-sm font-medium text-gray-700">
                Send {workspace.name} at
              </label>
              <input
                type="datetime-local"
                value={scheduleLocal}
                onChange={(e) => setScheduleLocal(e.target.value)}
                className="min-w-0 flex-1 sm:flex-none px-3 py-1.5 border border-gray-200 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-green-500"
              />
              <span className="text-sm text-gray-500">Central time</span>
              <button
                onClick={handleSchedule}
                disabled={scheduling || !scheduleLocal}
                className="bg-green-700 hover:bg-green-800 text-white px-4 py-1.5 rounded-lg text-sm font-semibold transition-colors disabled:opacity-50"
              >
                {scheduling ? "Scheduling…" : "Schedule"}
              </button>
              <p className="text-xs text-gray-400">
                Compose every city now, each sends itself at its time. Renders fresh at
                send time. Manage in Admin &gt; Scheduled.
              </p>
            </div>
          )}

        {sendResult && (
          <div
            className={`px-6 py-3 text-sm font-medium border-b ${
              sendResult.ok
                ? "bg-green-50 text-green-700 border-green-100"
                : "bg-red-50 text-red-700 border-red-100"
            }`}
          >
            {sendResult.message}
          </div>
        )}

        <div className="flex-1 overflow-y-auto">
          {preview ? (
            <div className="p-6">
              <div className="max-w-[600px] mx-auto shadow-lg rounded-xl overflow-hidden border border-gray-200">
                <iframe
                  srcDoc={previewHtml}
                  className="w-full"
                  style={{ height: "800px", border: "none" }}
                  title="Email preview"
                />
              </div>
            </div>
          ) : (
            <div className="p-6 max-w-2xl space-y-5">
              {/* Newsletter date */}
              <div>
                <label className="block text-xs font-semibold text-gray-600 mb-1.5 uppercase tracking-wide">
                  Newsletter Date
                </label>
                <input
                  type="date"
                  value={newsletterDate}
                  onChange={(e) => setNewsletterDate(e.target.value)}
                  className="w-full px-3 py-2.5 border border-gray-200 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-green-500"
                />
                <p className="text-xs text-gray-400 mt-1">Used to load sponsors booked for this date.</p>
              </div>

              {/* Subject */}
              <div>
                <label className="block text-xs font-semibold text-gray-600 mb-1.5 uppercase tracking-wide">
                  Email Subject
                </label>
                <div className="flex items-center gap-2">
                  <input
                    type="text"
                    value={subject}
                    onChange={(e) => setSubject(e.target.value)}
                    className="flex-1 min-w-0 px-3 py-2.5 border border-gray-200 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-green-500"
                  />
                  <button
                    type="button"
                    onClick={handleAiSubject}
                    disabled={subjectAiLoading}
                    title={
                      subjectNextArticle
                        ? `Draft a subject from: ${subjectNextArticle.title}`
                        : "Draft a subject from the selected articles, in your usual style"
                    }
                    className="shrink-0 px-3 py-2.5 rounded-lg text-sm font-semibold border border-green-200 text-green-700 hover:bg-green-50 transition-colors disabled:opacity-50"
                  >
                    {subjectAiLoading ? "Drafting…" : "✨ AI subject"}
                  </button>
                </div>
                <p className={`text-xs mt-1 ${subject.length > 50 ? "text-amber-600" : "text-gray-400"}`}>
                  {subject.length} characters · your usual style is one emoji plus a short phrase.
                </p>
                {subjectNextArticle && (
                  <p className="text-xs text-gray-400 mt-1">
                    {subjectLastTitle
                      ? `Subject from: ${subjectLastTitle.length > 60 ? subjectLastTitle.slice(0, 60) + "…" : subjectLastTitle} · next press: ${subjectNextArticle.title.length > 60 ? subjectNextArticle.title.slice(0, 60) + "…" : subjectNextArticle.title}`
                      : `AI subject starts with your top article, then works down the list. Next: ${subjectNextArticle.title.length > 60 ? subjectNextArticle.title.slice(0, 60) + "…" : subjectNextArticle.title}`}
                  </p>
                )}
                {subjectAiError && <p className="text-xs text-red-500 mt-1">{subjectAiError}</p>}
              </div>

              {/* Preheader */}
              <div>
                <label className="block text-xs font-semibold text-gray-600 mb-1.5 uppercase tracking-wide">
                  Preheader
                </label>
                <div className="flex items-center gap-2">
                  <input
                    type="text"
                    value={preheader}
                    onChange={(e) => setPreheader(e.target.value)}
                    placeholder="The preview line readers see next to the subject in their inbox"
                    className="flex-1 min-w-0 px-3 py-2.5 border border-gray-200 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-green-500"
                  />
                  <button
                    type="button"
                    onClick={handleAiPreheader}
                    disabled={preheaderAiLoading}
                    title="Draft a preheader from the selected articles"
                    className="shrink-0 px-3 py-2.5 rounded-lg text-sm font-semibold border border-green-200 text-green-700 hover:bg-green-50 transition-colors disabled:opacity-50"
                  >
                    {preheaderAiLoading ? "Drafting…" : "✨ AI summary"}
                  </button>
                </div>
                <p className={`text-xs mt-1 ${preheader.length > 100 ? "text-amber-600" : "text-gray-400"}`}>
                  {preheader.length} characters · aim for 40 to 100. Leave blank and the preview falls back to the first lines of the email, like before.
                </p>
                {preheaderAiError && <p className="text-xs text-red-500 mt-1">{preheaderAiError}</p>}
              </div>

              {/* Template */}
              <div>
                <label className="block text-xs font-semibold text-gray-600 mb-1.5 uppercase tracking-wide">
                  Template
                </label>
                <select
                  value={selectedTemplateId}
                  onChange={(e) => setSelectedTemplateId(e.target.value)}
                  className="w-full px-3 py-2.5 border border-gray-200 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-green-500 bg-white"
                >
                  {templates.map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.name}
                      {t.isDefault ? " (default)" : ""}
                    </option>
                  ))}
                </select>
              </div>

              {/* Optional blurb */}
              <div>
                <div className="flex items-center justify-between mb-1.5">
                  <label className="block text-xs font-semibold text-gray-600 uppercase tracking-wide">
                    Optional Intro Blurb
                  </label>
                  <button
                    type="button"
                    onClick={handleAiIntro}
                    disabled={introAiLoading}
                    title="Rewrite your idea into the opening, or draft one from the selected articles if the box is empty"
                    className="shrink-0 px-3 py-1.5 rounded-lg text-sm font-semibold border border-green-200 text-green-700 hover:bg-green-50 transition-colors disabled:opacity-50"
                  >
                    {introAiLoading ? "Drafting…" : "✨ AI rewrite"}
                  </button>
                </div>
                <textarea
                  value={blurb}
                  onChange={(e) => setBlurb(e.target.value)}
                  rows={5}
                  placeholder={"Jot the general idea, then hit AI rewrite. Or leave it empty and AI drafts from the selected articles.\n\nUse blank lines to create new paragraphs. Paste a link and it becomes clickable, or write [link text](https://example.com)."}
                  className="w-full px-3 py-2.5 border border-gray-200 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-green-500 resize-y"
                />
                <p className="text-xs text-gray-400 mt-1">
                  AI keeps your idea and writes it as: greeting, a few sentences, short outro. Edit it however you like after.
                </p>
                {introAiError && <p className="text-xs text-red-500 mt-1">{introAiError}</p>}
              </div>

              {/* Selected articles preview */}
              {selectedArticles.length > 0 && (
                <div>
                  <p className="text-xs font-semibold text-gray-600 mb-3 uppercase tracking-wide">
                    {selectedArticles.length} Articles Queued
                  </p>
                  <div className="space-y-2">
                    {selectedArticles.map((a) => (
                      <div
                        key={a.id}
                        className="flex items-start gap-3 p-3 bg-gray-50 rounded-lg border border-gray-100"
                      >
                        <button
                          onClick={() => toggleArticle(a.id)}
                          className="mt-0.5 text-gray-300 hover:text-red-400 transition-colors shrink-0"
                        >
                          <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                            <path strokeLinecap="round" strokeLinejoin="round" d="M6 18L18 6M6 6l12 12" />
                          </svg>
                        </button>
                        <div>
                          <p className="text-xs font-semibold text-green-700">{a.sourceName}</p>
                          <p className="text-sm font-medium text-gray-700 leading-snug">{a.title}</p>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {selectedArticles.length === 0 && (
                <div className="rounded-xl border-2 border-dashed border-gray-200 p-6 text-center text-gray-400">
                  <p className="text-sm">No articles selected yet.</p>
                  <p className="text-xs mt-1">
                    Fetch &amp; select articles from the left panel — or send with
                    none for an announcement-style issue.
                  </p>
                </div>
              )}
            </div>
          )}
        </div>
      </div>
      </div>
    </div>
  );
}
