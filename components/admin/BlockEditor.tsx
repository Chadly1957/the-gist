"use client";
import WorkspaceText from "@/components/workspace/WorkspaceText";

import { workspaceFetch } from "@/lib/workspace-client";

import { useState, useRef, useEffect } from "react";
import UrlInput from "@/components/UrlInput";

export interface Block {
  id: string;
  type: "header" | "text" | "image" | "articles" | "divider" | "button" | "footer" | "spotlight" | "presenting_sponsor" | "presenting_logo_bar" | "presenting_spotlight" | "events" | "referral" | "poll" | "wordy" | "match" | "games" | "tip_jar" | "deals_signup" | "weather" | "product_spotlight" | "board" | "guide_spotlight" | "rewards" | "crossword" | "featured_ad" | "compact_reminder" | "plus_supporters";
  content: Record<string, string>;
}

export interface AdminProductOption {
  id: string;
  name: string;
  priceCents: number;
  status: string;
}

export interface AdminMiniOption {
  id: string;
  title: string;
  priceCents: number;
  active: boolean;
}

interface BlockEditorProps {
  blocks: Block[];
  onChange: (blocks: Block[]) => void;
}

function generateId() {
  return Math.random().toString(36).slice(2, 9);
}

const BLOCK_TYPES: { type: Block["type"]; label: string; icon: string }[] = [
  { type: "text", label: "Text Block", icon: "T" },
  { type: "image", label: "Image", icon: "IMG" },
  { type: "button", label: "Button / CTA", icon: "BTN" },
  { type: "divider", label: "Divider", icon: "─" },
  { type: "events", label: "Upcoming Events", icon: "📅" },
  { type: "spotlight", label: "Community Partners", icon: "★" },
  { type: "board", label: "Gist Board", icon: "📌" },
  { type: "featured_ad", label: "Featured Ad (package)", icon: "AD" },
  { type: "compact_reminder", label: "Solo Spotlight Listing (package)", icon: "AD" },
  { type: "presenting_sponsor", label: "Presenting Sponsor", icon: "✦" },
  { type: "presenting_logo_bar", label: "Presenting Logo Bar", icon: "▬" },
  { type: "presenting_spotlight", label: "Presenting Spotlight", icon: "✧" },
  { type: "referral", label: "Refer a Friend", icon: "🔗" },
  { type: "poll", label: "Poll", icon: "📊" },
  { type: "wordy", label: "Wordy", icon: "🟩" },
  { type: "match", label: "Gist Match", icon: "🧩" },
  { type: "games", label: "Games (Wordy + Match)", icon: "🎮" },
  { type: "tip_jar", label: "Tip Jar", icon: "☕" },
  { type: "deals_signup", label: "Gist Deals / Plus Signup", icon: "🎟️" },
  { type: "plus_supporters", label: "Plus Supporter Roll", icon: "⭐" },
  { type: "rewards", label: "Reader Rewards", icon: "⭐" },
  { type: "crossword", label: "Daily Crossword", icon: "▦" },
  { type: "weather", label: "Weather Snapshot", icon: "🌤️" },
  { type: "product_spotlight", label: "Product Spotlight", icon: "🛍️" },
  { type: "guide_spotlight", label: "Guide Spotlight", icon: "📖" },
];

