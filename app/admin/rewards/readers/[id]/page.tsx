"use client";
import { workspaceFetch } from "@/lib/workspace-client";
import { useWorkspace } from "@/components/workspace/WorkspaceProvider";
import WsBadge from "@/app/admin/components/WsBadge";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { Suspense, useEffect, useState } from "react";

const STATE_STYLES: Record<string, string> = {
  "Highly engaged": "bg-green-100 text-green-800",
  Engaged: "bg-green-50 text-green-700",
  New: "bg-blue-50 text-blue-700",
  Quiet: "bg-gray-100 text-gray-500",
  "At risk": "bg-amber-50 text-amber-700",
  Fading: "bg-red-50 text-red-600",
};

const KIND_LABELS: Record<string, string> = {
  referral_signup: "Referral signup",
  purchase: "Purchase",
  redemption: "Deals year redemption",
  redeem: "Points spent at checkout",
  redeem_refund: "Points refunded (expired checkout)",
  crossword: "Crossword",
  wordy: "Wordy win",
  match: "Gist Match",
  directory: "Directory check",
};

interface LedgerEntry {
  id: string;
  kind: string;
  points: number;
  sourceRef: string | null;
  note: string | null;
  createdAt: string;
}

interface DetailData {
  reader: {
    id: string;
    email: string;
    firstName: string | null;
    subscribedAt: string;
    active: boolean;
    workspace: { slug: string; name: string };
    state: string;
    utmSource: string | null;
    utmMedium: string | null;
    utmCampaign: string | null;
    referrer: string | null;
    referredBy: { id: string; email: string; firstName: string | null } | null;
  };
  points: {
    balance: number;
    earned: number;
    redeemed: number;
    tasks30d: { crossword: number; wordy: number; match: number; directory: number; total: number };
    ledger: LedgerEntry[];
    ledgerCapped: boolean;
  };
  purchases: {
    orders: {
      id: string;
      name: string;
      amountCents: number;
      pointsApplied: number | null;
      status: string;
      createdAt: string;
      paidAt: string | null;
      fulfilledAt: string | null;
    }[];
    deals: {
      id: string;
      active: boolean;
      isLifetime: boolean;
      accessUntil: string | null;
      subscriptionStatus: string | null;
      cancelAtPeriodEnd: boolean;
      createdAt: string;
    }[];
    minis: { id: string; title: string; priceCents: number; createdAt: string }[];
    totals: { count: number; spentCents: number; pointsAppliedTotal: number };
  };
  referrals: {
    code: string | null;
    referredCount: number;
    referred: { id: string | null; email: string | null; firstName: string | null; at: string }[];
  };
  engagement: {
    opens30: number;
    openEvents30: number;
    clicks30: number;
    clickEvents30: number;
    sendsReceived30: number;
    lifetimeOpens: number;
    lifetimeOpenEvents: number;
    lifetimeClickEvents: number;
    lastOpenedAt: string | null;
    lastClickedAt: string | null;
    unsubscribedAt: string | null;
    clickByType: Record<string, number>;
    recentSends: {
      id: string;
      subject: string;
      sentAt: string;
      opened: boolean;
      openCount: number;
      clicked: boolean;
      clickCount: number;
    }[];
  };
}

function fmtDate(value: string | null): string {
  if (!value) return "Never";
  return new Date(value).toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
  });
}

function fmtDateTime(value: string | null): string {
  if (!value) return "Never";
  return new Date(value).toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });
}

function fmtMoney(cents: number): string {
  return `$${(cents / 100).toFixed(2)}`;
}

function Stat({ label, value, sub }: { label: string; value: string; sub?: string }) {
  return (
    <div className="bg-white rounded-xl border border-gray-200 px-4 py-3">
      <div className="text-xs font-semibold text-gray-400 uppercase tracking-wide">{label}</div>
      <div className="text-xl font-bold text-gray-900 mt-1">{value}</div>
      {sub && <div className="text-xs text-gray-400 mt-0.5">{sub}</div>}
    </div>
  );
}

