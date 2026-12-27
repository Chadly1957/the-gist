"use client";

import { useCallback, useEffect, useState } from "react";
import { workspaceFetch } from "@/lib/workspace-client";
import Link from "@/components/workspace/WorkspaceLink";

interface Member {
  email: string;
  plan: string;
  active: boolean;
  subscriptionStatus: string | null;
  currentPeriodEnd: string | null;
  cancelAtPeriodEnd: boolean;
  displayName: string | null;
  nameOptOut: boolean;
  dinnerCode: string | null;
  dinnerCodeMonth: string | null;
  firstDropLabel: string;
  address: {
    shipName: string | null;
    shipLine1: string | null;
    shipLine2: string | null;
    shipCity: string | null;
    shipState: string | null;
    shipZip: string | null;
  };
}

// Member panel shared by /plus/success (checkout session) and
// /plus/manage (magic token): current Dinner Club code, goodie drop
// address, name-roll preference, and cancel or resume.
export default function PlusMemberPanel({
  token,
  sessionId,
  welcome,
}: {
  token?: string;
  sessionId?: string;
  welcome?: boolean;
}) {
  const [member, setMember] = useState<Member | null>(null);
  const [notFound, setNotFound] = useState(false);
  const [form, setForm] = useState({
    shipName: "",
    shipLine1: "",
    shipLine2: "",
    shipCity: "",
    shipState: "IL",
    shipZip: "",
    displayName: "",
    nameOptOut: false,
  });
  const [saved, setSaved] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    try {
      const res = await workspaceFetch("/api/plus/member", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ token, sessionId }),
      });
      if (!res.ok) {
        setNotFound(true);
        return;
      }
      const data = (await res.json()) as Member;
      setMember(data);
      setForm({
        shipName: data.address.shipName || "",
        shipLine1: data.address.shipLine1 || "",
        shipLine2: data.address.shipLine2 || "",
        shipCity: data.address.shipCity || "",
        shipState: data.address.shipState || "IL",
        shipZip: data.address.shipZip || "",
        displayName: data.displayName || "",
        nameOptOut: data.nameOptOut,
      });
    } catch {
      setNotFound(true);
    }
  }, [token, sessionId]);

  useEffect(() => {
    load();
    // The webhook may land a few seconds after the success redirect.
    const t = setTimeout(load, 4000);
    return () => clearTimeout(t);
  }, [load]);

  async function saveAddress() {
    setError("");
    setSaved("");
    setBusy(true);
    try {
      const res = await workspaceFetch("/api/plus/address", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ token, sessionId, requireAddress: true, ...form }),
      });
      const data = await res.json();
      if (!res.ok) setError(data.error || "Could not save. Please try again.");
      else setSaved("Saved. Your goodie drop knows where to go.");
    } catch {
      setError("Could not save. Please try again.");
    }
    setBusy(false);
  }

  async function planAction(action: "cancel" | "resume") {
    if (!token) return;
    setError("");
    setBusy(true);
    try {
      const res = await workspaceFetch("/api/plus/subscription", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ token, action }),
      });
      const data = await res.json();
      if (!res.ok) setError(data.error || "Could not update your membership.");
      else await load();
    } catch {
      setError("Could not update your membership.");
    }
    setBusy(false);
  }

  if (!member) {
    return (
      <div className="rounded-2xl bg-white border border-orange-100 p-6 shadow-sm">
        <h1 className="text-2xl font-extrabold text-gray-900">
          {welcome ? "Welcome to Gist Plus" : "Your Plus membership"}
        </h1>
        <p className="mt-2 text-gray-700 leading-relaxed">
          {notFound
            ? "We are still confirming your membership. Give it a few seconds and refresh, or use the member link in your welcome email."
            : "Loading your membership..."}
        </p>
      </div>
    );
  }

  const periodEnd = member.currentPeriodEnd
    ? new Date(member.currentPeriodEnd).toLocaleDateString("en-US", {
        month: "long",
        day: "numeric",
        year: "numeric",
      })
    : null;

  return (
    <div className="space-y-4">
      <section className="rounded-2xl bg-white border border-orange-100 p-6 shadow-sm">
        <h1 className="text-2xl font-extrabold text-gray-900">
          {welcome ? "Welcome to Gist Plus" : "Your Plus membership"}
        </h1>
        <p className="mt-2 text-gray-700 leading-relaxed">
          {member.email} is on the {member.plan === "annual" ? "annual" : "monthly"} plan
          {periodEnd
            ? member.cancelAtPeriodEnd
              ? `, running through ${periodEnd}.`
              : `, renewing ${periodEnd}.`
            : "."}
        </p>
        {member.active && member.dinnerCode ? (
          <p className="mt-4 rounded-xl bg-[#fffaf2] border border-orange-100 px-4 py-3 text-gray-800">
            Your Dinner Club code for half-price registration ($7.50) is{" "}
            <strong className="text-lg">{member.dinnerCode}</strong>
            {member.dinnerCodeMonth ? ` for ${member.dinnerCodeMonth}` : ""}. It rotates each
            month, and Chad emails members the new one.
          </p>
        ) : member.active ? (
          <p className="mt-4 rounded-xl bg-[#fffaf2] border border-orange-100 px-4 py-3 text-gray-800">
            Your Dinner Club code rotates each month. Chad emails members the new one, and it
            will show here as soon as this month&apos;s code is set.
          </p>
        ) : null}
        <p className="mt-3 text-gray-700">
          Your first goodie drop is the <strong>{member.firstDropLabel}</strong> drop.{" "}
          <Link href="/deals" className="font-semibold text-[#24726f] underline">
            Open your Deals book
          </Link>
          .
        </p>
      </section>

      <section className="rounded-2xl bg-white border border-orange-100 p-6 shadow-sm">
        <h2 className="text-xl font-bold text-gray-900">Goodie drop address</h2>
        <p className="mt-1 text-gray-700">
          Where should the quarterly drop go? Double-check the ZIP, a wrong address is the one
          way a goodie goes missing.
        </p>
        <div className="mt-4 grid gap-3 sm:grid-cols-2">
          {(
            [
              ["shipName", "Full name", "sm:col-span-2"],
              ["shipLine1", "Street address", "sm:col-span-2"],
              ["shipLine2", "Apartment or unit (optional)", "sm:col-span-2"],
              ["shipCity", "City", ""],
              ["shipState", "State", ""],
              ["shipZip", "ZIP", ""],
              ["displayName", "Name for the supporter roll", ""],
            ] as const
          ).map(([key, label, span]) => (
            <label key={key} className={`block ${span}`}>
              <span className="text-sm font-semibold text-gray-700">{label}</span>
              <input
                value={form[key]}
                onChange={(e) => setForm({ ...form, [key]: e.target.value })}
                className="mt-1 w-full rounded-xl border border-gray-300 px-4 py-3 text-base text-gray-900"
              />
            </label>
          ))}
        </div>
        <label className="mt-3 flex items-start gap-2 text-sm text-gray-700">
          <input
            type="checkbox"
            checked={form.nameOptOut}
            onChange={(e) => setForm({ ...form, nameOptOut: e.target.checked })}
            className="mt-1"
          />
          <span>Keep my name out of the newsletter supporter roll.</span>
        </label>
        {error ? (
          <p className="mt-3 rounded-xl bg-red-50 px-4 py-3 text-sm font-semibold text-red-800">
            {error}
          </p>
        ) : null}
        {saved ? (
          <p className="mt-3 rounded-xl bg-teal-50 px-4 py-3 text-sm font-semibold text-teal-900">
            {saved}
          </p>
        ) : null}
        <button
          onClick={saveAddress}
          disabled={busy}
          className="mt-4 rounded-xl bg-[#24726f] px-5 py-3 font-bold text-white disabled:opacity-60"
        >
          Save address
        </button>
      </section>

      {token ? (
        <section className="rounded-2xl bg-white border border-orange-100 p-6 shadow-sm">
          <h2 className="text-xl font-bold text-gray-900">Plan</h2>
          <p className="mt-1 text-gray-700 leading-relaxed">
            {member.cancelAtPeriodEnd
              ? `Your membership runs through ${periodEnd ?? "the end of the paid period"} and will not renew. Any standalone Deals time you paused comes back when Plus ends.`
              : "Cancel anytime and Plus runs through the end of the period you paid for. Any standalone Deals time you paused comes back when Plus ends."}
          </p>
          <button
            onClick={() => planAction(member.cancelAtPeriodEnd ? "resume" : "cancel")}
            disabled={busy}
            className="mt-4 rounded-xl border border-gray-300 px-5 py-3 font-bold text-gray-800 disabled:opacity-60"
          >
            {member.cancelAtPeriodEnd ? "Resume my membership" : "Cancel my membership"}
          </button>
        </section>
      ) : null}
    </div>
  );
}
