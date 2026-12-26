"use client";

import { useCallback, useEffect, useState } from "react";
import { workspaceFetch } from "@/lib/workspace-client";

interface Member {
  id: string;
  email: string;
  displayName: string | null;
  nameOptOut: boolean;
  plan: string;
  liferDiscount: boolean;
  prorateCreditCents: number;
  status: string | null;
  active: boolean;
  currentPeriodEnd: string | null;
  cancelAtPeriodEnd: boolean;
  hasAddress: boolean;
  joinedAt: string;
}

interface Lifer {
  id: string;
  email: string;
  looksComped: boolean;
  liferPricingExcluded: boolean;
  createdAt: string;
}

interface PlusAdmin {
  city: string;
  launched: boolean;
  foundingOpen: boolean;
  dinnerCode: string | null;
  dinnerCodeMonth: string | null;
  nextDropLabel: string;
  memberCount: number;
  activeCount: number;
  inNextDropCount: number;
  missingAddressCount: number;
  members: Member[];
  lifers: Lifer[];
}

// Admin > Plus, per city via the workspace switcher. Launch toggle, rotating
// Dinner Club code, member list and exports, comped-lifer exclusions.
export default function AdminPlusPage() {
  const [data, setData] = useState<PlusAdmin | null>(null);
  const [code, setCode] = useState("");
  const [month, setMonth] = useState("");
  const [msg, setMsg] = useState("");
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    const res = await workspaceFetch("/api/admin/plus");
    if (res.ok) {
      const d = (await res.json()) as PlusAdmin;
      setData(d);
      setCode(d.dinnerCode || "");
      setMonth(d.dinnerCodeMonth || "");
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  async function act(body: Record<string, unknown>, done: string) {
    setBusy(true);
    setMsg("");
    const res = await workspaceFetch("/api/admin/plus", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    setBusy(false);
    if (res.ok) {
      setMsg(done);
      load();
    } else {
      setMsg("That did not save. Try again.");
    }
  }

  if (!data) return <div className="p-6 text-gray-600">Loading Gist Plus...</div>;

  return (
    <div className="p-6 max-w-4xl space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-gray-900">Gist Plus, {data.city}</h1>
        <p className="mt-1 text-gray-600">
          {data.activeCount} active of {data.memberCount} members. {data.inNextDropCount} in the{" "}
          {data.nextDropLabel} goodie drop. {data.missingAddressCount} active members still need
          a mailing address.
        </p>
      </div>

      {msg ? (
        <p className="rounded-xl bg-teal-50 px-4 py-3 text-sm font-semibold text-teal-900">{msg}</p>
      ) : null}

      <section className="rounded-2xl border border-gray-200 bg-white p-5">
        <h2 className="text-lg font-bold text-gray-900">Launch</h2>
        <p className="mt-1 text-gray-600">
          Plus is {data.launched ? "LIVE" : "OFF"} in {data.city}. While it is off, the shop,
          deals page, welcome emails, and newsletter blocks keep selling standalone Deals
          exactly as before, and Plus checkout refuses. Flipping this on is the launch: public
          surfaces switch to Plus and new standalone Deals sales close in this city. Existing
          lifetime and $15 a year owners keep their terms either way.
        </p>
        <button
          disabled={busy}
          onClick={() =>
            act(
              { action: "setLaunched", launched: !data.launched },
              data.launched ? "Plus is off in this city." : "Plus is live in this city.",
            )
          }
          className="mt-3 rounded-xl bg-[#24726f] px-5 py-3 font-bold text-white disabled:opacity-60"
        >
          {data.launched ? "Turn Plus off" : `Launch Plus in ${data.city}`}
        </button>
        <p className="mt-5 text-gray-600">
          Founding year offer ($99, or $75 for paid lifetime owners) is{" "}
          {data.foundingOpen ? "OPEN" : "CLOSED"} in {data.city}. Closing it stops new annual
          signups until a regular annual price is set; monthly Plus keeps selling, and existing
          annual members keep their year.
        </p>
        <button
          disabled={busy}
          onClick={() =>
            act(
              { action: "setFoundingOpen", open: !data.foundingOpen },
              data.foundingOpen ? "Founding year closed." : "Founding year open.",
            )
          }
          className="mt-3 rounded-xl border border-gray-300 px-5 py-3 font-bold text-gray-800 disabled:opacity-60"
        >
          {data.foundingOpen ? "Close founding year" : "Reopen founding year"}
        </button>
      </section>

      <section className="rounded-2xl border border-gray-200 bg-white p-5">
        <h2 className="text-lg font-bold text-gray-900">Dinner Club code</h2>
        <p className="mt-1 text-gray-600">
          The rotating monthly code for $7.50 registration. Set it here, then email it to
          members yourself from the member export below. New members also see the current code
          on their member page right after joining.
        </p>
        <div className="mt-3 flex flex-col sm:flex-row gap-3">
          <input
            value={code}
            onChange={(e) => setCode(e.target.value)}
            placeholder="Code, e.g. PLUSJAN"
            className="flex-1 rounded-xl border border-gray-300 px-4 py-3 text-base"
          />
          <input
            value={month}
            onChange={(e) => setMonth(e.target.value)}
            placeholder="Month label, e.g. January 2027"
            className="flex-1 rounded-xl border border-gray-300 px-4 py-3 text-base"
          />
          <button
            disabled={busy}
            onClick={() => act({ action: "setDinnerCode", code, month }, "Dinner Club code saved.")}
            className="rounded-xl bg-[#24726f] px-5 py-3 font-bold text-white disabled:opacity-60"
          >
            Save code
          </button>
        </div>
        <div className="mt-4 flex flex-wrap gap-3">
          <a
            href="/api/admin/plus?export=emails"
            className="rounded-xl border border-gray-300 px-4 py-2.5 font-semibold text-gray-800"
          >
            Download member emails (CSV)
          </a>
          <a
            href="/api/admin/plus?export=packing"
            className="rounded-xl border border-gray-300 px-4 py-2.5 font-semibold text-gray-800"
          >
            Download {data.nextDropLabel} packing list (CSV)
          </a>
        </div>
      </section>

      <section className="rounded-2xl border border-gray-200 bg-white p-5">
        <h2 className="text-lg font-bold text-gray-900">Members</h2>
        {data.members.length === 0 ? (
          <p className="mt-2 text-gray-600">No Plus members in {data.city} yet.</p>
        ) : (
          <div className="mt-3 overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="text-left text-gray-500">
                  <th className="py-2 pr-3">Email</th>
                  <th className="py-2 pr-3">Plan</th>
                  <th className="py-2 pr-3">Status</th>
                  <th className="py-2 pr-3">Address</th>
                  <th className="py-2">Joined</th>
                </tr>
              </thead>
              <tbody>
                {data.members.map((m) => (
                  <tr key={m.id} className="border-t border-gray-100">
                    <td className="py-2 pr-3">
                      {m.email}
                      {m.liferDiscount ? " (lifer price)" : ""}
                      {m.prorateCreditCents > 0
                        ? ` (credit $${(m.prorateCreditCents / 100).toFixed(2)})`
                        : ""}
                    </td>
                    <td className="py-2 pr-3">{m.plan}</td>
                    <td className="py-2 pr-3">
                      {m.active ? "active" : m.status || "inactive"}
                      {m.cancelAtPeriodEnd ? ", cancels at period end" : ""}
                    </td>
                    <td className="py-2 pr-3">{m.hasAddress ? "on file" : "missing"}</td>
                    <td className="py-2">{m.joinedAt.slice(0, 10)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <section className="rounded-2xl border border-gray-200 bg-white p-5">
        <h2 className="text-lg font-bold text-gray-900">Lifetime Deals owners and lifer pricing</h2>
        <p className="mt-1 text-gray-600">
          Paid lifetime owners get Plus at $8 a month or $75 a year automatically. Comped
          lifetime owners do not. Rows with no Stripe session usually are comps, marked below.
          Flag the comps here before launch; everyone else keeps the lifer price. Excluding
          someone never touches their lifetime Deals access.
        </p>
        <div className="mt-3 space-y-2">
          {data.lifers.map((l) => (
            <div
              key={l.id}
              className="flex flex-wrap items-center justify-between gap-3 rounded-xl bg-gray-50 px-4 py-3"
            >
              <div className="text-sm">
                <span className="font-semibold text-gray-900">{l.email}</span>{" "}
                <span className="text-gray-500">
                  since {l.createdAt.slice(0, 10)}
                  {l.looksComped ? ", looks comped (no Stripe session)" : ", paid"}
                  {l.liferPricingExcluded ? ", excluded from lifer pricing" : ""}
                </span>
              </div>
              <button
                disabled={busy}
                onClick={() =>
                  act(
                    { action: "setLiferExclusion", purchaseId: l.id, excluded: !l.liferPricingExcluded },
                    l.liferPricingExcluded
                      ? "Lifer pricing restored for that owner."
                      : "Excluded from lifer pricing. Lifetime Deals untouched.",
                  )
                }
                className="rounded-lg border border-gray-300 px-3 py-2 text-sm font-semibold text-gray-800 disabled:opacity-60"
              >
                {l.liferPricingExcluded ? "Restore lifer price" : "Exclude (comp)"}
              </button>
            </div>
          ))}
          {data.lifers.length === 0 ? (
            <p className="text-gray-600">No lifetime Deals owners in {data.city}.</p>
          ) : null}
        </div>
      </section>
    </div>
  );
}
