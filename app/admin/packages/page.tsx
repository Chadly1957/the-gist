"use client";

import { useEffect, useState } from "react";
import { workspaceFetch } from "@/lib/workspace-client";

// Admin > Packages: Decatur package applications and the manual
// placement calendar. Chad checks capacity here before invoicing an
// applicant through Admin > Sponsors. One featured and one compact
// per issue; the API enforces capacity, separation, word limits, and
// monthly package counts.

interface Application {
  id: string;
  packageKey: string;
  businessName: string;
  contactName: string;
  email: string;
  category: string | null;
  goal: string | null;
  offer: string | null;
  desiredStart: string | null;
  assetsReady: boolean;
  status: string;
  createdAt: string;
}
interface Entry {
  id: string;
  businessName: string;
  packageKey: string | null;
  format: string;
  date: string;
  headline: string | null;
  body: string;
  status: string;
  actionCode: string | null;
  actionCount: number;
}
interface Summary {
  businessName: string;
  promisedFeatured: number;
  deliveredFeatured: number;
  promisedCompact: number;
  deliveredCompact: number;
  actions: number;
  clicks: Record<string, number>;
}

const PACKAGE_LABELS: Record<string, string> = {
  local_visibility: "Local Visibility $59/mo",
  customer_action: "Customer Action $149/mo",
  presenting_partner: "Presenting Partner $299/mo",
  compact_single: "Solo Spotlight $10",
  featured_single: "Single Featured Ad $25",
  offer_wall: "Welcome Offer Wall $20/mo",
};

