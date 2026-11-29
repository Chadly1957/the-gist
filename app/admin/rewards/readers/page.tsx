"use client";
import { workspaceFetch } from "@/lib/workspace-client";
import { useWorkspace } from "@/components/workspace/WorkspaceProvider";
import WsBadge from "@/app/admin/components/WsBadge";
import Link from "next/link";

import { useCallback, useEffect, useState } from "react";

interface WsInfo {
  id: string;
  slug: string;
  name: string;
  primaryColor: string;
}

interface ReaderRow {
  id: string;
  email: string;
  firstName: string | null;
  subscribedAt: string;
  active: boolean;
  workspace: { slug: string; name: string };
  points: number;
  earned: number;
  redeemed: number;
  referrals: number;
  purchases: number;
  spentCents: number;
  dealsOwned: boolean;
  opens30: number;
  lifetimeOpens: number;
  openEvents: number;
  clickEvents: number;
  sendsReceived: number;
  tasks30d: number;
  lastOpenedAt: string | null;
  lastClickedAt: string | null;
  state: string;
}

type SortKey =
  | "points"
  | "earned"
  | "redeemed"
  | "referrals"
  | "purchases"
  | "spent"
  | "opens30"
  | "lifetimeOpens"
  | "lastOpened"
  | "subscribedAt"
  | "email";

const PAGE_SIZE = 50;

const STATE_STYLES: Record<string, string> = {
  "Highly engaged": "bg-green-100 text-green-800",
  Engaged: "bg-green-50 text-green-700",
  New: "bg-blue-50 text-blue-700",
  Quiet: "bg-gray-100 text-gray-500",
  "At risk": "bg-amber-50 text-amber-700",
  Fading: "bg-red-50 text-red-600",
};

function fmtDate(value: string | null): string {
  if (!value) return "Never";
  return new Date(value).toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
  });
}

function fmtMoney(cents: number): string {
  return `$${(cents / 100).toFixed(2)}`;
}

