"use client";

// Portal package section (Dec 2026): a business sees its package status,
// entitlements, assigned ads (and can propose edits Chad approves), and
// can apply for a package without leaving the portal. Decatur pricing
// only renders when the server sent a catalog; Effingham portals get the
// launching-in-Decatur-first state with no Decatur prices.
import { useState } from "react";
import { workspaceFetch } from "@/lib/workspace-client";

export interface PortalPlacement {
  id: string;
  packageClientId: string | null;
  packageName: string | null;
  format: string;
  formatLabel: string;
  date: string;
  headline: string | null;
  body: string;
  ctaLabel: string | null;
  ctaUrl: string | null;
  imageUrl: string | null;
  status: string;
  actionCode: string | null;
  actionCount: number;
  editable: boolean;
  editStatus: string;
  pending: {
    headline: string | null;
    body: string | null;
    ctaLabel: string | null;
    ctaUrl: string | null;
    imageUrl: string | null;
  } | null;
}

export interface PortalPackageState {
  isDecatur: boolean;
  catalog: Array<{
    key: string;
    slug: string;
    name: string;
    priceCents: number;
    goal: string;
    tagline: string;
    featuredPerMonth: number;
    compactPerMonth: number;
    starred: boolean;
    creative: string;
    refreshes: string;
    reporting: string;
    badge: string | null;
    recommended: boolean;
    monthlyReview: boolean;
  }>;
  capacity: {
    presentingCap: number;
    presentingTaken: number;
    presentingLeft: number;
    presentingCategoriesTaken: string[];
  } | null;
  reviewBookingUrl: string;
  clients: Array<{
    id: string;
    packageKey: string;
    packageName: string;
    priceCents: number | null;
    status: string;
    category: string | null;
    currentPeriodEnd: string | null;
    cancelAtPeriodEnd: boolean;
    holdExpiresAt: string | null;
    starredIncluded: boolean;
    featuredPerMonth: number;
    compactPerMonth: number;
    scheduledThisCycle: { featured: number; compact: number; delivered: number };
    offerWallStatus: string;
    offerWallText: string | null;
    approvalStatus: string;
    refreshesUsed: number;
    refreshesPerMonth: number;
    assetDeadline: string | null;
    intakePath: string;
    reviewStatus: string;
    reviewBookedFor: string | null;
  }>;
  applications: Array<{
    id: string;
    packageKey: string;
    packageName: string;
    status: string;
    desiredStart: string | null;
    createdAt: string;
  }>;
  placements: PortalPlacement[];
}

const STATUS_COPY: Record<string, string> = {
  pending_payment: "Invoice sent, waiting on payment. Your spots are held while it is open.",
  active: "Active. Your placements below are being scheduled and delivered each month.",
  past_due: "Payment past due. Your benefits keep running while Stripe retries; check your invoice email.",
  cancelled: "Cancelling. Benefits run through the end of your paid period.",
  ended: "Ended.",
  hold_expired: "The invoice hold expired. Apply again below if you still want in.",
};

const OFFER_WALL_COPY: Record<string, string> = {
  awaiting_offer: "Welcome Offer Wall bonus: waiting on your offer text. Add it in your creative intake or reply to Chad.",
  queued: "Welcome Offer Wall bonus: in the queue for a quick suitability check.",
  approved: "Welcome Offer Wall bonus: approved and shown to new subscribers after signup.",
  declined: "Welcome Offer Wall bonus: not running. Reply to Chad with a different offer if you have one.",
  expired: "Welcome Offer Wall bonus: expired with the package.",
};

function fmtDate(iso: string | null): string {
  if (!iso) return "";
  return new Date(iso).toLocaleDateString(undefined, {
    month: "short",
    day: "numeric",
    year: "numeric",
  });
}

const inputCls =
  "w-full border border-gray-300 rounded-lg px-3 py-2 text-base sm:text-sm focus:outline-none focus:ring-2 focus:ring-green-500";

