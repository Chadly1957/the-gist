"use client";

import { useEffect, useState } from "react";
import { workspaceFetch } from "@/lib/workspace-client";

// Admin > Packages: applications, entitlement ledger, placement
// calendar with scheduler proposals, creative intake, Offer Wall
// queue, make-good queue, and monthly report drafts. Chad approves
// every application, accepts every proposed schedule, approves Offer
// Wall suitability and creative, and sends every report and reminder
// himself. Automation holds inventory, grants entitlements on
// payment, proposes dates, and drafts the paperwork.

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
  packageClientId: string | null;
  cycleMonth: string | null;
  source: string;
  notes: string | null;
  editStatus?: string;
  pendingHeadline?: string | null;
  pendingBody?: string | null;
  pendingCtaLabel?: string | null;
  pendingCtaUrl?: string | null;
  pendingImageUrl?: string | null;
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
interface ClientView {
  id: string;
  packageKey: string;
  businessName: string;
  contactName: string;
  email: string;
  category: string | null;
  status: string;
  currentPeriodStart: string | null;
  currentPeriodEnd: string | null;
  cancelAtPeriodEnd: boolean;
  holdExpiresAt: string | null;
  premiumSubscriptionId: string | null;
  premiumGrantedByPackage: boolean;
  starredSubscriptionId: string | null;
  starredGrantedByPackage: boolean;
  entitlementNote: string | null;
  offerWallStatus: string;
  offerWallText: string | null;
  goal: string | null;
  offer: string | null;
  destinationUrl: string | null;
  actionCode: string | null;
  imageUrl: string | null;
  variationAHeadline: string | null;
  variationABody: string | null;
  variationBHeadline: string | null;
  variationBBody: string | null;
  variationCHeadline: string | null;
  variationCBody: string | null;
  variationDHeadline: string | null;
  variationDBody: string | null;
  approvalStatus: string;
  approvalRound: number;
  refreshesUsed: number;
  refreshAllowance: number;
  assetDeadline: string | null;
  reviewStatus: string;
  reviewBookedFor: string | null;
  intakeUrl: string;
  credits: {
    featuredAllowance: number;
    compactAllowance: number;
    featuredProposed: number;
    compactProposed: number;
    featuredScheduled: number;
    compactScheduled: number;
    featuredDelivered: number;
    compactDelivered: number;
    featuredMissed: number;
    compactMissed: number;
    featuredCredited: number;
    compactCredited: number;
  };
  clicks: Record<string, number>;
  assetReminderDraft: string | null;
  reviewReminderDraft: string | null;
}
interface Report {
  id: string;
  packageClientId: string;
  businessName: string;
  cycleMonth: string;
  body: string;
  status: string;
}
interface LedgerEvent {
  id: string;
  businessName: string;
  kind: string;
  detail: string;
  createdAt: string;
}

const PACKAGE_LABELS: Record<string, string> = {
  local_visibility: "Local Visibility $59/mo",
  customer_action: "Customer Action $149/mo",
  presenting_partner: "Presenting Partner $299/mo",
  compact_single: "Solo Spotlight $10",
  featured_single: "Single Featured Ad $25",
  offer_wall: "Welcome Offer Wall $20/mo",
};

const STATUS_LABELS: Record<string, string> = {
  pending_payment: "Invoice pending, inventory held",
  active: "Active",
  past_due: "Past due, benefits through paid period",
  cancelled: "Cancelled, benefits through paid period",
  ended: "Ended",
  hold_expired: "Hold expired, inventory released",
};