export default function PackagesAdminPage() {
  const [month, setMonth] = useState(new Date().toISOString().slice(0, 7));
  const [applications, setApplications] = useState<Application[]>([]);
  const [entries, setEntries] = useState<Entry[]>([]);
  const [summary, setSummary] = useState<Summary[]>([]);
  const [campaignDays, setCampaignDays] = useState<{ date: string; businessName: string }[]>([]);
  const [capacity, setCapacity] = useState<{ starredUsed: number; starredCap: number; presentingActive: number; presentingCap: number } | null>(null);
  const [notice, setNotice] = useState("");
  const [form, setForm] = useState({
    businessName: "", packageKey: "customer_action", format: "featured", date: "",
    headline: "", body: "", ctaLabel: "Learn More", ctaUrl: "", imageUrl: "", actionCode: "",
  });

  async function load(m = month) {
    const res = await workspaceFetch(`/api/admin/packages?month=${m}`);
    const data = await res.json().catch(() => ({}));
    if (!res.ok) { setNotice(data.error || "Could not load packages."); return; }
    setApplications(data.applications || []);
    setEntries(data.entries || []);
    setSummary(data.summary || []);
    setCapacity(data.capacity || null);
    setCampaignDays(data.campaignDays || []);
  }
  useEffect(() => { load(month); /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, [month]);

  async function patch(kind: string, id: string, extra: Record<string, unknown>) {
    setNotice("");
    const res = await workspaceFetch("/api/admin/packages", {
      method: "PATCH", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ kind, id, ...extra }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) { setNotice(data.error || "Something went wrong."); return; }
    load();
  }

  async function addEntry(e: React.FormEvent) {
    e.preventDefault();
    setNotice("");
    const res = await workspaceFetch("/api/admin/packages", {
      method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(form),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) { setNotice(data.error || "Could not add placement."); return; }
    setForm({ ...form, headline: "", body: "", date: "" });
    setNotice("Placement scheduled. It renders automatically in that issue and marks itself delivered when the issue sends.");
    load(form.date.slice(0, 7) || month);
  }

  async function removeEntry(id: string) {
    if (!confirm("Remove this scheduled placement?")) return;
    await workspaceFetch(`/api/admin/packages?id=${id}`, { method: "DELETE" });
    load();
  }

  const days = (() => {
    const [y, m] = month.split("-").map(Number);
    const count = new Date(y, m, 0).getDate();
    return Array.from({ length: count }, (_, i) => `${month}-${String(i + 1).padStart(2, "0")}`);
  })();
  const inputCls = "w-full border border-gray-300 rounded-lg px-3 py-2 text-sm";

  return (
    <div className="p-6 max-w-6xl mx-auto">
      <h1 className="text-2xl font-extrabold mb-1">Packages</h1>
      <p className="text-sm text-gray-500 mb-4">
        Decatur advertising packages sell by application. Check this calendar and the category, then invoice
        through Admin, Sponsors. One featured ad and one solo spotlight listing per issue; a client never has both on the same date. A solo spotlight is the client's Community Partner listing on its own in the newsletter.
        {capacity && <> Starred spots used: {capacity.starredUsed} of {capacity.starredCap}. Presenting Partners: {capacity.presentingActive} of {capacity.presentingCap}.</>}
      </p>
      {notice && <p className="mb-4 text-sm bg-amber-50 border border-amber-200 rounded-lg px-4 py-3">{notice}</p>}

      <h2 className="text-lg font-bold mt-6 mb-3">Applications</h2>
      {applications.length === 0 ? (
        <p className="text-sm text-gray-500">No package applications yet. They arrive from the sponsor page form and land here plus your inbox.</p>
      ) : (
        <div className="space-y-3">
          {applications.map((a) => (
            <div key={a.id} className="border border-gray-200 rounded-xl p-4 bg-white">
              <div className="flex flex-wrap items-center gap-3">
                <strong>{a.businessName}</strong>
                <span className="text-xs bg-green-50 border border-green-200 rounded-full px-2 py-0.5">{PACKAGE_LABELS[a.packageKey] || a.packageKey}</span>
                <span className="text-xs text-gray-500">{a.contactName} · {a.email}</span>
                <select value={a.status} onChange={(e) => patch("application", a.id, { status: e.target.value })} className="ml-auto border border-gray-300 rounded-lg px-2 py-1 text-sm">
                  {["new", "approved", "invoiced", "active", "declined", "ended"].map((s) => <option key={s} value={s}>{s}</option>)}
                </select>
              </div>
              <p className="text-sm text-gray-600 mt-2">
                {a.category && <>Category: {a.category}. </>}
                {a.desiredStart && <>Desired start: {a.desiredStart}. </>}
                Assets ready: {a.assetsReady ? "yes" : "not yet"}.
                {a.goal && <><br />Goal: {a.goal}</>}
                {a.offer && <><br />Offer: {a.offer}</>}
              </p>
            </div>
          ))}
        </div>
      )}

      <div className="flex items-center gap-3 mt-10 mb-3">
        <h2 className="text-lg font-bold">Placement calendar</h2>
        <input type="month" value={month} onChange={(e) => setMonth(e.target.value)} className="border border-gray-300 rounded-lg px-2 py-1 text-sm" />
      </div>
      <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-7 gap-2">
        {days.map((day) => {
          const featured = entries.find((e) => e.date === day && e.format === "featured" && e.status !== "cancelled");
          const campaign = campaignDays.find((c) => c.date === day);
          const compact = entries.find((e) => e.date === day && e.format === "compact" && e.status !== "cancelled");
          return (
            <div key={day} className="border border-gray-200 rounded-lg p-2 bg-white min-h-[76px]">
              <p className="text-xs font-bold text-gray-500">{Number(day.slice(8))}</p>
              <p className="text-[11px] mt-1">{featured ? <>Featured: <strong>{featured.businessName}</strong>{featured.status === "delivered" ? " (sent)" : ""}</> : campaign ? <>Featured campaign: <strong>{campaign.businessName}</strong></> : <span className="text-gray-400">Featured open</span>}</p>
              <p className="text-[11px]">{compact ? <>Spotlight: <strong>{compact.businessName}</strong>{compact.status === "delivered" ? " (sent)" : ""}</> : <span className="text-gray-400">Spotlight open</span>}</p>
            </div>
          );
        })}
      </div>

      <h2 className="text-lg font-bold mt-10 mb-3">Schedule a placement</h2>
      <form onSubmit={addEntry} className="grid sm:grid-cols-2 gap-3 border border-gray-200 rounded-xl p-4 bg-white">
        <input required placeholder="Business name" value={form.businessName} onChange={(e) => setForm({ ...form, businessName: e.target.value })} className={inputCls} />
        <select value={form.packageKey} onChange={(e) => setForm({ ...form, packageKey: e.target.value })} className={inputCls}>
          {Object.entries(PACKAGE_LABELS).filter(([k]) => k !== "offer_wall").map(([k, v]) => <option key={k} value={k}>{v}</option>)}
        </select>
        <select value={form.format} onChange={(e) => setForm({ ...form, format: e.target.value })} className={inputCls}>
          <option value="featured">Featured ad (up to 70 words, after the intro)</option>
          <option value="compact">Solo spotlight listing (their Community Partner listing on its own, up to 30 words, before the Board)</option>
        </select>
        <input required type="date" value={form.date} onChange={(e) => setForm({ ...form, date: e.target.value })} className={inputCls} />
        <input placeholder="Headline (featured only, defaults to business name)" value={form.headline} onChange={(e) => setForm({ ...form, headline: e.target.value })} className={inputCls} />
        <input placeholder="Destination link https://..." value={form.ctaUrl} onChange={(e) => setForm({ ...form, ctaUrl: e.target.value })} className={inputCls} />
        <textarea required rows={3} placeholder="Ad copy" value={form.body} onChange={(e) => setForm({ ...form, body: e.target.value })} className={`${inputCls} sm:col-span-2`} />
        <input placeholder="Button label" value={form.ctaLabel} onChange={(e) => setForm({ ...form, ctaLabel: e.target.value })} className={inputCls} />
        <input placeholder="Image or logo URL (featured only)" value={form.imageUrl} onChange={(e) => setForm({ ...form, imageUrl: e.target.value })} className={inputCls} />
        <input placeholder="Redemption code for action tracking (optional)" value={form.actionCode} onChange={(e) => setForm({ ...form, actionCode: e.target.value })} className={inputCls} />
        <button className="bg-green-700 text-white font-semibold rounded-lg px-4 py-2 text-sm">Schedule placement</button>
      </form>

      <h2 className="text-lg font-bold mt-10 mb-3">Ledger and monthly report, {month}</h2>
      {summary.length === 0 ? (
        <p className="text-sm text-gray-500">No placements scheduled this month yet.</p>
      ) : summary.map((s) => (
        <div key={s.businessName} className="border border-gray-200 rounded-xl p-4 bg-white mb-3">
          <strong>{s.businessName}</strong>
          <p className="text-sm text-gray-600 mt-1">
            Featured delivered {s.deliveredFeatured} of {s.promisedFeatured} promised. Solo spotlights delivered {s.deliveredCompact} of {s.promisedCompact} promised.
            Confirmed actions: {s.actions}. Recorded clicks (totals, not unique people):{" "}
            {Object.entries(s.clicks).length ? Object.entries(s.clicks).map(([t, c]) => `${t} ${c}`).join(", ") : "none recorded yet"}.
          </p>
        </div>
      ))}
      <div className="space-y-2 mt-4">
        {entries.map((e) => (
          <div key={e.id} className="flex flex-wrap items-center gap-3 text-sm border border-gray-100 rounded-lg px-3 py-2 bg-white">
            <span className="font-semibold">{e.date}</span>
            <span className="capitalize">{e.format}</span>
            <span>{e.businessName}</span>
            <span className="text-gray-500 truncate max-w-[320px]">{e.headline || e.body}</span>
            <select value={e.status} onChange={(ev) => patch("entry", e.id, { status: ev.target.value })} className="ml-auto border border-gray-300 rounded-lg px-2 py-1">
              {["scheduled", "delivered", "missed", "credited", "cancelled"].map((s) => <option key={s} value={s}>{s}</option>)}
            </select>
            <label className="text-xs text-gray-500">Actions
              <input type="number" min={0} defaultValue={e.actionCount} onBlur={(ev) => patch("entry", e.id, { actionCount: Number(ev.target.value) })} className="w-16 ml-1 border border-gray-300 rounded-lg px-2 py-1" />
            </label>
            {e.status === "scheduled" && <button onClick={() => removeEntry(e.id)} className="text-red-600 text-xs font-semibold">Remove</button>}
          </div>
        ))}
      </div>
    </div>
  );
}