export default function PortalPackage({
  state,
  token,
  onRefresh,
}: {
  state: PortalPackageState;
  token: string;
  onRefresh: () => void;
}) {
  const [applyKey, setApplyKey] = useState<string | null>(null);
  const [applyForm, setApplyForm] = useState({ goal: "", offer: "", desiredStart: "", assetsReady: false });
  const [applyBusy, setApplyBusy] = useState(false);
  const [applyError, setApplyError] = useState("");
  const [applyDone, setApplyDone] = useState("");
  const [editing, setEditing] = useState<PortalPlacement | null>(null);
  const [editForm, setEditForm] = useState({ headline: "", body: "", ctaLabel: "", ctaUrl: "", imageUrl: "" });
  const [editBusy, setEditBusy] = useState(false);
  const [editError, setEditError] = useState("");
  const [editDone, setEditDone] = useState("");

  const liveClients = state.clients.filter((c) =>
    ["pending_payment", "active", "past_due", "cancelled"].includes(c.status)
  );
  const openApplications = state.applications.filter((a) =>
    ["new", "approved"].includes(a.status)
  );
  const upcoming = state.placements.filter((p) =>
    ["proposed", "scheduled"].includes(p.status)
  );
  const delivered = state.placements.filter((p) => p.status === "delivered");

  async function submitApplication(e: React.FormEvent) {
    e.preventDefault();
    if (!applyKey) return;
    setApplyBusy(true);
    setApplyError("");
    try {
      const res = await workspaceFetch("/api/sponsor/portal/package", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ token, action: "apply", packageKey: applyKey, ...applyForm }),
      });
      const data = await res.json();
      if (!res.ok) setApplyError(data.error || "Application failed.");
      else {
        setApplyDone(
          data.alreadyApplied
            ? "You already have an open application for this package. Chad has it."
            : "Application sent. Chad checks the placement calendar and category, then invoices you if it fits. Nothing has been charged."
        );
        setApplyKey(null);
        onRefresh();
      }
    } catch {
      setApplyError("Connection error.");
    }
    setApplyBusy(false);
  }

  function openEditor(p: PortalPlacement) {
    setEditing(p);
    setEditError("");
    setEditDone("");
    const src = p.pending && p.editStatus === "pending" ? p.pending : p;
    setEditForm({
      headline: src.headline || "",
      body: src.body || "",
      ctaLabel: src.ctaLabel || "",
      ctaUrl: src.ctaUrl || "",
      imageUrl: src.imageUrl || "",
    });
  }

  async function submitEdit(e: React.FormEvent) {
    e.preventDefault();
    if (!editing) return;
    setEditBusy(true);
    setEditError("");
    try {
      const res = await workspaceFetch("/api/sponsor/portal/package", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ token, action: "edit_placement", placementId: editing.id, ...editForm }),
      });
      const data = await res.json();
      if (!res.ok) setEditError(data.error || "Could not save that edit.");
      else {
        setEditDone("Edit sent for approval. Your live ad stays as-is until Chad approves the change.");
        setEditing(null);
        onRefresh();
      }
    } catch {
      setEditError("Connection error.");
    }
    setEditBusy(false);
  }

  if (!state.isDecatur) {
    return (
      <div className="bg-white rounded-xl border border-gray-200 p-5">
        <h2 className="text-sm font-bold text-gray-700 uppercase tracking-wide">Monthly Packages</h2>
        <p className="text-sm text-gray-600 mt-2">
          Monthly advertising packages are launching in Decatur first. Effingham packages are
          not open yet. Your free listing, Premium Directory, Starred, and campaign options
          above all still work here.
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Your package(s) */}
      {liveClients.map((c) => (
        <div key={c.id} className="bg-green-50 border border-green-200 rounded-xl p-5">
          <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
            <h2 className="text-lg font-bold text-green-900">Your Package: {c.packageName}</h2>
            {c.priceCents !== null && (
              <span className="text-sm font-semibold text-green-700">${c.priceCents / 100}/month</span>
            )}
            <span className="text-xs font-semibold px-2.5 py-1 rounded-full bg-white text-green-800 capitalize">
              {c.status.replace(/_/g, " ")}
            </span>
          </div>
          <p className="text-sm text-green-900 mt-2">{STATUS_COPY[c.status] || c.status}</p>
          <ul className="text-sm text-green-900 mt-3 space-y-1">
            <li>
              This month: {c.scheduledThisCycle.featured} of {c.featuredPerMonth} featured ads,{" "}
              {c.scheduledThisCycle.compact} of {c.compactPerMonth} solo spotlight listings
              scheduled ({c.scheduledThisCycle.delivered} delivered so far).
            </li>
            <li>Premium Directory Placement is included. Nothing extra to buy.</li>
            {c.starredIncluded && <li>Starred Community Partners, in every issue, is included.</li>}
            <li>{OFFER_WALL_COPY[c.offerWallStatus] || `Welcome Offer Wall: ${c.offerWallStatus}`}</li>
            <li>
              <a href={c.intakePath} className="underline font-medium">Open your creative intake</a>{" "}
              to update your goal, offer, links, and ad variations.
            </li>
            <li>
              Creative: {c.approvalStatus.replace(/_/g, " ")}
              {c.assetDeadline ? ` · assets due ${c.assetDeadline}` : ""} · refreshes used{" "}
              {c.refreshesUsed} of {c.refreshesPerMonth} this month.
            </li>
            {c.currentPeriodEnd && (
              <li>
                {c.cancelAtPeriodEnd || c.status === "cancelled"
                  ? `Runs through ${fmtDate(c.currentPeriodEnd)}.`
                  : `Current period ends ${fmtDate(c.currentPeriodEnd)}.`}
              </li>
            )}
            {c.status === "pending_payment" && c.holdExpiresAt && (
              <li>Your spots are held until {fmtDate(c.holdExpiresAt)} while the invoice is open. Find it under Payment History.</li>
            )}
            {c.packageKey === "presenting_partner" && (
              <li>
                Monthly review: {c.reviewStatus.replace(/_/g, " ")}
                {c.reviewBookedFor ? ` (${c.reviewBookedFor})` : ""}.{" "}
                <a href={state.reviewBookingUrl} target="_blank" rel="noopener noreferrer" className="underline font-medium">
                  Book your 20 minutes
                </a>
              </li>
            )}
          </ul>
        </div>
      ))}

      {/* Assigned ads */}
      {(upcoming.length > 0 || delivered.length > 0) && (
        <div>
          <h2 className="text-sm font-bold text-gray-700 mb-1 uppercase tracking-wide">Your Ads</h2>
          <p className="text-xs text-gray-500 mb-3">
            Ads assigned to your business. Edit the copy, link, or image on upcoming ads;
            Chad approves changes before they run. Dates are set by the placement calendar.
          </p>
          {editDone && <p className="text-sm text-green-700 font-medium mb-3">{editDone}</p>}
          <div className="space-y-2">
            {[...upcoming, ...delivered.slice(-6)].map((p) => (
              <div key={p.id} className="bg-white rounded-xl border border-gray-200 p-4">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-sm font-semibold text-gray-800">{p.date}</span>
                  <span className="text-xs text-gray-500">{p.formatLabel}</span>
                  {p.packageName && <span className="text-xs text-gray-400">{p.packageName}</span>}
                  <span className="text-xs font-semibold px-2 py-0.5 rounded-full bg-gray-100 text-gray-600 capitalize">
                    {p.status === "proposed" ? "scheduled (confirming)" : p.status}
                  </span>
                  {p.editStatus === "pending" && (
                    <span className="text-xs font-semibold px-2 py-0.5 rounded-full bg-amber-100 text-amber-800">
                      Edit awaiting approval
                    </span>
                  )}
                  {p.editable && (
                    <button
                      onClick={() => openEditor(p)}
                      className="ml-auto text-sm text-green-700 hover:underline font-medium px-2 py-2"
                    >
                      Edit ad
                    </button>
                  )}
                </div>
                {p.headline && <p className="text-sm font-semibold text-gray-800 mt-2">{p.headline}</p>}
                <p className="text-sm text-gray-600 mt-0.5">{p.body}</p>
                <p className="text-xs text-gray-400 mt-1">
                  {p.ctaLabel ? `${p.ctaLabel} · ` : ""}
                  {p.ctaUrl || "No button link"}
                  {p.actionCode ? ` · Code ${p.actionCode}` : ""}
                  {p.status === "delivered" && p.actionCount > 0
                    ? ` · ${p.actionCount} confirmed actions`
                    : ""}
                </p>
                {editing?.id === p.id && (
                  <form onSubmit={submitEdit} className="mt-4 space-y-3 border-t border-gray-100 pt-4">
                    <div>
                      <label className="block text-xs font-semibold text-gray-600 mb-1">Headline</label>
                      <input value={editForm.headline} onChange={(e) => setEditForm({ ...editForm, headline: e.target.value })} className={inputCls} />
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-gray-600 mb-1">
                        Ad copy ({p.format === "featured" ? "up to 70 words" : "up to 30 words"})
                      </label>
                      <textarea required rows={3} value={editForm.body} onChange={(e) => setEditForm({ ...editForm, body: e.target.value })} className={inputCls} />
                      <p className="text-xs text-gray-400 mt-1">
                        {editForm.body.trim() ? editForm.body.trim().split(/\s+/).length : 0} words
                      </p>
                    </div>
                    <div className="grid sm:grid-cols-2 gap-3">
                      <div>
                        <label className="block text-xs font-semibold text-gray-600 mb-1">Button text</label>
                        <input value={editForm.ctaLabel} onChange={(e) => setEditForm({ ...editForm, ctaLabel: e.target.value })} className={inputCls} />
                      </div>
                      <div>
                        <label className="block text-xs font-semibold text-gray-600 mb-1">Button link</label>
                        <input value={editForm.ctaUrl} onChange={(e) => setEditForm({ ...editForm, ctaUrl: e.target.value })} placeholder="https://..." className={inputCls} />
                      </div>
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-gray-600 mb-1">Image or logo link</label>
                      <input value={editForm.imageUrl} onChange={(e) => setEditForm({ ...editForm, imageUrl: e.target.value })} placeholder="https://..." className={inputCls} />
                    </div>
                    {editError && <p className="text-sm text-red-600">{editError}</p>}
                    <div className="flex gap-2">
                      <button type="submit" disabled={editBusy} className="px-4 py-2.5 bg-green-700 hover:bg-green-800 disabled:opacity-50 text-white text-sm font-semibold rounded-lg">
                        {editBusy ? "Sending..." : "Send edit for approval"}
                      </button>
                      <button type="button" onClick={() => setEditing(null)} className="px-4 py-2.5 border border-gray-300 text-sm font-medium rounded-lg">
                        Cancel
                      </button>
                    </div>
                  </form>
                )}
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Apply / upgrade */}
      <div>
        <h2 className="text-sm font-bold text-gray-700 mb-1 uppercase tracking-wide">
          {liveClients.length > 0 ? "Packages" : "Monthly Packages"}
        </h2>
        <p className="text-xs text-gray-500 mb-3">
          Pick a goal, apply right here with your details already filled in. Chad checks the
          placement calendar and category first, then invoices you. Nothing is charged when
          you apply.
          {state.capacity &&
            ` Presenting Partner: ${state.capacity.presentingLeft} of ${state.capacity.presentingCap} positions open${
              state.capacity.presentingCategoriesTaken.length
                ? ` (categories held: ${state.capacity.presentingCategoriesTaken.join(", ")})`
                : ""
            }.`}
        </p>
        {applyDone && <p className="text-sm text-green-700 font-medium mb-3">{applyDone}</p>}
        {openApplications.length > 0 && (
          <div className="bg-amber-50 border border-amber-200 rounded-xl p-4 mb-3">
            {openApplications.map((a) => (
              <p key={a.id} className="text-sm text-amber-900">
                Application for <strong>{a.packageName}</strong>: {a.status === "new" ? "received, Chad is checking the calendar and category" : "approved, invoice on its way"}
                {a.desiredStart ? ` · desired start ${a.desiredStart}` : ""}.
              </p>
            ))}
          </div>
        )}
        <div className="grid sm:grid-cols-3 gap-3">
          {state.catalog.map((pkg) => {
            const already = liveClients.some((c) => c.packageKey === pkg.key);
            const applied = openApplications.some((a) => a.packageKey === pkg.key);
            const soldOut =
              pkg.key === "presenting_partner" &&
              state.capacity !== null &&
              state.capacity.presentingLeft === 0 &&
              !already;
            return (
              <div
                key={pkg.key}
                className={`bg-white rounded-xl border p-4 flex flex-col ${pkg.recommended ? "border-green-500 ring-1 ring-green-200" : "border-gray-200"}`}
              >
                {pkg.badge && (
                  <span className="self-start text-[10px] font-bold uppercase tracking-wide bg-green-100 text-green-800 px-2 py-0.5 rounded-full mb-2">
                    {pkg.badge}
                  </span>
                )}
                <p className="text-sm font-bold text-gray-900">{pkg.name}</p>
                <p className="text-xl font-extrabold text-gray-900 mt-1">
                  ${pkg.priceCents / 100}
                  <span className="text-xs font-medium text-gray-500">/month</span>
                </p>
                <p className="text-xs font-semibold text-green-800 mt-1">{pkg.goal}</p>
                <ul className="text-xs text-gray-600 mt-2 space-y-1 flex-1">
                  {pkg.featuredPerMonth > 0 && <li>{pkg.featuredPerMonth} featured ads a month</li>}
                  <li>{pkg.compactPerMonth} solo spotlight listings a month</li>
                  <li>Premium Directory included</li>
                  {pkg.starred && <li>Starred in every issue</li>}
                  <li>Welcome Offer Wall bonus</li>
                  <li>{pkg.refreshes}</li>
                </ul>
                {already ? (
                  <p className="mt-3 text-xs font-semibold text-green-700">You are on this package.</p>
                ) : applied ? (
                  <p className="mt-3 text-xs font-semibold text-amber-700">Application in. Chad has it.</p>
                ) : soldOut ? (
                  <p className="mt-3 text-xs font-semibold text-gray-500">
                    Both positions are taken right now. Reply to Chad to get on the waitlist.
                  </p>
                ) : (
                  <button
                    onClick={() => { setApplyKey(applyKey === pkg.key ? null : pkg.key); setApplyError(""); setApplyDone(""); }}
                    className="mt-3 px-3 py-2.5 bg-green-700 hover:bg-green-800 text-white text-sm font-semibold rounded-lg"
                  >
                    Apply for {pkg.name}
                  </button>
                )}
              </div>
            );
          })}
        </div>

        {applyKey && (
          <form onSubmit={submitApplication} className="mt-4 bg-white border border-gray-200 rounded-xl p-5 space-y-3">
            <p className="text-sm font-bold text-gray-900">
              Apply for {state.catalog.find((p) => p.key === applyKey)?.name}
            </p>
            <p className="text-xs text-gray-500">
              Your business details come from your profile. Tell Chad the goal and he checks
              capacity before invoicing.
            </p>
            <div>
              <label className="block text-xs font-semibold text-gray-600 mb-1">What do you want this to do for your business?</label>
              <textarea rows={2} value={applyForm.goal} onChange={(e) => setApplyForm({ ...applyForm, goal: e.target.value })} className={inputCls} />
            </div>
            <div>
              <label className="block text-xs font-semibold text-gray-600 mb-1">Offer or promotion you have in mind</label>
              <textarea rows={2} value={applyForm.offer} onChange={(e) => setApplyForm({ ...applyForm, offer: e.target.value })} className={inputCls} />
            </div>
            <div className="grid sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-semibold text-gray-600 mb-1">Desired start</label>
                <input type="date" value={applyForm.desiredStart} onChange={(e) => setApplyForm({ ...applyForm, desiredStart: e.target.value })} className={inputCls} />
              </div>
              <label className="flex items-center gap-2 text-sm text-gray-700 pt-5">
                <input type="checkbox" checked={applyForm.assetsReady} onChange={(e) => setApplyForm({ ...applyForm, assetsReady: e.target.checked })} />
                Logo and copy are ready to go
              </label>
            </div>
            {applyError && <p className="text-sm text-red-600">{applyError}</p>}
            <div className="flex gap-2">
              <button type="submit" disabled={applyBusy} className="px-4 py-2.5 bg-green-700 hover:bg-green-800 disabled:opacity-50 text-white text-sm font-semibold rounded-lg">
                {applyBusy ? "Sending..." : "Send application"}
              </button>
              <button type="button" onClick={() => setApplyKey(null)} className="px-4 py-2.5 border border-gray-300 text-sm font-medium rounded-lg">
                Cancel
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
}