export default function BlockEditor({ blocks, onChange }: BlockEditorProps) {
  const [editingId, setEditingId] = useState<string | null>(null);
  const [dragIndex, setDragIndex] = useState<number | null>(null);
  const [dropIndex, setDropIndex] = useState<number | null>(null);

  // Products for the product_spotlight picker, loaded lazily only when a
  // template actually uses the block.
  const [products, setProducts] = useState<AdminProductOption[]>([]);
  const hasProductBlock = blocks.some((b) => b.type === "product_spotlight");
  useEffect(() => {
    if (!hasProductBlock) return;
    let cancelled = false;
    workspaceFetch("/api/admin/products")
      .then((r) => r.json())
      .then((data) => {
        if (!cancelled) setProducts(data.products ?? []);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [hasProductBlock]);

  // Guides for the guide_spotlight picker (and for product_spotlight
  // blocks featuring a guide), loaded lazily only when a template
  // actually uses one.
  const [minis, setMinis] = useState<AdminMiniOption[]>([]);
  const hasGuideBlock = blocks.some(
    (b) =>
      b.type === "guide_spotlight" ||
      (b.type === "product_spotlight" && String(b.content.featureType || "product") === "guide")
  );
  useEffect(() => {
    if (!hasGuideBlock) return;
    let cancelled = false;
    workspaceFetch("/api/admin/minis")
      .then((r) => r.json())
      .then((data) => {
        if (!cancelled) setMinis(data.minis ?? []);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [hasGuideBlock]);

  function addBlock(type: Block["type"]) {
    const defaults: Record<Block["type"], Record<string, string>> = {
      header: { title: "The Gist", subtitle: "Your daily briefing", date: "{{DATE}}" },
      text: { html: "<p>Write your message here…</p>" },
      image: { url: "", alt: "", caption: "", paddingTop: "0", paddingRight: "0", paddingBottom: "0", paddingLeft: "0" },
      articles: { label: "Today's Top Stories" },
      divider: {},
      button: { label: "Read More", url: "https://" },
      footer: {
        text: "You're receiving this because you signed up at our website",
        unsubscribeText: "Unsubscribe",
      },
      spotlight: {},
      board: {},
      featured_ad: {},
      compact_reminder: {},
      presenting_sponsor: {},
      presenting_logo_bar: {},
      presenting_spotlight: {},
      events: {},
      referral: {
        title: "Refer a Friend, Earn Rewards",
        text: "Know someone who'd love The Gist? Share your unique link and earn a chance to win a prize!",
        buttonLabel: "Share Your Referral Link →",
      },
      poll: {
        question: "What do you think?",
        option0: "Yes",
        option1: "No",
        option2: "",
        option3: "",
      },
      wordy: { buttonLabel: "Play Today's Wordy →" },
      match: { buttonLabel: "Play Today's Match →" },
      games: { wordyButtonLabel: "Play Wordy →", matchButtonLabel: "Play Gist Match →" },
      tip_jar: {
        headline: "Like what The Gist is doing?",
        body: "Support the newsletter with a cup of coffee!",
        buttonLabel: "Tip $3",
      },
      deals_signup: {
        headline: "Introducing The Gist Deals",
        body: "Hundreds of deals from local businesses and your favorite stores. $15 a year. Renews yearly, cancel anytime.",
        buttonLabel: "Get the Book",
      },
      rewards: {
        title: "Your Reader Rewards",
        text: "You earn points for referring friends and shopping with The Gist — 100 points = $1, and 1,500 points scores a free year of The Gist Deals. Check your balance anytime.",
        buttonLabel: "See My Points →",
      },
      crossword: {
        title: "Today's Daily Crossword",
        text: "A fresh 5 × 5 mini, every day. Same puzzle for everyone, bragging rights for whoever finishes first.",
        buttonLabel: "Play Today's Crossword →",
      },
      weather: {
        label: "Today's Weather",
        locationName: "",
        latitude: "",
        longitude: "",
      },
      product_spotlight: { productId: "", featureType: "product", miniId: "", buttonLabel: "Shop Now" },
      guide_spotlight: { miniId: "", buttonLabel: "Get the Guide" },
      plus_supporters: {},
    };
    const newBlock: Block = { id: generateId(), type, content: { ...defaults[type], blockId: "" } };
    if (type === "poll") newBlock.content.blockId = newBlock.id;
    onChange([...blocks, newBlock]);
    setEditingId(newBlock.id);
  }

  function updateBlock(id: string, content: Record<string, string>) {
    onChange(blocks.map((b) => (b.id === id ? { ...b, content } : b)));
  }

  function removeBlock(id: string) {
    onChange(blocks.filter((b) => b.id !== id));
  }

  function moveBlock(from: number, to: number) {
    // `to` is the insertion index in the original array; adjust for the
    // removal of the dragged block when it moves downward.
    if (to < 0 || to > blocks.length || from === to) return;
    const arr = [...blocks];
    const [moved] = arr.splice(from, 1);
    arr.splice(to > from ? to - 1 : to, 0, moved);
    onChange(arr);
  }

  function resetDrag() {
    setDragIndex(null);
    setDropIndex(null);
  }

  function handleDragStart(e: React.DragEvent, index: number) {
    setDragIndex(index);
    setDropIndex(null);
    e.dataTransfer.effectAllowed = "move";
    // Firefox requires setData() for a drag to start
    e.dataTransfer.setData("text/plain", String(index));
    // Show the whole block row (not just the handle) as the drag ghost
    const row = (e.currentTarget as HTMLElement).closest("[data-block-row]");
    if (row instanceof HTMLElement) e.dataTransfer.setDragImage(row, 24, 24);
  }

  function handleDragOverRow(e: React.DragEvent, index: number) {
    // preventDefault is required to allow dropping
    e.preventDefault();
    e.dataTransfer.dropEffect = "move";
    if (dragIndex === null) return;
    const rect = (e.currentTarget as HTMLElement).getBoundingClientRect();
    const next = e.clientY < rect.top + rect.height / 2 ? index : index + 1;
    // Dropping right back where it came from is a no-op: hide the indicator
    setDropIndex(next === dragIndex || next === dragIndex + 1 ? null : next);
  }

  function handleDrop(e: React.DragEvent) {
    e.preventDefault();
    if (dragIndex !== null && dropIndex !== null) moveBlock(dragIndex, dropIndex);
    resetDrag();
  }

  return (
    <div className="space-y-2">
      {blocks.map((block, index) => (
        <div
          key={block.id}
          data-block-row
          onDragOver={(e) => handleDragOverRow(e, index)}
          onDrop={handleDrop}
          className={`group relative border border-gray-200 rounded-xl bg-white transition-opacity ${dragIndex === index ? "opacity-40" : ""}`}
        >
          {/* Insertion-line indicator shown while dragging */}
          {dropIndex === index && (
            <div className="absolute -top-1 left-3 right-3 h-[3px] bg-blue-500 rounded-full pointer-events-none z-10" />
          )}
          {/* Block controls */}
          <div className="flex items-center justify-between px-4 py-2 border-b border-gray-100 bg-gray-50 rounded-t-xl">
            <div className="flex items-center gap-2">
              <span
                draggable
                onDragStart={(e) => handleDragStart(e, index)}
                onDragEnd={resetDrag}
                className="cursor-grab active:cursor-grabbing select-none text-gray-300 hover:text-gray-500 px-1 text-sm leading-none tracking-tighter"
                title="Drag to reorder"
              >
                ⋮⋮
              </span>
              <span className="text-xs font-semibold text-gray-400 uppercase tracking-wide">
                {block.type === "articles" ? "Article List Block" : block.type}
              </span>
              {block.type === "articles" && (
                <span className="text-xs bg-green-100 text-green-700 px-2 py-0.5 rounded-full font-medium">
                  Auto-filled by scraper
                </span>
              )}
            </div>
            <div className="flex items-center gap-1">
              <button
                onClick={() =>
                  setEditingId(editingId === block.id ? null : block.id)
                }
                className="p-1 text-gray-400 hover:text-blue-600"
                title="Edit"
              >
                <svg className="w-3.5 h-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                  <path strokeLinecap="round" strokeLinejoin="round" d="M11 5H6a2 2 0 00-2 2v11a2 2 0 002 2h11a2 2 0 002-2v-5m-1.414-9.414a2 2 0 112.828 2.828L11.828 15H9v-2.828l8.586-8.586z" />
                </svg>
              </button>
              <button
                onClick={() => removeBlock(block.id)}
                className="p-1 text-gray-400 hover:text-red-500"
                title="Remove"
              >
                <svg className="w-3.5 h-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                  <path strokeLinecap="round" strokeLinejoin="round" d="M6 18L18 6M6 6l12 12" />
                </svg>
              </button>
            </div>
          </div>

          {/* Block preview */}
          <div className="px-4 py-3">
            <BlockPreview block={block} products={products} minis={minis} />
          </div>

          {/* Inline editor */}
          {editingId === block.id && (
            <div className="border-t border-gray-100 px-4 py-4 bg-gray-50 rounded-b-xl">
              <BlockFields
                block={block}
                products={products}
                minis={minis}
                onChange={(content) => updateBlock(block.id, content)}
              />
            </div>
          )}
        </div>
      ))}

      {/* Insertion-line indicator for dropping after the last block */}
      {dropIndex === blocks.length && (
        <div className="relative h-0 pointer-events-none">
          <div className="absolute top-0 left-3 right-3 h-[3px] bg-blue-500 rounded-full" />
        </div>
      )}

      {/* Add block buttons */}
      <div className="flex flex-wrap gap-2 pt-2">
        {BLOCK_TYPES.map((bt) => (
          <button
            key={bt.type}
            onClick={() => addBlock(bt.type)}
            className="flex items-center gap-2 px-3 py-2 border-2 border-dashed border-gray-200 text-gray-500 hover:border-green-400 hover:text-green-700 rounded-lg text-xs font-medium transition-colors"
          >
            <span className="font-mono">{bt.icon}</span>
            {bt.label}
          </button>
        ))}
      </div>
    </div>
  );
}

function BlockPreview({ block, products = [], minis = [] }: { block: Block; products?: AdminProductOption[]; minis?: AdminMiniOption[] }) {
  switch (block.type) {
    case "header":
      return (
        <div className="text-center py-3 px-4 bg-green-800 rounded-lg">
          <p className="text-white font-bold text-lg">{block.content.title}</p>
          {block.content.subtitle && (
            <p className="text-green-300 text-xs mt-0.5">{block.content.subtitle}</p>
          )}
        </div>
      );
    case "text":
      return (
        <div
          className="text-sm text-gray-600 prose prose-sm max-w-none"
          dangerouslySetInnerHTML={{ __html: block.content.html || "" }}
        />
      );
    case "image":
      return block.content.url ? (
        <div className="relative">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={block.content.url} alt={block.content.alt} className="max-h-32 rounded object-cover" />
          {block.content.caption && (
            <p className="text-xs text-gray-400 mt-1">{block.content.caption}</p>
          )}
          {(block.content.paddingTop || block.content.paddingRight || block.content.paddingBottom || block.content.paddingLeft) && (
            <p className="text-xs text-gray-400 mt-1">
              Padding: {block.content.paddingTop || 0}px {block.content.paddingRight || 0}px {block.content.paddingBottom || 0}px {block.content.paddingLeft || 0}px
            </p>
          )}
        </div>
      ) : (
        <div className="h-16 bg-gray-100 rounded-lg flex items-center justify-center text-gray-400 text-xs">
          No image set
        </div>
      );
    case "articles":
      return (
        <div className="flex items-center gap-3 py-2">
          <div className="w-8 h-8 rounded-lg bg-green-100 flex items-center justify-center">
            <svg className="w-4 h-4 text-green-700" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
              <path strokeLinecap="round" strokeLinejoin="round" d="M19 20H5a2 2 0 01-2-2V6a2 2 0 012-2h10a2 2 0 012 2v1m2 13a2 2 0 01-2-2V7m2 13a2 2 0 002-2V9a2 2 0 00-2-2h-2m-4-3H9M7 16h6M7 8h6v4H7V8z" />
            </svg>
          </div>
          <div>
            <p className="text-sm font-semibold text-gray-800">{block.content.label || "Article List"}</p>
            <p className="text-xs text-gray-400">Populated automatically with scraped articles when composing</p>
          </div>
        </div>
      );
    case "spotlight":
      return (
        <div className="flex items-center gap-3 py-2">
          <div className="w-8 h-8 rounded-lg bg-yellow-100 flex items-center justify-center">
            <span className="text-yellow-600 text-sm">★</span>
          </div>
          <div>
            <p className="text-sm font-semibold text-gray-800">Community Partners</p>
            <p className="text-xs text-gray-400">Auto-filled with 5 rotating approved listings</p>
          </div>
        </div>
      );
    case "board":
      return (
        <div className="flex items-center gap-3 py-2">
          <div className="w-8 h-8 rounded-lg bg-green-100 flex items-center justify-center">
            <span className="text-green-700 text-sm">📌</span>
          </div>
          <div>
            <p className="text-sm font-semibold text-gray-800">Gist Board</p>
            <p className="text-xs text-gray-400">Auto-filled with live board posts at send time; hidden when the board is empty</p>
          </div>
        </div>
      );
    case "presenting_sponsor":
      return (
        <div className="flex items-center gap-3 py-2">
          <div className="w-8 h-8 rounded-lg bg-purple-100 flex items-center justify-center">
            <span className="text-purple-600 text-sm">✦</span>
          </div>
          <div>
            <p className="text-sm font-semibold text-gray-800">Presenting Sponsor</p>
            <p className="text-xs text-gray-400">Auto-filled with approved presenting sponsor for the newsletter date</p>
          </div>
        </div>
      );
    case "events":
      return (
        <div className="flex items-center gap-3 py-2">
          <div className="w-8 h-8 rounded-lg bg-blue-100 flex items-center justify-center">
            <svg className="w-4 h-4 text-blue-600" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
              <path strokeLinecap="round" strokeLinejoin="round" d="M8 7V3m8 4V3m-9 8h10M5 21h14a2 2 0 002-2V7a2 2 0 00-2-2H5a2 2 0 00-2 2v12a2 2 0 002 2z" />
            </svg>
          </div>
          <div>
            <p className="text-sm font-semibold text-gray-800">Upcoming Events</p>
            <p className="text-xs text-gray-400">Auto-filled with approved events in the next 30 days when the newsletter is sent</p>
          </div>
        </div>
      );
    case "divider":
      return <hr className="border-gray-200" />;
    case "button":
      return (
        <div className="flex">
          <span className="inline-block bg-green-700 text-white text-xs font-semibold px-4 py-2 rounded-lg">
            {block.content.label || "Button"}
          </span>
        </div>
      );
    case "footer":
      return (
        <div className="text-center py-2">
          <p className="text-xs text-gray-400">{block.content.text}</p>
          <p className="text-xs text-blue-400 underline mt-0.5">{block.content.unsubscribeText}</p>
        </div>
      );
    case "referral":
      return (
        <div className="bg-green-50 border border-green-200 rounded-xl p-4">
          <div className="text-xs font-semibold text-green-700 uppercase tracking-wide mb-1">Refer a Friend</div>
          <p className="text-sm font-bold text-gray-900 mb-1">{block.content.title || "Refer a Friend, Earn Rewards"}</p>
          <p className="text-xs text-gray-500 mb-2">{block.content.text || "Share your unique link…"}</p>
          <span className="inline-block bg-green-700 text-white text-xs font-semibold px-3 py-1.5 rounded-lg">
            {block.content.buttonLabel || "Share Your Referral Link →"}
          </span>
        </div>
      );
    case "poll": {
      const opts = [block.content.option0, block.content.option1, block.content.option2, block.content.option3].filter(Boolean);
      return (
        <div className="bg-green-50 border border-green-200 rounded-xl p-4">
          <div className="text-xs font-semibold text-green-700 uppercase tracking-wide mb-1">Quick Poll</div>
          <p className="text-sm font-bold text-gray-900 mb-2">{block.content.question || "What do you think?"}</p>
          <div className="space-y-1">
            {opts.map((opt, i) => (
              <div key={i} className="border-2 border-green-600 rounded-md px-3 py-1.5 text-sm font-medium text-green-800 text-center">{opt}</div>
            ))}
          </div>
        </div>
      );
    }
    case "wordy":
      return (
        <div className="bg-green-50 border border-green-200 rounded-xl p-4">
          <div className="text-xs font-semibold text-green-700 uppercase tracking-wide mb-1"><WorkspaceText>{"Wordy"}</WorkspaceText></div>
          <div className="text-lg mb-1">🟩🟨⬛🟩🟨</div>
          <p className="text-sm font-bold text-gray-900 mb-1">Today&apos;s word — can you guess it?</p>
          <p className="text-xs text-gray-500 mb-2"><WorkspaceText>{"All answers are local area related"}</WorkspaceText></p>
          <span className="inline-block bg-green-700 text-white text-xs font-semibold px-3 py-1.5 rounded-lg">
            {block.content.buttonLabel || "Play Today's Wordy →"}
          </span>
        </div>
      );
    case "match":
      return (
        <div className="bg-green-50 border border-green-200 rounded-xl p-4">
          <div className="text-xs font-semibold text-green-700 uppercase tracking-wide mb-1">Gist Match</div>
          <div className="text-lg mb-1">🟨🟩🟦🟪🟥</div>
          <p className="text-sm font-bold text-gray-900 mb-1">Today&apos;s daily match-3 puzzle</p>
          <p className="text-xs text-gray-500 mb-2">Score points and climb today&apos;s shared leaderboard</p>
          <span className="inline-block bg-green-700 text-white text-xs font-semibold px-3 py-1.5 rounded-lg">
            {block.content.buttonLabel || "Play Today's Match →"}
          </span>
        </div>
      );
    case "games":
      return (
        <div className="bg-green-50 border border-green-200 rounded-xl p-4">
          <div className="text-xs font-semibold text-green-700 uppercase tracking-wide mb-2 text-center">Today&apos;s Games</div>
          <div className="grid grid-cols-2 gap-3">
            <div className="text-center">
              <div className="text-base mb-1">🟩🟨⬛</div>
              <p className="text-xs font-bold text-gray-900 mb-1.5"><WorkspaceText>{"Wordy"}</WorkspaceText></p>
              <span className="inline-block bg-green-700 text-white text-[10px] font-semibold px-2 py-1 rounded-lg">
                {block.content.wordyButtonLabel || "Play →"}
              </span>
            </div>
            <div className="text-center border-l border-green-200">
              <div className="text-base mb-1">🟨🟩🟦</div>
              <p className="text-xs font-bold text-gray-900 mb-1.5">Gist Match</p>
              <span className="inline-block bg-green-700 text-white text-[10px] font-semibold px-2 py-1 rounded-lg">
                {block.content.matchButtonLabel || "Play →"}
              </span>
            </div>
          </div>
        </div>
      );
    case "tip_jar":
      return (
        <div className="bg-amber-50 border border-amber-200 rounded-xl p-4 text-center">
          <div className="text-xs font-semibold text-amber-700 uppercase tracking-wide mb-1">Tip Jar</div>
          <p className="text-sm font-bold text-gray-900 mb-1">☕ {block.content.headline || "Like what The Gist is doing?"}</p>
          <p className="text-xs text-gray-500 mb-2">{block.content.body || "Support the newsletter with a cup of coffee!"}</p>
          <span className="inline-block bg-amber-500 text-white text-xs font-semibold px-3 py-1.5 rounded-lg">
            {block.content.buttonLabel || "Tip $3"}
          </span>
        </div>
      );
    case "deals_signup":
      return (
        <div className="bg-green-50 border border-green-200 rounded-xl p-4 text-center">
          <div className="text-xs font-semibold text-green-700 uppercase tracking-wide mb-1">Gist Deals Signup</div>
          <p className="text-sm font-bold text-gray-900 mb-1">🎟️ {block.content.headline || "Introducing The Gist Deals"}</p>
          <p className="text-xs text-gray-500 mb-2">{block.content.body || "Hundreds of deals from local businesses and your favorite stores."}</p>
          <span className="inline-block bg-green-700 text-white text-xs font-semibold px-3 py-1.5 rounded-lg">
            {block.content.buttonLabel || "Get the Book"}
          </span>
        </div>
      );
    case "plus_supporters":
      return (
        <div className="bg-white border border-gray-200 rounded-xl p-4 text-center">
          <div className="text-xs font-semibold text-teal-700 uppercase tracking-wide mb-1">Gist Plus Supporters</div>
          <p className="text-xs text-gray-500">Active Plus member names appear here in every issue. If this block is not in the template, the roll is added automatically at send time.</p>
        </div>
      );
    case "rewards":
      return (
        <div className="bg-green-50 border border-green-200 rounded-xl p-4 text-center">
          <div className="text-xs font-semibold text-green-700 uppercase tracking-wide mb-1">Reader Rewards</div>
          <p className="text-sm font-bold text-gray-900 mb-1">⭐ {block.content.title || "Your Reader Rewards"}</p>
          <p className="text-xs text-gray-500 mb-2">{block.content.text || "You earn points for referring friends and shopping with The Gist."}</p>
          <span className="inline-block bg-green-700 text-white text-xs font-semibold px-3 py-1.5 rounded-lg">
            {block.content.buttonLabel || "See My Points →"}
          </span>
        </div>
      );
    case "crossword":
      return (
        <div className="bg-green-50 border border-green-200 rounded-xl p-4 text-center">
          <div className="text-xs font-semibold text-green-700 uppercase tracking-wide mb-1">Daily Crossword</div>
          <p className="text-sm font-bold text-gray-900 mb-1">▦ {block.content.title || "Today's Daily Crossword"}</p>
          <p className="text-xs text-gray-500 mb-2">{block.content.text || "A fresh 5 × 5 mini, every day."}</p>
          <span className="inline-block bg-green-700 text-white text-xs font-semibold px-3 py-1.5 rounded-lg">
            {block.content.buttonLabel || "Play Today's Crossword →"}
          </span>
        </div>
      );
    case "weather":
      return (
        <div className="flex items-center gap-3 py-2">
          <div className="w-8 h-8 rounded-lg bg-sky-100 flex items-center justify-center">
            <span className="text-sm">🌤️</span>
          </div>
          <div>
            <p className="text-sm font-semibold text-gray-800">{block.content.label || "Today's Weather"}</p>
            <p className="text-xs text-gray-400">
              {block.content.locationName ? `${block.content.locationName} snapshot` : "Workspace location snapshot"} fetched at send time — current conditions + next ~6 hours
            </p>
          </div>
        </div>
      );
    case "guide_spotlight": {
      const selected = minis.find((m) => m.id === block.content.miniId);
      return (
        <div className="flex items-center gap-3 py-2">
          <div className="w-8 h-8 rounded-lg bg-amber-100 flex items-center justify-center">
            <span className="text-sm">📖</span>
          </div>
          <div>
            <p className="text-sm font-semibold text-gray-800">{selected ? selected.title : "Guide Spotlight"}</p>
            <p className="text-xs text-gray-400">
              {selected
                ? "Featured in the email with the question it answers, its price, and a button to its guide page"
                : "Pick a guide to feature. Hidden in the email if no active guide is selected."}
            </p>
          </div>
        </div>
      );
    }
    case "product_spotlight": {
      const featureType = String(block.content.featureType || "product");
      const guide = featureType === "guide" ? minis.find((m) => m.id === block.content.miniId) : undefined;
      const product = featureType === "product" ? products.find((p) => p.id === block.content.productId) : undefined;
      const title =
        featureType === "deals"
          ? "The Gist Deals"
          : featureType === "guide"
            ? guide
              ? guide.title
              : "Product Spotlight"
            : product
              ? product.name
              : "Product Spotlight";
      const subtitle =
        featureType === "deals"
          ? "Featured in the email with its price and a button to the Deals book page"
          : featureType === "guide"
            ? guide
              ? "Featured in the email with the question it answers, its price, and a button to its guide page"
              : "Pick a guide to feature. Hidden in the email if no active guide is selected."
            : product
              ? "Featured in the email with image, price, a button to its product page, and how many are left when the product has a cap"
              : "Pick a product to feature. Hidden in the email if no active product is selected.";
      return (
        <div className="flex items-center gap-3 py-2">
          <div className="w-8 h-8 rounded-lg bg-emerald-100 flex items-center justify-center">
            <span className="text-sm">🛍️</span>
          </div>
          <div>
            <p className="text-sm font-semibold text-gray-800">{title}</p>
            <p className="text-xs text-gray-400">{subtitle}</p>
          </div>
        </div>
      );
    }
    default:
      return null;
  }
}

function ImageBlockFields({
  block,
  onChange,
}: {
  block: Block;
  onChange: (content: Record<string, string>) => void;
}) {
  const c = block.content;
  const [uploading, setUploading] = useState(false);
  const [uploadError, setUploadError] = useState("");
  const fileRef = useRef<HTMLInputElement>(null);

  async function handleFileChange(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploading(true);
    setUploadError("");
    try {
      const fd = new FormData();
      fd.append("file", file);
      const res = await workspaceFetch("/api/admin/upload", { method: "POST", body: fd });
      let data: { url?: string; error?: string } = {};
      try {
        data = await res.json();
      } catch {
        throw new Error("Upload failed. The server rejected the file, possibly because it is too large.");
      }
      if (!res.ok) {
        setUploadError(data.error || "Upload failed.");
      } else if (data.url) {
        onChange({ ...c, url: data.url });
      } else {
        setUploadError("Upload failed.");
      }
    } catch (err) {
      setUploadError(err instanceof Error ? err.message : "Upload failed. Check your connection.");
    } finally {
      setUploading(false);
      if (fileRef.current) fileRef.current.value = "";
    }
  }

  return (
    <div className="space-y-4">
      {/* Image source */}
      <div>
        <label className="block text-xs font-semibold text-gray-600 mb-1">Image</label>
        <div className="flex gap-2">
          <UrlInput
            value={c.url || ""}
            onChange={(val) => onChange({ ...c, url: val })}
            placeholder="https://example.com/image.jpg"
            className="flex-1 px-3 py-2 border border-gray-200 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-green-500"
          />
          <input
            ref={fileRef}
            type="file"
            accept="image/*"
            className="hidden"
            id={`upload-${block.id}`}
            onChange={handleFileChange}
          />
          <label
            htmlFor={`upload-${block.id}`}
            className={`cursor-pointer flex items-center gap-1.5 px-3 py-2 border border-gray-200 rounded-lg text-xs font-medium text-gray-600 hover:bg-gray-50 transition-colors whitespace-nowrap ${uploading ? "opacity-60 pointer-events-none" : ""}`}
          >
            <svg className="w-3.5 h-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
              <path strokeLinecap="round" strokeLinejoin="round" d="M4 16v1a3 3 0 003 3h10a3 3 0 003-3v-1m-4-8l-4-4m0 0L8 8m4-4v12" />
            </svg>
            {uploading ? "Uploading…" : "Upload"}
          </label>
        </div>
        {uploadError && <p className="text-xs text-red-500 mt-1">{uploadError}</p>}
        <p className="text-xs text-gray-400 mt-1">Paste a URL or upload an image. Uploaded images are stored in Supabase Storage.</p>
      </div>

      {/* Alt text */}
      <div>
        <label className="block text-xs font-semibold text-gray-600 mb-1">Alt text</label>
        <input
          type="text"
          value={c.alt || ""}
          onChange={(e) => onChange({ ...c, alt: e.target.value })}
          placeholder="Brief description for screen readers"
          className="w-full px-3 py-2 border border-gray-200 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-green-500"
        />
      </div>

      {/* Caption */}
      <div>
        <label className="block text-xs font-semibold text-gray-600 mb-1">Caption (optional)</label>
        <input
          type="text"
          value={c.caption || ""}
          onChange={(e) => onChange({ ...c, caption: e.target.value })}
          placeholder="Image caption"
          className="w-full px-3 py-2 border border-gray-200 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-green-500"
        />
      </div>

      {/* Weather header toggle */}
      <label className="flex items-start gap-2 cursor-pointer">
        <input
          type="checkbox"
          checked={c.weatherHeader === "true"}
          onChange={(e) => onChange({ ...c, weatherHeader: e.target.checked ? "true" : "" })}
          className="mt-0.5"
        />
        <span>
          <span className="block text-xs font-semibold text-gray-600">Weather header (swap by today&apos;s weather)</span>
          <span className="block text-xs text-gray-400">At send time this image swaps to the animated header for today&apos;s sky: sun, cloudy, rain, snow, or wind. Cities without weather GIFs yet keep this image. Preview shows the cloudy sample.</span>
        </span>
      </label>

      {/* Padding */}
      <div>
        <label className="block text-xs font-semibold text-gray-600 mb-2">
          Padding (px): <span className="font-normal text-gray-400">set all to 0 for full-width banners</span>
        </label>
        <div className="grid grid-cols-4 gap-2">
          {(["Top", "Right", "Bottom", "Left"] as const).map((side) => {
            const key = `padding${side}` as keyof typeof c;
            return (
              <div key={side}>
                <label className="block text-xs text-gray-400 mb-1 text-center">{side}</label>
                <input
                  type="number"
                  min="0"
                  max="80"
                  value={c[key] ?? "0"}
                  onChange={(e) => onChange({ ...c, [key]: e.target.value })}
                  className="w-full px-2 py-1.5 border border-gray-200 rounded-lg text-sm text-center focus:outline-none focus:ring-2 focus:ring-green-500"
                />
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}

function BlockFields({
  block,
  products = [],
  minis = [],
  onChange,
}: {
  block: Block;
  products?: AdminProductOption[];
  minis?: AdminMiniOption[];
  onChange: (content: Record<string, string>) => void;
}) {
  const c = block.content;

  function field(
    key: string,
    label: string,
    opts?: {
      type?: string;
      placeholder?: string;
      rows?: number;
      hint?: string;
    }
  ) {
    const { type = "text", placeholder = "", rows, hint } = opts || {};
    return (
      <div>
        <label className="block text-xs font-semibold text-gray-600 mb-1">{label}</label>
        {rows ? (
          <textarea
            value={c[key] || ""}
            onChange={(e) => onChange({ ...c, [key]: e.target.value })}
            rows={rows}
            placeholder={placeholder}
            className="w-full px-3 py-2 border border-gray-200 rounded-lg text-sm font-mono focus:outline-none focus:ring-2 focus:ring-green-500 resize-y"
          />
        ) : type === "url" ? (
          <UrlInput
            value={c[key] || ""}
            onChange={(val) => onChange({ ...c, [key]: val })}
            placeholder={placeholder}
            className="w-full px-3 py-2 border border-gray-200 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-green-500"
          />
        ) : (
          <input
            type={type}
            value={c[key] || ""}
            onChange={(e) => onChange({ ...c, [key]: e.target.value })}
            placeholder={placeholder}
            className="w-full px-3 py-2 border border-gray-200 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-green-500"
          />
        )}
        {hint && <p className="text-xs text-gray-400 mt-1">{hint}</p>}
      </div>
    );
  }

  switch (block.type) {
    case "header":
      return (
        <div className="space-y-3">
          {field("title", "Newsletter Title")}
          {field("subtitle", "Subtitle")}
          {field("date", "Date", { hint: 'Use {{DATE}} to auto-insert today\'s date' })}
        </div>
      );
    case "text":
      return (
        <div className="space-y-3">
          {field("html", "Content (HTML)", {
            rows: 6,
            placeholder: "<p>Your text here. You can use HTML tags like <strong>, <em>, <a href='...'>, etc.</p>",
            hint: "Supports HTML: <p>, <strong>, <em>, <a href='...'>, <ul>, <li>, <br>",
          })}
        </div>
      );
    case "image":
      return <ImageBlockFields block={block} onChange={onChange} />;
    case "spotlight":
      return <p className="text-xs text-gray-400">No configuration needed. This block auto-populates with the most-eligible approved community partner listings at send time.</p>;
    case "featured_ad":
      return <p className="text-xs text-gray-400">No configuration needed. Shows the featured placement scheduled for the issue date in Admin, Packages. Hidden when none is scheduled. If a template has no featured block, one is added after the introduction at send time.</p>;
    case "compact_reminder":
      return <p className="text-xs text-gray-400">No configuration needed. Shows the solo spotlight listing scheduled for the issue date in Admin, Packages: that business's Community Partner listing on its own. Hidden when none is scheduled. If a template has no spotlight block, one is added before the Board at send time.</p>;
    case "board":
      return <p className="text-xs text-gray-400">No configuration needed. This block auto-populates with live Gist Board posts at send time and hides itself when the board is empty. Place it where you want the section; if a template has no board block, one is added automatically directly above Community Partners at send time.</p>;
    case "presenting_sponsor":
      return <p className="text-xs text-gray-400">No configuration needed. This block auto-populates with the approved presenting sponsor for the selected newsletter date. Hidden if no sponsor is booked.</p>;
    case "presenting_logo_bar":
      return <p className="text-xs text-gray-400">No configuration needed. Shows a compact logo strip of all active Presenting Partners for this city, every issue. Hidden if none are active.</p>;
    case "presenting_spotlight":
      return <p className="text-xs text-gray-400">No configuration needed. Features 1-2 Presenting Partners in rotation (fair round-robin by date). Hidden if none are active.</p>;
    case "referral":
      return (
        <div className="space-y-3">
          {field("title", "Heading", { placeholder: "Refer a Friend, Earn Rewards" })}
          {field("text", "Body Text", { rows: 2, placeholder: "Know someone who'd love The Gist? Share your unique link and earn a chance to win a prize!" })}
          {field("buttonLabel", "Button Label", { placeholder: "Share Your Referral Link →" })}
          <p className="text-xs text-gray-400"><WorkspaceText>{"Each subscriber automatically gets a unique referral link. The button links to their personal referral portal at your workspace website."}</WorkspaceText></p>
        </div>
      );
    case "articles":
      return (
        <div className="space-y-3">
          {field("label", "Section Label", { placeholder: "Today's Top Stories" })}
          <p className="text-xs text-gray-400">
            Articles are populated automatically from the scraper when you compose an issue.
            Selected articles will appear in this block.
          </p>
        </div>
      );
    case "button":
      return (
        <div className="space-y-3">
          {field("label", "Button Label", { placeholder: "Read More" })}
          {field("url", "Link URL", { type: "url", placeholder: "https://" })}
        </div>
      );
    case "footer":
      return (
        <div className="space-y-3">
          {field("text", "Footer Text", { rows: 2 })}
          {field("unsubscribeText", "Unsubscribe Link Text")}
        </div>
      );
    case "poll":
      return (
        <div className="space-y-3">
          {field("question", "Poll Question", { placeholder: "What do you think?" })}
          {field("option0", "Option 1", { placeholder: "Yes" })}
          {field("option1", "Option 2", { placeholder: "No" })}
          {field("option2", "Option 3 (optional)", { placeholder: "" })}
          {field("option3", "Option 4 (optional)", { placeholder: "" })}
          <p className="text-xs text-gray-400">Subscribers click their choice in the email. Results appear in the Polls tab after sending.</p>
        </div>
      );
    case "wordy":
      return (
        <div className="space-y-3">
          {field("buttonLabel", "Button Label", { placeholder: "Play Today's Wordy →" })}
          <p className="text-xs text-gray-400"><WorkspaceText>{"Links to your workspace Wordy page. Word length and puzzle number are pulled from the Wordy schedule at send time."}</WorkspaceText></p>
        </div>
      );
    case "match":
      return (
        <div className="space-y-3">
          {field("buttonLabel", "Button Label", { placeholder: "Play Today's Match →" })}
          <p className="text-xs text-gray-400"><WorkspaceText>{"Links to your workspace Match page. A new shared puzzle and leaderboard unlock every day at midnight."}</WorkspaceText></p>
        </div>
      );
    case "games":
      return (
        <div className="space-y-3">
          {field("wordyButtonLabel", "Wordy Button Label", { placeholder: "Play Wordy →" })}
          {field("matchButtonLabel", "Match Button Label", { placeholder: "Play Gist Match →" })}
          <p className="text-xs text-gray-400"><WorkspaceText>{"Combines Wordy and Gist Match side by side in one block — use this instead of adding both games separately."}</WorkspaceText></p>
        </div>
      );
    case "tip_jar":
      return (
        <div className="space-y-3">
          {field("headline", "Headline", { placeholder: "Like what The Gist is doing?" })}
          {field("body", "Body", { placeholder: "Support the newsletter with a cup of coffee!" })}
          {field("buttonLabel", "Button Label", { placeholder: "Tip $3" })}
          <p className="text-xs text-gray-400"><WorkspaceText>{"Links to your workspace tip page with $3 pre-selected — readers can still enter their own amount."}</WorkspaceText></p>
        </div>
      );
    case "deals_signup":
      return (
        <div className="space-y-3">
          {field("headline", "Headline", { placeholder: "Introducing The Gist Deals" })}
          {field("body", "Body", { placeholder: "Hundreds of deals from local businesses and your favorite stores. $15 a year. Renews yearly, cancel anytime." })}
          {field("buttonLabel", "Button Label", { placeholder: "Get the Book" })}
          <p className="text-xs text-gray-400">Before Plus launch this pitches Deals to non-buyers. After launch in this city, non-members see the Gist Plus pitch, Deals owners see their book, and Plus members see their member page, whatever this copy says.</p>
        </div>
      );
    case "plus_supporters":
      return (
        <div className="space-y-3">
          <p className="text-xs text-gray-400">No settings. Active Plus members who did not opt out are named here in every issue, generated at send time. Without this block, the roll is appended automatically.</p>
        </div>
      );
    case "rewards":
      return (
        <div className="space-y-3">
          {field("title", "Heading", { placeholder: "Your Reader Rewards" })}
          {field("text", "Body Text", { rows: 2, placeholder: "You earn points for referring friends and shopping with The Gist — 100 points = $1, and 1,500 points scores a free year of The Gist Deals. Check your balance anytime." })}
          {field("buttonLabel", "Button Label", { placeholder: "See My Points →" })}
          <p className="text-xs text-gray-400">The button links to each subscriber&apos;s own Rewards page: when the issue is sent, their email is filled in automatically so the link opens their points. The preview only ever shows a placeholder link, never a real reader&apos;s.</p>
        </div>
      );
    case "crossword":
      return (
        <div className="space-y-3">
          {field("title", "Heading", { placeholder: "Today's Daily Crossword" })}
          {field("text", "Body Text", { rows: 2, placeholder: "A fresh 5 × 5 mini, every day. Same puzzle for everyone, bragging rights for whoever finishes first." })}
          {field("buttonLabel", "Button Label", { placeholder: "Play Today's Crossword →" })}
          <p className="text-xs text-gray-400">The button links to this workspace&apos;s crossword page with the reader&apos;s email filled in, the same way the Reader Rewards block works, so a reader arriving from their issue is recognized for points if crossword points are turned on in Settings. The preview only ever shows a placeholder link, never a real reader&apos;s.</p>
        </div>
      );
    case "weather":
      return (
        <div className="space-y-3">
          {field("label", "Section Label", { placeholder: "Today's Weather" })}
          {field("locationName", "Location Name (optional)", { placeholder: "Defaults to the workspace area" })}
          {field("latitude", "Latitude (optional)", { placeholder: "Defaults to the workspace location" })}
          {field("longitude", "Longitude (optional)", { placeholder: "Defaults to the workspace location" })}
          <p className="text-xs text-gray-400">The snapshot is fetched when the newsletter is sent — current conditions plus the next ~6 hours. Leave the location fields blank to use this workspace's location (set on the Workspaces page). No API key needed.</p>
        </div>
      );
    case "guide_spotlight": {
      const activeMinis = minis.filter((m) => m.active);
      const selectedId = c.miniId || "";
      const selectedIsActive = activeMinis.some((m) => m.id === selectedId);
      return (
        <div className="space-y-3">
          <div>
            <label className="block text-xs font-semibold text-gray-600 mb-1">Guide</label>
            <select
              value={selectedId}
              onChange={(e) => onChange({ ...c, miniId: e.target.value })}
              className="w-full px-3 py-2 border border-gray-200 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-green-500 bg-white"
            >
              <option value="">Select a guide…</option>
              {selectedId && !selectedIsActive && (
                <option value={selectedId}>Selected guide (not active)</option>
              )}
              {activeMinis.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.title} — ${(m.priceCents / 100).toFixed(2)}
                </option>
              ))}
            </select>
            {activeMinis.length === 0 && (
              <p className="text-xs text-gray-400 mt-1">No active guides in this workspace yet. Create one on the Minis page and set it active.</p>
            )}
          </div>
          {field("buttonLabel", "Button Label", { placeholder: "Get the Guide" })}
          <p className="text-xs text-gray-400">The email shows the guide&apos;s title, the question it answers, and its price with a button to its guide page. If the guide is deactivated or deleted, the block is hidden.</p>
        </div>
      );
    }
    case "product_spotlight": {
      const featureType = String(c.featureType || "product");
      const featureDefaultLabels: Record<string, string> = {
        product: "Shop Now",
        guide: "Get the Guide",
        deals: "Get the Book",
      };
      // Switching what the block features swaps in that feature's default
      // button label, but only while the label is untouched or still one
      // of the defaults — a label Chad typed himself is never overwritten.
      const handleFeatureChange = (next: string) => {
        const current = String(c.buttonLabel || "");
        const nextContent: Record<string, string> = { ...c, featureType: next };
        if (!current || Object.values(featureDefaultLabels).includes(current)) {
          nextContent.buttonLabel = featureDefaultLabels[next];
        }
        onChange(nextContent);
      };
      const activeProducts = products.filter((p) => p.status === "active");
      const selectedId = c.productId || "";
      const selectedIsActive = activeProducts.some((p) => p.id === selectedId);
      const activeMinis = minis.filter((m) => m.active);
      const selectedMiniId = c.miniId || "";
      const selectedMiniIsActive = activeMinis.some((m) => m.id === selectedMiniId);
      return (
        <div className="space-y-3">
          <div>
            <label className="block text-xs font-semibold text-gray-600 mb-1">Feature</label>
            <select
              value={featureType}
              onChange={(e) => handleFeatureChange(e.target.value)}
              className="w-full px-3 py-2 border border-gray-200 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-green-500 bg-white"
            >
              <option value="product">Product</option>
              <option value="guide">Guide</option>
              <option value="deals">The Gist Deals</option>
            </select>
          </div>
          {featureType === "product" && (
            <div>
              <label className="block text-xs font-semibold text-gray-600 mb-1">Product</label>
              <select
                value={selectedId}
                onChange={(e) => onChange({ ...c, productId: e.target.value })}
                className="w-full px-3 py-2 border border-gray-200 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-green-500 bg-white"
              >
                <option value="">Select a product…</option>
                {selectedId && !selectedIsActive && (
                  <option value={selectedId}>Selected product (not active)</option>
                )}
                {activeProducts.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name} — ${(p.priceCents / 100).toFixed(2)}
                  </option>
                ))}
              </select>
              {activeProducts.length === 0 && (
                <p className="text-xs text-gray-400 mt-1">No active products in this workspace yet. Create one on the Products page and set it active.</p>
              )}
            </div>
          )}
          {featureType === "guide" && (
            <div>
              <label className="block text-xs font-semibold text-gray-600 mb-1">Guide</label>
              <select
                value={selectedMiniId}
                onChange={(e) => onChange({ ...c, miniId: e.target.value })}
                className="w-full px-3 py-2 border border-gray-200 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-green-500 bg-white"
              >
                <option value="">Select a guide…</option>
                {selectedMiniId && !selectedMiniIsActive && (
                  <option value={selectedMiniId}>Selected guide (not active)</option>
                )}
                {activeMinis.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.title} — ${(m.priceCents / 100).toFixed(2)}
                  </option>
                ))}
              </select>
              {activeMinis.length === 0 && (
                <p className="text-xs text-gray-400 mt-1">No active guides in this workspace yet. Create one on the Minis page and set it active.</p>
              )}
            </div>
          )}
          {featureType === "deals" && (
            <p className="text-xs text-gray-400">Features The Gist Deals book with a link to /deals.</p>
          )}
          {field("buttonLabel", "Button Label", { placeholder: featureDefaultLabels[featureType] })}
          {featureType === "product" && (
            <p className="text-xs text-gray-400">The email shows the product&apos;s image, name, tagline, and price with a button to its product page. When the product has a quantity cap, the email also shows how many are left, counted from paid orders at send time. If the product sells out, the button becomes a SOLD OUT note. If it is archived or deleted, the block is hidden.</p>
          )}
          {featureType === "guide" && (
            <p className="text-xs text-gray-400">The email shows the guide&apos;s title, the question it answers, and its price with a note that it is free with The Gist Deals, plus a button to its guide page. If the guide is deactivated or deleted, the block is hidden.</p>
          )}
          {featureType === "deals" && (
            <p className="text-xs text-gray-400">The email shows the Deals book&apos;s name, tagline, and yearly price with a button to /deals.</p>
          )}
        </div>
      );
    }
    default:
      return null;
  }
}