export default function PackagesAdminPage() {
  const [month, setMonth] = useState(new Date().toISOString().slice(0, 7));
  const [applications, setApplications] = useState<Application[]>([]);
  const [entries, setEntries] = useState<Entry[]>([]);
  const [summary, setSummary] = useState<Summary[]>([]);
  const [clients, setClients] = useState<ClientView[]>([]);
  const [reports, setReports] = useState<Report[]>([]);
  const [ledgerEvents, setLedgerEvents] = useState<LedgerEvent[]>([]);
  const [makeGoodQueue, setMakeGoodQueue] = useState<Entry[]>([]);
  const [campaignDays, setCampaignDays] = useState<{ date: string; businessName: string }[]>([]);
  const [capacity, setCapacity] = useState<{
    starredUsed: number;
    starredCap: number;
    presentingActive: number;
    presentingCap: number;
    offerWallApproved: number;
    offerWallCap: number;
  } | null>(null);
  const [reviewBookingUrl, setReviewBookingUrl] = useState("");
  const [notice, setNotice] = useState("");
  const [intakeDrafts, setIntakeDrafts] = useState<Record<string, Record<string, string>>>({});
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
    setClients(data.clients || []);
    setReports(data.reports || []);
    setLedgerEvents(data.ledgerEvents || []);
    setMakeGoodQueue(data.makeGoodQueue || []);
    setCapacity(data.capacity || null);
    setCampaignDays(data.campaignDays || []);
    setReviewBookingUrl(data.reviewBookingUrl || "");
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

  async function act(action: string, extra: Record<string, unknown>, doneMessage?: string) {
    setNotice("");
    const res = await workspaceFetch("/api/admin/packages", {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action, ...extra }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) { setNotice(data.error || "Something went wrong."); return false; }
    if (doneMessage) setNotice(doneMessage);
    load();
    return true;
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
    if (!confirm("Remove this placement?")) return;
    await workspaceFetch(`/api/admin/packages?id=${id}`, { method: "DELETE" });
    load();
  }

  function copyText(text: string, label: string) {
    if (navigator.clipboard) {
      navigator.clipboard.writeText(text).then(() => setNotice(`${label} copied. Paste it into your email; nothing was sent.`));
    } else {
      setNotice("Clipboard unavailable here. Select the text and copy it manually.");
    }
  }

  function intakeValue(client: ClientView, key: string): string {
    const draft = intakeDrafts[client.id];
    if (draft && key in draft) return draft[key];
    const v = (client as unknown as Record<string, unknown>)[key];
    return typeof v === "string" ? v : "";
  }
  function setIntakeValue(client: ClientView, key: string, value: string) {
    setIntakeDrafts({
      ...intakeDrafts,
      [client.id]: { ...(intakeDrafts[client.id] || {}), [key]: value },
    });
  }
  async function saveIntake(client: ClientView) {
    const keys = [
      "goal", "offer", "destinationUrl", "actionCode", "imageUrl", "offerWallText",
      "variationAHeadline", "variationABody", "variationBHeadline", "variationBBody",
      "variationCHeadline", "variationCBody", "variationDHeadline", "variationDBody",
    ];
    const payload: Record<string, unknown> = { clientId: client.id };
    for (const key of keys) payload[key] = intakeValue(client, key);
    const ok = await act("save_intake", payload, "Intake saved.");
    if (ok) {
      const next = { ...intakeDrafts };
      delete next[client.id];
      setIntakeDrafts(next);
    }
  }

  const days = (() => {
    const [y, m] = month.split("-").map(Number);
    const count = new Date(y, m, 0).getDate();
    return Array.from({ length: count }, (_, i) => `${month}-${String(i + 1).padStart(2, "0")}`);
  })();
  const inputCls = "w-full border border-gray-300 rounded-lg px-3 py-2 text-sm";
  const btnCls = "border border-green-700 text-green-800 font-semibold rounded-lg px-3 py-1.5 text-xs";
  const primaryBtnCls = "bg-green-700 text-white font-semibold rounded-lg px-3 py-1.5 text-xs";

  return (
    <div className="p-6 max-w-6xl mx-auto">
      <h1 className="text-2xl font-extrabold mb-1">Packages</h1>
      <p className="text-sm text-gray-500 mb-4">
        Decatur packages sell by application. Approve the application, then invoice through Admin,
        Sponsors: the invoice holds the inventory, payment grants Premium (and Starred for
        Presenting), and the scheduler proposes placement dates here for your one-click accept.
        One featured ad and one solo spotlight per issue; a client never has both on the same date.
        {capacity && <> Starred spots used: {capacity.starredUsed} of {capacity.starredCap}. Presenting Partners held or active: {capacity.presentingActive} of {capacity.presentingCap}. Offer Wall approved: {capacity.offerWallApproved} of {capacity.offerWallCap}.</>}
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

      <h2 className="text-lg font-bold mt-10 mb-3">Package clients and entitlements</h2>
      {clients.length === 0 ? (
        <p className="text-sm text-gray-500">
          No package clients yet. When you send a package invoice from Admin, Sponsors, the client
          appears here with inventory held; payment turns entitlements on automatically.
        </p>
      ) : clients.map((c) => {
        const report = reports.find((r) => r.packageClientId === c.id);
        const proposedCount = c.credits.featuredProposed + c.credits.compactProposed;
        return (
          <div key={c.id} className="border border-gray-200 rounded-xl p-4 bg-white mb-4">
            <div className="flex flex-wrap items-center gap-3">
              <strong>{c.businessName}</strong>
              <span className="text-xs bg-green-50 border border-green-200 rounded-full px-2 py-0.5">{PACKAGE_LABELS[c.packageKey] || c.packageKey}</span>
              <span className="text-xs font-semibold">{STATUS_LABELS[c.status] || c.status}</span>
              <span className="text-xs text-gray-500">{c.contactName} · {c.email}{c.category ? ` · ${c.category}` : ""}</span>
            </div>
            <p className="text-sm text-gray-600 mt-2">
              {c.currentPeriodEnd && <>Paid through {c.currentPeriodEnd.slice(0, 10)}{c.cancelAtPeriodEnd ? " (cancels after)" : ""}. </>}
              {c.status === "pending_payment" && c.holdExpiresAt && <>Hold expires {c.holdExpiresAt.slice(0, 10)}. </>}
              Premium: {c.premiumSubscriptionId ? (c.premiumGrantedByPackage ? "granted by package" : "standalone subscription linked") : "not granted yet"}.
              {c.packageKey === "presenting_partner" && <> Starred: {c.starredSubscriptionId ? (c.starredGrantedByPackage ? "granted by package, 1 of 5 pool spots" : "standalone subscription linked") : "not granted yet"}.</>}
              {" "}Offer Wall: {c.offerWallStatus.replace(/_/g, " ")}.
              {c.assetDeadline && <> Asset deadline: {c.assetDeadline}.</>}
              {" "}Creative: {c.approvalStatus.replace(/_/g, " ")} (approval rounds used: {c.approvalRound}, refreshes {c.refreshesUsed} of {c.refreshAllowance}).
              {c.packageKey === "presenting_partner" && <> Review: {c.reviewStatus.replace(/_/g, " ")}{c.reviewBookedFor ? ` (${c.reviewBookedFor})` : ""}.</>}
            </p>
            {c.entitlementNote && (
              <p className="text-sm bg-amber-50 border border-amber-200 rounded-lg px-3 py-2 mt-2">{c.entitlementNote}</p>
            )}
            <p className="text-sm text-gray-600 mt-2">
              Credits for {month}: featured {c.credits.featuredDelivered} delivered, {c.credits.featuredScheduled} scheduled, {c.credits.featuredProposed} proposed of {c.credits.featuredAllowance}.
              Solo spotlights {c.credits.compactDelivered} delivered, {c.credits.compactScheduled} scheduled, {c.credits.compactProposed} proposed of {c.credits.compactAllowance}.
              {(c.credits.featuredMissed + c.credits.compactMissed) > 0 && <> Missed: {c.credits.featuredMissed + c.credits.compactMissed}.</>}
              {(c.credits.featuredCredited + c.credits.compactCredited) > 0 && <> Credited: {c.credits.featuredCredited + c.credits.compactCredited}.</>}
              {" "}Recorded clicks this month (totals, not unique people):{" "}
              {Object.entries(c.clicks).length ? Object.entries(c.clicks).map(([t, n]) => `${t} ${n}`).join(", ") : "none yet"}.
            </p>

            <div className="flex flex-wrap gap-2 mt-3">
              <button className={btnCls} onClick={() => act("propose_schedule", { clientId: c.id, month }, `Proposed ${month} dates for ${c.businessName}. Review them on the calendar, then accept.`)}>
                Propose {month} dates
              </button>
              {proposedCount > 0 && (
                <button className={primaryBtnCls} onClick={() => act("accept_proposal", { clientId: c.id, month }, "Proposal accepted. Placements are scheduled and will render in their issues.")}>
                  Accept {proposedCount} proposed placement(s)
                </button>
              )}
              <button className={btnCls} onClick={() => copyText(c.intakeUrl, "Intake link")}>Copy client intake link</button>
              <button className={btnCls} onClick={() => act("sync_entitlements", { clientId: c.id }, "Entitlements synced.")}>Sync entitlements</button>
              <button className={btnCls} onClick={() => act("generate_report", { clientId: c.id, month }, "Report draft generated below. Nothing was sent.")}>
                Generate {month} report draft
              </button>
              {c.assetReminderDraft && (
                <button className={btnCls} onClick={() => copyText(c.assetReminderDraft as string, "Asset reminder draft")}>Copy asset reminder draft</button>
              )}
              {c.reviewReminderDraft && (
                <button className={btnCls} onClick={() => copyText(c.reviewReminderDraft as string, "Review reminder draft")}>Copy review reminder draft</button>
              )}
              {c.status !== "ended" && (
                <button className="border border-red-300 text-red-700 font-semibold rounded-lg px-3 py-1.5 text-xs" onClick={() => { if (confirm(`End ${c.businessName}'s package now? Package-granted Premium/Starred stop and future placements cancel.`)) act("end_client", { clientId: c.id }, "Package ended."); }}>
                  End package
                </button>
              )}
            </div>

            <div className="grid sm:grid-cols-3 gap-3 mt-4">
              <label className="text-xs font-semibold text-gray-600">Offer Wall suitability
                <select value={c.offerWallStatus} onChange={(e) => patch("client", c.id, { offerWallStatus: e.target.value })} className="w-full border border-gray-300 rounded-lg px-2 py-1.5 text-sm mt-1">
                  {["awaiting_offer", "queued", "approved", "declined", "expired"].map((s) => <option key={s} value={s}>{s.replace(/_/g, " ")}</option>)}
                </select>
              </label>
              <label className="text-xs font-semibold text-gray-600">Creative approval
                <select value={c.approvalStatus} onChange={(e) => patch("client", c.id, { approvalStatus: e.target.value })} className="w-full border border-gray-300 rounded-lg px-2 py-1.5 text-sm mt-1">
                  {["not_started", "submitted", "changes_requested", "approved", "refresh_submitted"].map((s) => <option key={s} value={s}>{s.replace(/_/g, " ")}</option>)}
                </select>
              </label>
              {c.packageKey === "presenting_partner" && (
                <label className="text-xs font-semibold text-gray-600">Monthly review
                  <select value={c.reviewStatus} onChange={(e) => patch("client", c.id, { reviewStatus: e.target.value })} className="w-full border border-gray-300 rounded-lg px-2 py-1.5 text-sm mt-1">
                    {["not_booked", "booked", "completed"].map((s) => <option key={s} value={s}>{s.replace(/_/g, " ")}</option>)}
                  </select>
                </label>
              )}
            </div>
            {c.offerWallText && <p className="text-sm text-gray-600 mt-2">Offer Wall text: {c.offerWallText}</p>}
            {c.packageKey === "presenting_partner" && reviewBookingUrl && (
              <p className="text-xs text-gray-500 mt-1">Review booking link: {reviewBookingUrl}</p>
            )}

            <details className="mt-4">
              <summary className="text-sm font-semibold cursor-pointer">Creative intake (admin entry, mirrors the client form)</summary>
              <div className="grid sm:grid-cols-2 gap-3 mt-3">
                <input placeholder="Goal" value={intakeValue(c, "goal")} onChange={(e) => setIntakeValue(c, "goal", e.target.value)} className={inputCls} />
                <input placeholder="Offer (under 30 words doubles as solo copy)" value={intakeValue(c, "offer")} onChange={(e) => setIntakeValue(c, "offer", e.target.value)} className={inputCls} />
                <input placeholder="Destination link https://..." value={intakeValue(c, "destinationUrl")} onChange={(e) => setIntakeValue(c, "destinationUrl", e.target.value)} className={inputCls} />
                <input placeholder="Redemption code" value={intakeValue(c, "actionCode")} onChange={(e) => setIntakeValue(c, "actionCode", e.target.value)} className={inputCls} />
                <input placeholder="Image or logo URL" value={intakeValue(c, "imageUrl")} onChange={(e) => setIntakeValue(c, "imageUrl", e.target.value)} className={inputCls} />
                <input placeholder="Offer Wall bonus text" value={intakeValue(c, "offerWallText")} onChange={(e) => setIntakeValue(c, "offerWallText", e.target.value)} className={inputCls} />
                {[
                  ["variationAHeadline", "variationABody", c.packageKey === "local_visibility" ? "Solo spotlight message (30 words)" : "Campaign 1 variation A (70 words)"],
                  ["variationBHeadline", "variationBBody", "Campaign 1 variation B (70 words)"],
                  ["variationCHeadline", "variationCBody", "Campaign 2 variation A (70 words)"],
                  ["variationDHeadline", "variationDBody", "Campaign 2 variation B (70 words)"],
                ].filter(([, , label]) => c.packageKey === "presenting_partner" || !label.startsWith("Campaign 2"))
                  .filter(([, , label]) => c.packageKey !== "local_visibility" || label.startsWith("Solo"))
                  .map(([headlineKey, bodyKey, label]) => (
                    <div key={bodyKey} className="sm:col-span-2 border border-gray-100 rounded-lg p-3">
                      <p className="text-xs font-bold text-gray-600 mb-2">{label}</p>
                      <input placeholder="Headline" value={intakeValue(c, headlineKey)} onChange={(e) => setIntakeValue(c, headlineKey, e.target.value)} className={inputCls} />
                      <textarea rows={3} placeholder="Copy" value={intakeValue(c, bodyKey)} onChange={(e) => setIntakeValue(c, bodyKey, e.target.value)} className={`${inputCls} mt-2`} />
                    </div>
                  ))}
              </div>
              <div className="flex flex-wrap gap-2 mt-3">
                <button className={primaryBtnCls} onClick={() => saveIntake(c)}>Save intake</button>
                <button className={btnCls} onClick={() => act("request_refresh", { clientId: c.id }, "Refresh counted against this cycle.")}>Count a refresh</button>
                <button className={btnCls} onClick={() => act("reset_refreshes", { clientId: c.id }, "Refresh and approval counters reset for the new cycle.")}>Reset cycle counters</button>
              </div>
            </details>

            {report && (
              <details className="mt-4" open>
                <summary className="text-sm font-semibold cursor-pointer">
                  {month} report draft ({report.status}). Chad approves and sends; nothing auto-sends.
                </summary>
                <textarea
                  rows={16}
                  defaultValue={report.body}
                  key={report.id + report.body.length}
                  onBlur={(e) => { if (e.target.value !== report.body) patch("report", report.id, { body: e.target.value }); }}
                  className={`${inputCls} mt-3 font-mono text-xs`}
                />
                <div className="flex flex-wrap gap-2 mt-2">
                  <button className={btnCls} onClick={() => copyText(report.body, "Report draft")}>Copy report</button>
                  {report.status !== "approved" && (
                    <button className={primaryBtnCls} onClick={() => patch("report", report.id, { status: "approved" })}>Approve report</button>
                  )}
                </div>
              </details>
            )}
          </div>
        );
      })}

      {makeGoodQueue.length > 0 && (
        <>
          <h2 className="text-lg font-bold mt-10 mb-3">Make-good queue</h2>
          <p className="text-sm text-gray-500 mb-3">
            Promised placements that did not mark delivered. Propose a make-good date or credit the
            placement. Nothing changes until you pick one.
          </p>
          <div className="space-y-2">
            {makeGoodQueue.map((e) => (
              <div key={e.id} className="flex flex-wrap items-center gap-3 text-sm border border-amber-200 rounded-lg px-3 py-2 bg-amber-50">
                <span className="font-semibold">{e.date}</span>
                <span className="capitalize">{e.format}</span>
                <span>{e.businessName}</span>
                <span className="text-gray-500">{e.status}</span>
                <span className="ml-auto flex gap-2">
                  <button className={btnCls} onClick={() => act("make_good", { entryId: e.id }, "Make-good date proposed. Accept it from the client card or the ledger.")}>Propose make-good</button>
                  <button className={btnCls} onClick={() => act("credit_entry", { entryId: e.id }, "Placement credited.")}>Credit it</button>
                  <button className={btnCls} onClick={() => patch("entry", e.id, { status: "delivered" })}>It did run</button>
                </span>
              </div>
            ))}
          </div>
        </>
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
          const tag = (e?: Entry) => e ? (e.status === "delivered" ? " (sent)" : e.status === "proposed" ? " (proposed)" : "") : "";
          return (
            <div key={day} className="border border-gray-200 rounded-lg p-2 bg-white min-h-[76px]">
              <p className="text-xs font-bold text-gray-500">{Number(day.slice(8))}</p>
              <p className="text-[11px] mt-1">{featured ? <>Featured: <strong>{featured.businessName}</strong>{tag(featured)}</> : campaign ? <>Featured campaign: <strong>{campaign.businessName}</strong></> : <span className="text-gray-400">Featured open</span>}</p>
              <p className="text-[11px]">{compact ? <>Spotlight: <strong>{compact.businessName}</strong>{tag(compact)}</> : <span className="text-gray-400">Spotlight open</span>}</p>
            </div>
          );
        })}
      </div>

      <h2 className="text-lg font-bold mt-10 mb-3">Schedule a placement manually</h2>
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

      <h2 className="text-lg font-bold mt-10 mb-3">Ledger, {month}</h2>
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
            <span className="text-xs text-gray-400">{e.source.replace(/_/g, " ")}</span>
            <span className="text-gray-500 truncate max-w-[320px]">{e.headline || e.body}</span>
            <select value={e.status} onChange={(ev) => patch("entry", e.id, { status: ev.target.value })} className="ml-auto border border-gray-300 rounded-lg px-2 py-1">
              {["proposed", "scheduled", "delivered", "missed", "credited", "cancelled"].map((s) => <option key={s} value={s}>{s}</option>)}
            </select>
            <label className="text-xs text-gray-500">Actions
              <input type="number" min={0} defaultValue={e.actionCount} onBlur={(ev) => patch("entry", e.id, { actionCount: Number(ev.target.value) })} className="w-16 ml-1 border border-gray-300 rounded-lg px-2 py-1" />
            </label>
            {(e.status === "scheduled" || e.status === "proposed") && <button onClick={() => removeEntry(e.id)} className="text-red-600 text-xs font-semibold">Remove</button>}
            {e.editStatus === "pending" && e.pendingBody && (
              <div className="w-full bg-amber-50 border border-amber-200 rounded-lg p-3">
                <p className="text-xs font-bold text-amber-900">Client edit awaiting your approval</p>
                <p className="text-sm text-gray-700 mt-1"><strong>{e.pendingHeadline || "(no headline)"}</strong> {e.pendingBody}</p>
                <p className="text-xs text-gray-500 mt-1">Button: {e.pendingCtaLabel || "(none)"} {e.pendingCtaUrl || ""} · Image: {e.pendingImageUrl || "(none)"}</p>
                <p className="text-xs text-gray-400 mt-1">Live now: {e.headline || "(no headline)"} {e.body}</p>
                <div className="flex gap-2 mt-2">
                  <button className={primaryBtnCls} onClick={() => act("review_placement_edit", { entryId: e.id, decision: "approve" }, "Client edit approved and live on that placement.")}>Approve edit</button>
                  <button className={btnCls} onClick={() => act("review_placement_edit", { entryId: e.id, decision: "reject" }, "Client edit rejected; live ad unchanged.")}>Reject</button>
                </div>
              </div>
            )}
          </div>
        ))}
      </div>

      {ledgerEvents.length > 0 && (
        <>
          <h2 className="text-lg font-bold mt-10 mb-3">Fulfillment activity</h2>
          <div className="space-y-1">
            {ledgerEvents.map((ev) => (
              <p key={ev.id} className="text-xs text-gray-500">
                {ev.createdAt.slice(0, 16).replace("T", " ")} · <strong>{ev.businessName}</strong> · {ev.kind.replace(/_/g, " ")}: {ev.detail}
              </p>
            ))}
          </div>
        </>
      )}
    </div>
  );
}