export default function ReaderPointsPage() {
  const { workspace: activeWorkspace } = useWorkspace();
  const [workspaces, setWorkspaces] = useState<WsInfo[]>([]);
  const [wsSel, setWsSel] = useState("all");

  const [readers, setReaders] = useState<ReaderRow[]>([]);
  const [total, setTotal] = useState(0);
  const [totals, setTotals] = useState({ totalPoints: 0, readersWithPoints: 0 });
  const [page, setPage] = useState(1);
  const [loading, setLoading] = useState(true);

  const [search, setSearch] = useState("");
  const [sort, setSort] = useState<SortKey>("points");
  const [dir, setDir] = useState<"asc" | "desc">("desc");

  useEffect(() => {
    workspaceFetch("/api/admin/workspaces").then(async (r) => {
      if (r.ok) setWorkspaces((await r.json()).workspaces || []);
    });
  }, []);

  const colorOf = useCallback(
    (slug: string) => workspaces.find((w) => w.slug === slug)?.primaryColor,
    [workspaces]
  );

  const fetchReaders = useCallback(
    async (s: string, p: number, sortKey: SortKey, sortDir: "asc" | "desc", ws: string) => {
      setLoading(true);
      try {
        const params = new URLSearchParams({
          search: s,
          page: String(p),
          workspace: ws,
          sort: sortKey,
          dir: sortDir,
        });
        const res = await workspaceFetch(`/api/admin/rewards/readers?${params}`);
        const data = await res.json();
        setReaders(data.readers || []);
        setTotal(data.total || 0);
        setTotals(data.totals || { totalPoints: 0, readersWithPoints: 0 });
      } finally {
        setLoading(false);
      }
    },
    []
  );

  useEffect(() => {
    setPage(1);
    fetchReaders(search, 1, sort, dir, wsSel);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [wsSel, sort, dir]);

  function handleSearchChange(val: string) {
    setSearch(val);
    setPage(1);
    fetchReaders(val, 1, sort, dir, wsSel);
  }

  function handleSort(nextSort: SortKey) {
    if (nextSort === sort) {
      setDir(dir === "desc" ? "asc" : "desc");
    } else {
      setSort(nextSort);
      setDir("desc");
    }
  }

  function sortTh(label: string, sortKey: SortKey, alignRight = false) {
    const active = sort === sortKey;
    return (
      <th
        className={`${alignRight ? "text-right" : "text-left"} px-5 py-3 text-xs font-semibold text-gray-400 uppercase tracking-wide`}
      >
        <button
          onClick={() => handleSort(sortKey)}
          className={`uppercase tracking-wide ${active ? "text-green-700" : "hover:text-gray-600"}`}
        >
          {label} {active ? (dir === "desc" ? "▼" : "▲") : ""}
        </button>
      </th>
    );
  }

  const tabCls = (active: boolean) =>
    `px-4 py-2 text-sm font-semibold rounded-full border transition-colors ${
      active ? "bg-gray-900 text-white border-gray-900" : "bg-white text-gray-600 border-gray-200 hover:bg-gray-50"
    }`;

  const pages = Math.ceil(total / PAGE_SIZE);

  return (
    <div className="p-4 sm:p-8 max-w-7xl mx-auto">
      <div className="mb-6">
        <div className="flex items-center gap-3">
          <h1 className="text-2xl font-bold text-gray-900">Reader Points</h1>
          <WsBadge
            name={wsSel === "all" ? "All workspaces" : workspaces.find((w) => w.slug === wsSel)?.name || activeWorkspace.name}
            color={wsSel === "all" ? "#111827" : colorOf(wsSel)}
            size="md"
          />
        </div>
        <p className="text-gray-500 text-sm mt-1">
          {total.toLocaleString()} reader{total !== 1 ? "s" : ""} ·{" "}
          {totals.totalPoints.toLocaleString()} points outstanding ·{" "}
          {totals.readersWithPoints.toLocaleString()} with a balance
        </p>
        <p className="text-gray-400 text-xs mt-1">
          Points are per city: a reader subscribed in both cities appears once per city.
          Engagement state uses opens in the last 30 days, the same rule as Analytics.
        </p>
      </div>

      {/* Workspace filter */}
      <div className="flex flex-wrap items-center gap-2 mb-4">
        <button onClick={() => setWsSel("all")} className={tabCls(wsSel === "all")}>
          All workspaces
        </button>
        {workspaces.map((w) => (
          <button key={w.slug} onClick={() => setWsSel(w.slug)} className={tabCls(wsSel === w.slug)}>
            {w.name}
          </button>
        ))}
      </div>

      {/* Search */}
      <div className="mb-4">
        <input
          type="text"
          placeholder="Search by email or name…"
          value={search}
          onChange={(e) => handleSearchChange(e.target.value)}
          className="w-full max-w-sm px-3 py-2 border border-gray-200 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-green-500"
        />
      </div>

      {/* Table */}
      <div className="bg-white rounded-xl border border-gray-200 overflow-hidden">
        {loading ? (
          <div className="p-8 text-center">
            <div className="w-6 h-6 border-2 border-green-600 border-t-transparent rounded-full animate-spin mx-auto" />
          </div>
        ) : readers.length === 0 ? (
          <div className="p-8 text-center text-gray-400 text-sm">
            {search ? "No readers match your search." : "No readers yet."}
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="bg-gray-50 border-b border-gray-200">
                  {sortTh("Reader", "email")}
                  {wsSel === "all" && (
                    <th className="text-left px-5 py-3 text-xs font-semibold text-gray-400 uppercase tracking-wide">City</th>
                  )}
                  {sortTh("Points", "points", true)}
                  {sortTh("Earned", "earned", true)}
                  {sortTh("Redeemed", "redeemed", true)}
                  {sortTh("Referrals", "referrals", true)}
                  {sortTh("Purchases", "purchases", true)}
                  {sortTh("Spent", "spent", true)}
                  {sortTh("Opens 30d", "opens30", true)}
                  {sortTh("Lifetime opens", "lifetimeOpens", true)}
                  <th className="text-left px-5 py-3 text-xs font-semibold text-gray-400 uppercase tracking-wide">Engagement</th>
                  {sortTh("Last opened", "lastOpened")}
                  {sortTh("Subscribed", "subscribedAt")}
                  <th className="text-left px-5 py-3 text-xs font-semibold text-gray-400 uppercase tracking-wide">Status</th>
                </tr>
              </thead>
              <tbody>
                {readers.map((r) => (
                  <tr key={r.id} className="border-b border-gray-100 last:border-0 hover:bg-gray-50">
                    <td className="px-5 py-3">
                      <Link
                        href={`/admin/rewards/readers/${r.id}?ws=${r.workspace.slug}`}
                        className="hover:underline"
                      >
                        <div className="font-medium text-gray-800">{r.email}</div>
                        {r.firstName && <div className="text-xs text-gray-400">{r.firstName}</div>}
                      </Link>
                    </td>
                    {wsSel === "all" && (
                      <td className="px-5 py-3">
                        <WsBadge name={r.workspace.name} color={colorOf(r.workspace.slug)} />
                      </td>
                    )}
                    <td className="px-5 py-3 text-right font-bold text-gray-900">
                      {r.points.toLocaleString()}
                    </td>
                    <td className="px-5 py-3 text-right text-gray-600">{r.earned.toLocaleString()}</td>
                    <td className="px-5 py-3 text-right text-gray-600">{r.redeemed.toLocaleString()}</td>
                    <td className="px-5 py-3 text-right text-gray-600">{r.referrals}</td>
                    <td className="px-5 py-3 text-right text-gray-600">
                      {r.purchases}
                      {r.dealsOwned && (
                        <span className="ml-1 text-[10px] font-medium px-1.5 py-0.5 rounded-full bg-amber-50 text-amber-700">
                          Deals
                        </span>
                      )}
                    </td>
                    <td className="px-5 py-3 text-right text-gray-600">{fmtMoney(r.spentCents)}</td>
                    <td className="px-5 py-3 text-right text-gray-600">{r.opens30}</td>
                    <td className="px-5 py-3 text-right text-gray-600">{r.lifetimeOpens}</td>
                    <td className="px-5 py-3">
                      <span
                        className={`inline-flex items-center text-xs font-medium px-2 py-0.5 rounded-full ${
                          STATE_STYLES[r.state] || "bg-gray-100 text-gray-500"
                        }`}
                      >
                        {r.state}
                      </span>
                      <div className="text-[11px] text-gray-400 mt-0.5">
                        {r.opens30} in 30d · {r.tasks30d} task{r.tasks30d === 1 ? "" : "s"} in 30d
                      </div>
                    </td>
                    <td className="px-5 py-3 text-gray-500 text-xs">{fmtDate(r.lastOpenedAt)}</td>
                    <td className="px-5 py-3 text-gray-500 text-xs">{fmtDate(r.subscribedAt)}</td>
                    <td className="px-5 py-3">
                      <span
                        className={`inline-flex items-center gap-1 text-xs font-medium px-2 py-0.5 rounded-full ${
                          r.active ? "bg-green-50 text-green-700" : "bg-gray-100 text-gray-500"
                        }`}
                      >
                        <span className={`w-1.5 h-1.5 rounded-full ${r.active ? "bg-green-500" : "bg-gray-400"}`} />
                        {r.active ? "Active" : "Inactive"}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      <p className="text-xs text-gray-400 mt-3">
        Spent is cash from product orders. Deals books have no stored amount, so they count
        under Purchases but not under Spent. Opens count issues opened; Apple Mail can
        open mail in the background, so opens are a rough signal, not proof of reading.
      </p>

      {/* Pagination */}
      {pages > 1 && (
        <div className="flex items-center justify-between mt-4 text-sm text-gray-500">
          <p>
            Showing {(page - 1) * PAGE_SIZE + 1} to {Math.min(page * PAGE_SIZE, total)} of{" "}
            {total.toLocaleString()}
          </p>
          <div className="flex items-center gap-2">
            <button
              onClick={() => {
                setPage(page - 1);
                fetchReaders(search, page - 1, sort, dir, wsSel);
              }}
              disabled={page === 1}
              className="px-3 py-1.5 border border-gray-200 rounded-lg disabled:opacity-40 hover:bg-gray-50 transition-colors"
            >
              Previous
            </button>
            <span>
              Page {page} of {pages}
            </span>
            <button
              onClick={() => {
                setPage(page + 1);
                fetchReaders(search, page + 1, sort, dir, wsSel);
              }}
              disabled={page === pages}
              className="px-3 py-1.5 border border-gray-200 rounded-lg disabled:opacity-40 hover:bg-gray-50 transition-colors"
            >
              Next
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