function Section({
  title,
  children,
  note,
}: {
  title: string;
  children: React.ReactNode;
  note?: string;
}) {
  return (
    <div className="bg-white rounded-xl border border-gray-200 overflow-hidden">
      <div className="px-5 py-3 border-b border-gray-200">
        <h2 className="text-sm font-bold text-gray-900">{title}</h2>
        {note && <p className="text-xs text-gray-400 mt-0.5">{note}</p>}
      </div>
      <div className="px-5 py-4">{children}</div>
    </div>
  );
}

function Empty({ text }: { text: string }) {
  return <p className="text-sm text-gray-400">{text}</p>;
}

function ReaderDetailContent({ id }: { id: string }) {
  const searchParams = useSearchParams();
  const { workspace: activeWorkspace } = useWorkspace();
  const wsParam = searchParams.get("ws") || "";
  const [data, setData] = useState<DetailData | null>(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);

  const wsSlug = wsParam || activeWorkspace.slug;

  useEffect(() => {
    if (!wsSlug) return;
    setLoading(true);
    workspaceFetch(`/api/admin/rewards/readers/${id}?workspace=${wsSlug}`)
      .then(async (r) => {
        const d = await r.json();
        if (!r.ok) {
          setError(d.error || "Could not load this reader.");
          return;
        }
        setData(d);
      })
      .catch(() => setError("Could not load this reader."))
      .finally(() => setLoading(false));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id, wsSlug]);

  if (loading) {
    return (
      <div className="p-8 text-center">
        <div className="w-6 h-6 border-2 border-green-600 border-t-transparent rounded-full animate-spin mx-auto" />
      </div>
    );
  }

  if (error || !data) {
    return (
      <div className="p-4 sm:p-8 max-w-7xl mx-auto">
        <Link href="/admin/rewards/readers" className="text-sm text-green-700 hover:underline">
          Back to Reader Points
        </Link>
        <p className="text-sm text-red-600 mt-4">{error || "Reader not found."}</p>
      </div>
    );
  }

  const r = data.reader;
  const tasks = data.points.tasks30d;

  return (
    <div className="p-4 sm:p-8 max-w-7xl mx-auto">
      <Link href="/admin/rewards/readers" className="text-sm text-green-700 hover:underline">
        Back to Reader Points
      </Link>

      <div className="mt-4 mb-6">
        <div className="flex flex-wrap items-center gap-3">
          <h1 className="text-2xl font-bold text-gray-900">{r.email}</h1>
          <WsBadge name={r.workspace.name} size="md" />
          <span
            className={`inline-flex items-center text-xs font-medium px-2 py-0.5 rounded-full ${
              STATE_STYLES[r.state] || "bg-gray-100 text-gray-500"
            }`}
          >
            {r.state}
          </span>
          <span
            className={`inline-flex items-center gap-1 text-xs font-medium px-2 py-0.5 rounded-full ${
              r.active ? "bg-green-50 text-green-700" : "bg-gray-100 text-gray-500"
            }`}
          >
            <span className={`w-1.5 h-1.5 rounded-full ${r.active ? "bg-green-500" : "bg-gray-400"}`} />
            {r.active ? "Active" : "Inactive"}
          </span>
        </div>
        {r.firstName && <p className="text-gray-500 text-sm mt-1">{r.firstName}</p>}
        <p className="text-gray-400 text-xs mt-1">
          Subscribed {fmtDate(r.subscribedAt)}
          {r.utmSource ? ` · Came from ${r.utmSource}${r.utmMedium ? ` / ${r.utmMedium}` : ""}${r.utmCampaign ? ` / ${r.utmCampaign}` : ""}` : ""}
          {r.referrer ? ` · Referrer: ${r.referrer}` : ""}
          {r.referredBy ? ` · Referred by ${r.referredBy.firstName || r.referredBy.email}` : ""}
        </p>
      </div>

      {/* Summary stats */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-3 mb-6">
        <Stat label="Points balance" value={data.points.balance.toLocaleString()} />
        <Stat
          label="Earned / Redeemed"
          value={`${data.points.earned.toLocaleString()} / ${data.points.redeemed.toLocaleString()}`}
        />
        <Stat
          label="Purchases"
          value={String(data.purchases.totals.count)}
          sub={`${fmtMoney(data.purchases.totals.spentCents)} cash${
            data.purchases.totals.pointsAppliedTotal > 0
              ? ` · ${data.purchases.totals.pointsAppliedTotal.toLocaleString()} pts used`
              : ""
          }`}
        />
        <Stat
          label="Referrals"
          value={String(data.referrals.referredCount)}
          sub={data.referrals.code ? `Code ${data.referrals.code}` : "No referral code"}
        />
        <Stat label="Opens, last 30 days" value={String(data.engagement.opens30)} sub={`${data.engagement.sendsReceived30} issues received`} />
        <Stat label="Lifetime opens" value={String(data.engagement.lifetimeOpens)} sub={`${data.engagement.lifetimeOpenEvents} open events`} />
        <Stat label="Clicks, last 30 days" value={String(data.engagement.clicks30)} sub={`${data.engagement.clickEvents30} click events`} />
        <Stat
          label="Daily tasks, last 30 days"
          value={String(tasks.total)}
          sub={`Crossword ${tasks.crossword} · Wordy ${tasks.wordy} · Match ${tasks.match} · Directory ${tasks.directory}`}
        />
      </div>

      <div className="space-y-6">
        {/* Points history */}
        <Section
          title="Points history"
          note="Full ledger, newest first. Balance is the sum of every entry, never a stored counter."
        >
          {data.points.ledger.length === 0 ? (
            <Empty text="No points entries yet." />
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="text-left text-xs font-semibold text-gray-400 uppercase tracking-wide border-b border-gray-100">
                    <th className="py-2 pr-4">Date</th>
                    <th className="py-2 pr-4">What</th>
                    <th className="py-2 pr-4">Note</th>
                    <th className="py-2 text-right">Points</th>
                  </tr>
                </thead>
                <tbody>
                  {data.points.ledger.map((e) => (
                    <tr key={e.id} className="border-b border-gray-100 last:border-0">
                      <td className="py-2 pr-4 text-gray-500 text-xs whitespace-nowrap">{fmtDateTime(e.createdAt)}</td>
                      <td className="py-2 pr-4 text-gray-800">{KIND_LABELS[e.kind] || e.kind}</td>
                      <td className="py-2 pr-4 text-gray-400 text-xs">{e.note || ""}</td>
                      <td
                        className={`py-2 text-right font-bold ${
                          e.points > 0 ? "text-green-700" : e.points < 0 ? "text-red-600" : "text-gray-500"
                        }`}
                      >
                        {e.points > 0 ? `+${e.points.toLocaleString()}` : e.points.toLocaleString()}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
              {data.points.ledgerCapped && (
                <p className="text-xs text-gray-400 mt-2">Showing the latest 200 entries.</p>
              )}
            </div>
          )}
        </Section>

        {/* Purchases */}
        <Section
          title="Purchases"
          note="Product orders show the cash charged; Deals books have no stored amount, so they count under Purchases but not under Spent."
        >
          <h3 className="text-xs font-semibold text-gray-400 uppercase tracking-wide mb-2">Product orders</h3>
          {data.purchases.orders.length === 0 ? (
            <Empty text="No product orders." />
          ) : (
            <div className="overflow-x-auto mb-5">
              <table className="w-full text-sm">
                <thead>
                  <tr className="text-left text-xs font-semibold text-gray-400 uppercase tracking-wide border-b border-gray-100">
                    <th className="py-2 pr-4">Product</th>
                    <th className="py-2 pr-4">Paid</th>
                    <th className="py-2 pr-4">Cash</th>
                    <th className="py-2 pr-4">Points used</th>
                    <th className="py-2 pr-4">Status</th>
                    <th className="py-2">Fulfilled</th>
                  </tr>
                </thead>
                <tbody>
                  {data.purchases.orders.map((o) => (
                    <tr key={o.id} className="border-b border-gray-100 last:border-0">
                      <td className="py-2 pr-4 text-gray-800 font-medium">{o.name}</td>
                      <td className="py-2 pr-4 text-gray-500 text-xs">{fmtDate(o.paidAt || o.createdAt)}</td>
                      <td className="py-2 pr-4 text-gray-600">{fmtMoney(o.amountCents)}</td>
                      <td className="py-2 pr-4 text-gray-600">
                        {o.pointsApplied ? o.pointsApplied.toLocaleString() : "None"}
                      </td>
                      <td className="py-2 pr-4 text-gray-600">{o.status}</td>
                      <td className="py-2 text-gray-500 text-xs">
                        {o.fulfilledAt ? fmtDate(o.fulfilledAt) : "Not yet"}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          <h3 className="text-xs font-semibold text-gray-400 uppercase tracking-wide mb-2">Deals books</h3>
          {data.purchases.deals.length === 0 ? (
            <Empty text="No Deals book." />
          ) : (
            <div className="overflow-x-auto mb-5">
              <table className="w-full text-sm">
                <thead>
                  <tr className="text-left text-xs font-semibold text-gray-400 uppercase tracking-wide border-b border-gray-100">
                    <th className="py-2 pr-4">Bought</th>
                    <th className="py-2 pr-4">Type</th>
                    <th className="py-2 pr-4">Status</th>
                    <th className="py-2">Access through</th>
                  </tr>
                </thead>
                <tbody>
                  {data.purchases.deals.map((d) => (
                    <tr key={d.id} className="border-b border-gray-100 last:border-0">
                      <td className="py-2 pr-4 text-gray-500 text-xs">{fmtDate(d.createdAt)}</td>
                      <td className="py-2 pr-4 text-gray-800">
                        {d.isLifetime ? "Lifetime" : "Annual"}
                        {d.cancelAtPeriodEnd ? " · cancels at period end" : ""}
                      </td>
                      <td className="py-2 pr-4 text-gray-600">
                        {d.active ? "Active" : "Inactive"}
                        {d.subscriptionStatus ? ` · ${d.subscriptionStatus}` : ""}
                      </td>
                      <td className="py-2 text-gray-500 text-xs">
                        {d.isLifetime ? "Lifetime" : fmtDate(d.accessUntil)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          <h3 className="text-xs font-semibold text-gray-400 uppercase tracking-wide mb-2">Minis</h3>
          {data.purchases.minis.length === 0 ? (
            <Empty text="No minis bought." />
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="text-left text-xs font-semibold text-gray-400 uppercase tracking-wide border-b border-gray-100">
                    <th className="py-2 pr-4">Mini</th>
                    <th className="py-2 pr-4">Price</th>
                    <th className="py-2">Bought</th>
                  </tr>
                </thead>
                <tbody>
                  {data.purchases.minis.map((m) => (
                    <tr key={m.id} className="border-b border-gray-100 last:border-0">
                      <td className="py-2 pr-4 text-gray-800 font-medium">{m.title}</td>
                      <td className="py-2 pr-4 text-gray-600">{fmtMoney(m.priceCents)}</td>
                      <td className="py-2 text-gray-500 text-xs">{fmtDate(m.createdAt)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Section>

        {/* Referrals */}
        <Section title="Referrals" note="Signups who joined through this reader's referral link.">
          {data.referrals.code ? (
            <p className="text-sm text-gray-600 mb-3">
              Referral link:{" "}
              <span className="font-medium text-gray-800">/refer/{data.referrals.code}</span>
            </p>
          ) : (
            <p className="text-sm text-gray-400 mb-3">No referral code yet.</p>
          )}
          {data.referrals.referred.length === 0 ? (
            <Empty text="No referred signups yet." />
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="text-left text-xs font-semibold text-gray-400 uppercase tracking-wide border-b border-gray-100">
                    <th className="py-2 pr-4">Reader</th>
                    <th className="py-2">Signed up</th>
                  </tr>
                </thead>
                <tbody>
                  {data.referrals.referred.map((ref, i) => (
                    <tr key={ref.id || i} className="border-b border-gray-100 last:border-0">
                      <td className="py-2 pr-4">
                        <div className="font-medium text-gray-800">{ref.email || "Unknown"}</div>
                        {ref.firstName && <div className="text-xs text-gray-400">{ref.firstName}</div>}
                      </td>
                      <td className="py-2 text-gray-500 text-xs">{fmtDate(ref.at)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Section>

        {/* Engagement */}
        <Section
          title="Engagement"
          note="Opens are a rough signal, not proof of reading: Apple Mail can open mail in the background."
        >
          <div className="grid grid-cols-2 md:grid-cols-4 gap-3 mb-4">
            <Stat label="Opens, 30 days" value={String(data.engagement.opens30)} sub={`${data.engagement.sendsReceived30} issues received`} />
            <Stat label="Open events, 30 days" value={String(data.engagement.openEvents30)} />
            <Stat label="Clicks, 30 days" value={String(data.engagement.clicks30)} sub={`${data.engagement.clickEvents30} click events`} />
            <Stat label="Lifetime opens" value={String(data.engagement.lifetimeOpens)} sub={`${data.engagement.lifetimeOpenEvents} open events · ${data.engagement.lifetimeClickEvents} click events`} />
            <Stat label="Last opened" value={fmtDate(data.engagement.lastOpenedAt)} />
            <Stat label="Last clicked" value={fmtDate(data.engagement.lastClickedAt)} />
            <Stat
              label="Unsubscribed"
              value={data.engagement.unsubscribedAt ? fmtDate(data.engagement.unsubscribedAt) : "No"}
            />
            <Stat
              label="Clicks by type"
              value={Object.keys(data.engagement.clickByType).length === 0 ? "None" : ""}
              sub={
                Object.keys(data.engagement.clickByType).length === 0
                  ? undefined
                  : Object.entries(data.engagement.clickByType)
                      .map(([t, n]) => `${t} ${n}`)
                      .join(" · ")
              }
            />
          </div>

          <h3 className="text-xs font-semibold text-gray-400 uppercase tracking-wide mb-2">Recent issues</h3>
          {data.engagement.recentSends.length === 0 ? (
            <Empty text="No issues received yet." />
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="text-left text-xs font-semibold text-gray-400 uppercase tracking-wide border-b border-gray-100">
                    <th className="py-2 pr-4">Issue</th>
                    <th className="py-2 pr-4">Sent</th>
                    <th className="py-2 pr-4">Opened</th>
                    <th className="py-2">Clicked</th>
                  </tr>
                </thead>
                <tbody>
                  {data.engagement.recentSends.map((s) => (
                    <tr key={s.id} className="border-b border-gray-100 last:border-0">
                      <td className="py-2 pr-4 text-gray-800 font-medium">{s.subject}</td>
                      <td className="py-2 pr-4 text-gray-500 text-xs">{fmtDate(s.sentAt)}</td>
                      <td className="py-2 pr-4 text-gray-600">
                        {s.opened ? `Yes${s.openCount > 1 ? ` (${s.openCount}x)` : ""}` : "No"}
                      </td>
                      <td className="py-2 text-gray-600">
                        {s.clicked ? `Yes${s.clickCount > 1 ? ` (${s.clickCount}x)` : ""}` : "No"}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Section>
      </div>
    </div>
  );
}

export default function ReaderDetailPage({ params }: { params: { id: string } }) {
  return (
    <Suspense>
      <ReaderDetailContent id={params.id} />
    </Suspense>
  );
}
