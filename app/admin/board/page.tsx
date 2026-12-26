"use client";

import { useEffect, useState } from "react";
import { workspaceFetch } from "@/lib/workspace-client";
import { BOARD_CATEGORIES, boardCategoryLabel, boardIntentLabel, boardRunWeeksLabel } from "@/lib/board-constants";

interface BoardPostRow {
  id: string;
  title: string;
  description: string;
  category: string;
  intent: string | null;
  linkUrl: string | null;
  contactInfo: string | null;
  displayName: string | null;
  email: string;
  status: string;
  amountCents: number;
  runWeeks: number;
  paidAt: string | null;
  approvedAt: string | null;
  expiresAt: string | null;
  createdAt: string;
  linkClicks?: number;
  newsletterClicks?: number;
  boardPageClicks?: number;
}

const STATUS_COLORS: Record<string, string> = {
  pending_payment: "bg-yellow-100 text-yellow-800",
  pending_approval: "bg-amber-100 text-amber-800",
  active: "bg-green-100 text-green-800",
  rejected: "bg-red-100 text-red-800",
  expired: "bg-gray-100 text-gray-600",
};

function fmt(d: string | null): string {
  if (!d) return "—";
  return new Date(d).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });
}

export default function BoardAdminPage() {
  const [posts, setPosts] = useState<BoardPostRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [notice, setNotice] = useState("");
  const [adminEmail, setAdminEmail] = useState<string | null>(null);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [draft, setDraft] = useState({ title: "", description: "", category: "announcement", linkUrl: "", contactInfo: "", displayName: "" });
  const [saving, setSaving] = useState(false);

  async function load() {
    const res = await workspaceFetch("/api/admin/board");
    const data = await res.json().catch(() => ({}));
    setPosts(Array.isArray(data.posts) ? data.posts : []);
    setAdminEmail(typeof data.adminEmail === "string" ? data.adminEmail : null);
    setLoading(false);
  }

  useEffect(() => {
    load();
  }, []);

  async function act(id: string, action: "approve" | "reject" | "reup" | "expire") {
    setNotice("");
    const target = posts.find((p) => p.id === id);
    if (action === "reup" && target && !confirm(`Re-up "${target.title}" for another 7 days, free?`)) return;
    if (action === "expire" && target && !confirm(`Expire "${target.title}" now? It stops showing in the newsletter and on the Board page. No refund goes out.`)) return;
    const paidLabel = target ? `$${(target.amountCents / 100).toFixed(0)}` : "the payment";
    const res = await workspaceFetch("/api/admin/board", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id, action }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      setNotice(data.error || "Something went wrong.");
      return;
    }
    if (action === "reject" && data.refunded === false) {
      setNotice(
        data.refundError
          ? `Post rejected, but the refund failed (${data.refundError}). Refund it manually in Stripe.`
          : "Post rejected. No payment intent was on file, so no automatic refund went out."
      );
    } else if (action === "reject") {
      setNotice(`Post rejected and ${paidLabel} was refunded.`);
    } else if (action === "reup") {
      setNotice("Post re-upped: it runs for another 7 days in the newsletter and on the Board page.");
    } else if (action === "expire") {
      setNotice("Post expired: it no longer shows in the newsletter or on the Board page. No refund was sent.");
    } else {
      setNotice(
        `Post approved: it runs for ${target ? boardRunWeeksLabel(target.runWeeks || 1) : "1 week"} in the newsletter and on the Board page.`
      );
    }
    load();
  }

  function startEdit(p: BoardPostRow) {
    setNotice("");
    setEditingId(p.id);
    setDraft({
      title: p.title,
      description: p.description,
      category: p.category,
      linkUrl: p.linkUrl || "",
      contactInfo: p.contactInfo || "",
      displayName: p.displayName || "",
    });
  }

  async function saveEdit(id: string) {
    setSaving(true);
    setNotice("");
    const res = await workspaceFetch("/api/admin/board", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id, action: "edit", ...draft }),
    });
    const data = await res.json().catch(() => ({}));
    setSaving(false);
    if (!res.ok) {
      setNotice(data.error || "Could not save the edit.");
      return;
    }
    setEditingId(null);
    setNotice("Listing updated. The new text and link show in the newsletter and on the Board page.");
    load();
  }

  if (loading) {
    return (
      <div className="flex items-center justify-center py-16">
        <div className="w-6 h-6 border-2 border-green-600 border-t-transparent rounded-full animate-spin" />
      </div>
    );
  }


  return (
    <div className="max-w-4xl mx-auto px-4 py-8">
      <h1 className="text-2xl font-bold text-gray-900 mb-1">Gist Board</h1>
      <p className="text-sm text-gray-500 mb-6">
        Community classifieds: $5 per week, for 1 to 4 weeks. Posts go live automatically as
        soon as payment clears, and appear in every issue until they expire, plus the public
        Board page. Rejecting a post removes it and refunds what the buyer paid. Expiring one
        of your own posts ends its run early with no refund.
      </p>

      {notice && (
        <p className="text-sm bg-green-50 border border-green-200 text-green-800 rounded-xl px-4 py-3 mb-6">{notice}</p>
      )}

      {posts.length === 0 ? (
        <p className="text-gray-400 text-sm py-8 text-center">No board posts yet.</p>
      ) : (
        <div className="space-y-4">
          {posts.map((p) => {
            const isExpired =
              p.status === "active" && !!p.expiresAt && new Date(p.expiresAt).getTime() < Date.now();
            return (
            <div key={p.id} className="bg-white border border-gray-200 rounded-2xl p-5">
              <div className="flex items-start justify-between gap-3 mb-2">
                <div>
                  <p className="font-bold text-gray-900">{p.title}</p>
                  <p className="text-sm text-gray-600 mt-1">{p.description}</p>
                </div>
                <span className={`shrink-0 text-xs font-semibold px-2.5 py-1 rounded-full ${STATUS_COLORS[isExpired ? "expired" : p.status] || "bg-gray-100 text-gray-600"}`}>
                  {isExpired ? "Expired" : p.status}
                </span>
              </div>
              <p className="text-xs text-gray-500">
                {boardCategoryLabel(p.category)}
                {boardIntentLabel(p.intent) ? ` · ${boardIntentLabel(p.intent)}` : ""}
                {p.displayName ? ` · Posted by ${p.displayName}` : ""}
                {` · ${p.email}`}
                {` · Paid $${(p.amountCents / 100).toFixed(0)} · ${boardRunWeeksLabel(p.runWeeks || 1)} run`}
                {p.linkUrl ? ` · ${p.linkUrl}` : ""}
                {p.contactInfo ? ` · Contact: ${p.contactInfo}` : ""}
              </p>
              <p className="text-xs text-gray-700 font-semibold mt-2">
                Link clicks: {p.linkClicks ?? 0}
                <span className="font-normal text-gray-500">
                  {` (${p.newsletterClicks ?? 0} newsletter · ${p.boardPageClicks ?? 0} board page)`}
                </span>
              </p>
              <p className="text-xs text-gray-400 mt-1">
                Submitted {fmt(p.createdAt)}
                {p.approvedAt ? ` · Approved ${fmt(p.approvedAt)}` : ""}
                {p.expiresAt ? ` · Runs until ${fmt(p.expiresAt)}` : ""}
              </p>
              {editingId === p.id ? (
                <div className="mt-4 space-y-3 border-t border-gray-100 pt-4">
                  <label className="block text-xs font-semibold text-gray-600">Title (80 max)
                    <input value={draft.title} maxLength={80} onChange={(e) => setDraft({ ...draft, title: e.target.value })} className="mt-1 w-full border border-gray-300 rounded-lg px-3 py-2 text-sm font-normal" />
                  </label>
                  <label className="block text-xs font-semibold text-gray-600">Description (350 max)
                    <textarea value={draft.description} maxLength={350} rows={3} onChange={(e) => setDraft({ ...draft, description: e.target.value })} className="mt-1 w-full border border-gray-300 rounded-lg px-3 py-2 text-sm font-normal" />
                  </label>
                  <label className="block text-xs font-semibold text-gray-600">Category
                    <select value={draft.category} onChange={(e) => setDraft({ ...draft, category: e.target.value })} className="mt-1 w-full border border-gray-300 rounded-lg px-3 py-2 text-sm font-normal bg-white">
                      {BOARD_CATEGORIES.map((c) => (<option key={c.key} value={c.key}>{c.label}</option>))}
                    </select>
                  </label>
                  <label className="block text-xs font-semibold text-gray-600">Link (http/https, optional if contact info is set)
                    <input value={draft.linkUrl} maxLength={500} placeholder="https://..." onChange={(e) => setDraft({ ...draft, linkUrl: e.target.value })} className="mt-1 w-full border border-gray-300 rounded-lg px-3 py-2 text-sm font-normal" />
                  </label>
                  <label className="block text-xs font-semibold text-gray-600">Contact info (120 max)
                    <input value={draft.contactInfo} maxLength={120} onChange={(e) => setDraft({ ...draft, contactInfo: e.target.value })} className="mt-1 w-full border border-gray-300 rounded-lg px-3 py-2 text-sm font-normal" />
                  </label>
                  <label className="block text-xs font-semibold text-gray-600">Display name (40 max)
                    <input value={draft.displayName} maxLength={40} onChange={(e) => setDraft({ ...draft, displayName: e.target.value })} className="mt-1 w-full border border-gray-300 rounded-lg px-3 py-2 text-sm font-normal" />
                  </label>
                  <div className="flex gap-2">
                    <button onClick={() => saveEdit(p.id)} disabled={saving} className="bg-green-700 hover:bg-green-800 disabled:opacity-50 text-white text-sm font-semibold px-4 py-2 rounded-lg">{saving ? "Saving..." : "Save changes"}</button>
                    <button onClick={() => setEditingId(null)} disabled={saving} className="border border-gray-200 hover:bg-gray-50 text-gray-700 text-sm font-semibold px-4 py-2 rounded-lg">Cancel</button>
                  </div>
                </div>
              ) : p.status !== "rejected" && (
                <div className="mt-3">
                  <button onClick={() => startEdit(p)} className="border border-gray-200 hover:bg-gray-50 text-gray-700 text-sm font-semibold px-4 py-2 rounded-lg">Edit text &amp; link</button>
                </div>
              )}
              {(p.status === "pending_approval" || p.status === "active") && (
                <div className="flex gap-2 mt-4">
                  {p.status === "pending_approval" && (
                    <button
                      onClick={() => act(p.id, "approve")}
                      className="bg-green-700 hover:bg-green-800 text-white text-sm font-semibold px-4 py-2 rounded-lg"
                    >
                      Approve (start {boardRunWeeksLabel(p.runWeeks || 1)} run)
                    </button>
                  )}
                  {isExpired && (
                    <button
                      onClick={() => act(p.id, "reup")}
                      className="bg-green-700 hover:bg-green-800 text-white text-sm font-semibold px-4 py-2 rounded-lg"
                    >
                      Re-up (run again · 7 days)
                    </button>
                  )}
                  {p.status === "active" && !isExpired && adminEmail && p.email.toLowerCase() === adminEmail.toLowerCase() && (
                    <button
                      onClick={() => act(p.id, "expire")}
                      className="border border-gray-200 hover:bg-gray-50 text-gray-700 text-sm font-semibold px-4 py-2 rounded-lg"
                    >
                      Expire now
                    </button>
                  )}
                  <button
                    onClick={() => act(p.id, "reject")}
                    className="border border-gray-200 hover:bg-gray-50 text-gray-700 text-sm font-semibold px-4 py-2 rounded-lg"
                  >
                    Reject{ p.status === "pending_approval" ? ` + refund $${(p.amountCents / 100).toFixed(0)}` : ""}
                  </button>
                </div>
              )}
            </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
