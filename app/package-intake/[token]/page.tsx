"use client";

import { useEffect, useState } from "react";

// Client creative intake for a Gist Decatur advertising package.
// Reached by the private link Chad sends; no login. Word limits are
// enforced here for guidance and again on the server.

interface IntakeClient {
  businessName: string;
  contactName: string;
  packageKey: string;
  packageName: string;
  status: string;
  goal: string;
  offer: string;
  destinationUrl: string;
  actionCode: string;
  imageUrl: string;
  offerWallText: string;
  offerWallStatus: string;
  variationAHeadline: string;
  variationABody: string;
  variationBHeadline: string;
  variationBBody: string;
  variationCHeadline: string;
  variationCBody: string;
  variationDHeadline: string;
  variationDBody: string;
  approvalStatus: string;
  refreshesUsed: number;
  refreshAllowance: number;
  assetDeadline: string | null;
}

function words(text: string): number {
  const t = text.trim();
  return t ? t.split(/\s+/).length : 0;
}

export default function PackageIntakePage({ params }: { params: { token: string } }) {
  const [client, setClient] = useState<IntakeClient | null>(null);
  const [form, setForm] = useState<Record<string, string>>({});
  const [notice, setNotice] = useState("");
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    fetch(`/api/package-intake?token=${encodeURIComponent(params.token)}`)
      .then((r) => r.json())
      .then((data) => {
        if (data.client) {
          setClient(data.client);
          setForm(data.client);
        } else {
          setNotice(data.error || "This link is not valid.");
        }
      })
      .catch(() => setNotice("Could not load your package form. Try again in a minute."));
  }, [params.token]);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    setNotice("");
    const res = await fetch("/api/package-intake", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ token: params.token, ...form }),
    });
    const data = await res.json().catch(() => ({}));
    setSaving(false);
    if (!res.ok) {
      setNotice(data.error || "Something went wrong. Nothing was saved.");
      return;
    }
    setClient(data.client);
    setNotice("Saved. Chad reviews your creative and replies with approval or one round of changes.");
  }

  async function requestRefresh() {
    setNotice("");
    const res = await fetch("/api/package-intake", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ token: params.token, action: "request_refresh" }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      setNotice(data.error || "Could not request a refresh.");
      return;
    }
    setClient(data.client);
    setNotice("Refresh requested. Update your copy above and save, and Chad will swap it in.");
  }

  const inputCls = "w-full border border-gray-300 rounded-lg px-3 py-2 text-sm bg-white";
  const labelCls = "block text-sm font-semibold text-gray-800 mb-1";
  const hintCls = "text-xs text-gray-500 mt-1";

  if (!client) {
    return (
      <main className="min-h-screen bg-green-50 px-4 py-10">
        <div className="max-w-2xl mx-auto bg-white rounded-2xl border border-gray-200 p-6">
          <h1 className="text-xl font-extrabold mb-2">Package creative</h1>
          <p className="text-sm text-gray-600">{notice || "Loading your package form..."}</p>
        </div>
      </main>
    );
  }

  const isLocal = client.packageKey === "local_visibility";
  const isPresenting = client.packageKey === "presenting_partner";
  const variationFields: { headline: string; body: string; label: string; limit: number }[] = isLocal
    ? [{ headline: "variationAHeadline", body: "variationABody", label: "Your solo spotlight message", limit: 30 }]
    : [
        { headline: "variationAHeadline", body: "variationABody", label: "Campaign 1, variation A", limit: 70 },
        { headline: "variationBHeadline", body: "variationBBody", label: "Campaign 1, variation B", limit: 70 },
        ...(isPresenting
          ? [
              { headline: "variationCHeadline", body: "variationCBody", label: "Campaign 2, variation A", limit: 70 },
              { headline: "variationDHeadline", body: "variationDBody", label: "Campaign 2, variation B", limit: 70 },
            ]
          : []),
      ];

  return (
    <main className="min-h-screen bg-green-50 px-4 py-10">
      <div className="max-w-2xl mx-auto">
        <div className="bg-white rounded-2xl border border-gray-200 p-6 mb-4">
          <h1 className="text-2xl font-extrabold mb-1">{client.businessName}</h1>
          <p className="text-sm text-gray-600">
            {client.packageName} package with The Gist Decatur. Send us your creative here and
            Chad will review it. One approval round is included, and we lightly edit for clarity.
          </p>
          {client.assetDeadline && (
            <p className="text-sm mt-3 bg-amber-50 border border-amber-200 rounded-lg px-3 py-2">
              Assets are due <strong>{client.assetDeadline}</strong> (three business days before
              your first placement). Late assets move the placement to the next available date so
              it still runs in full.
            </p>
          )}
          <p className="text-sm text-gray-600 mt-3">
            Creative status: <strong>{client.approvalStatus.replace(/_/g, " ")}</strong>. Refreshes
            used this cycle: {client.refreshesUsed} of {client.refreshAllowance}.
          </p>
        </div>

        {notice && (
          <p className="mb-4 text-sm bg-white border border-green-200 rounded-lg px-4 py-3">{notice}</p>
        )}

        <form onSubmit={submit} className="bg-white rounded-2xl border border-gray-200 p-6 space-y-5">
          <div>
            <label className={labelCls}>What is the goal?</label>
            <textarea rows={2} className={inputCls} value={form.goal || ""} onChange={(e) => setForm({ ...form, goal: e.target.value })} placeholder="Bookings, calls, foot traffic, a specific service..." />
          </div>
          <div>
            <label className={labelCls}>The offer</label>
            <textarea rows={2} className={inputCls} value={form.offer || ""} onChange={(e) => setForm({ ...form, offer: e.target.value })} placeholder="What should a reader do, and why now? Keep it under 30 words if you can; it doubles as your solo spotlight copy." />
            <p className={hintCls}>{words(form.offer || "")} words. Solo spotlights run up to 30 words.</p>
          </div>
          <div className="grid sm:grid-cols-2 gap-4">
            <div>
              <label className={labelCls}>Destination link</label>
              <input className={inputCls} value={form.destinationUrl || ""} onChange={(e) => setForm({ ...form, destinationUrl: e.target.value })} placeholder="https://yourbusiness.com/offer" />
              <p className={hintCls}>Clicks on this link are tracked and reported back to you.</p>
            </div>
            <div>
              <label className={labelCls}>Redemption code (optional)</label>
              <input className={inputCls} value={form.actionCode || ""} onChange={(e) => setForm({ ...form, actionCode: e.target.value })} placeholder="GIST10" />
              <p className={hintCls}>One code we can both count for action tracking.</p>
            </div>
          </div>
          <div>
            <label className={labelCls}>Image or logo link (optional)</label>
            <input className={inputCls} value={form.imageUrl || ""} onChange={(e) => setForm({ ...form, imageUrl: e.target.value })} placeholder="https://..." />
            <p className={hintCls}>A link to your logo or a photo. No link handy? Email the file to Chad and he will attach it.</p>
          </div>
          <div>
            <label className={labelCls}>Welcome Offer Wall bonus offer</label>
            <textarea rows={2} className={inputCls} value={form.offerWallText || ""} onChange={(e) => setForm({ ...form, offerWallText: e.target.value })} placeholder="A welcome offer for new subscribers, shown after signup." />
            <p className={hintCls}>Status: {client.offerWallStatus.replace(/_/g, " ")}. Chad checks suitability before it runs.</p>
          </div>

          {variationFields.map((v) => (
            <fieldset key={v.body} className="border border-gray-200 rounded-xl p-4">
              <legend className="text-sm font-bold px-1">{v.label}</legend>
              <label className={labelCls}>Headline</label>
              <input className={inputCls} value={form[v.headline] || ""} onChange={(e) => setForm({ ...form, [v.headline]: e.target.value })} placeholder={client.businessName} />
              <label className={`${labelCls} mt-3`}>Copy</label>
              <textarea rows={4} className={inputCls} value={form[v.body] || ""} onChange={(e) => setForm({ ...form, [v.body]: e.target.value })} />
              <p className={hintCls}>
                {words(form[v.body] || "")} of {v.limit} words.
              </p>
            </fieldset>
          ))}

          <button disabled={saving} className="bg-green-700 text-white font-semibold rounded-lg px-5 py-2.5 text-sm disabled:opacity-60">
            {saving ? "Saving..." : "Save creative for approval"}
          </button>
        </form>

        <div className="bg-white rounded-2xl border border-gray-200 p-6 mt-4">
          <h2 className="font-bold mb-1">Need a copy refresh?</h2>
          <p className="text-sm text-gray-600 mb-3">
            Your package includes {client.refreshAllowance} refresh(es) per month. A refresh is an
            offer or copy swap in the same format.
          </p>
          <button onClick={requestRefresh} className="border border-green-700 text-green-800 font-semibold rounded-lg px-4 py-2 text-sm">
            Request a refresh
          </button>
        </div>
      </div>
    </main>
  );
}
