"use client";

import { Suspense, useEffect, useState } from "react";
import { useSearchParams } from "next/navigation";
import { workspaceFetch } from "@/lib/workspace-client";
import { useWorkspace } from "@/components/workspace/WorkspaceProvider";
import SiteHeader from "@/components/SiteHeader";

// Gist Plus offer page (Dec 22, 2026). Founding is a price window, not a
// seat cap. Until Chad flips the launch toggle for this city, the page
// says Plus is coming and sells nothing.
function PlusPageInner() {
  const { workspace } = useWorkspace();
  const city = workspace.area;
  const searchParams = useSearchParams();
  const [launched, setLaunched] = useState<boolean | null>(null);
  const [foundingOpen, setFoundingOpen] = useState(true);
  const [email, setEmail] = useState(searchParams.get("email") || "");
  const [displayName, setDisplayName] = useState("");
  const [nameOptOut, setNameOptOut] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    workspaceFetch("/api/plus/status")
      .then((r) => r.json())
      .then((d) => { setLaunched(Boolean(d.launched)); setFoundingOpen(d.foundingOpen !== false); })
      .catch(() => setLaunched(false));
  }, []);

  async function join(plan: "monthly" | "annual") {
    setError("");
    if (!email.includes("@")) {
      setError("Enter your email first, so we can recognize your Deals membership if you have one.");
      return;
    }
    setBusy(plan);
    try {
      const res = await workspaceFetch("/api/plus/checkout", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email, plan, displayName, nameOptOut }),
      });
      const data = await res.json();
      if (!res.ok || !data.url) {
        setError(data.error || "Could not start checkout. Please try again.");
        setBusy(null);
        return;
      }
      window.location.href = data.url;
    } catch {
      setError("Could not start checkout. Please try again.");
      setBusy(null);
    }
  }

  const otherCity =
    workspace.slug === "effingham"
      ? { name: "Decatur", url: "https://www.thegistdecatur.com/plus" }
      : { name: "Effingham", url: "https://www.thegisteffingham.com/plus" };

  return (
    <div className="min-h-screen bg-[#fffaf2] flex flex-col">
      <SiteHeader />
      <main className="flex-1 w-full max-w-3xl mx-auto px-5 py-10 sm:py-14">
        <p className="text-sm font-bold uppercase tracking-widest text-[#24726f]">
          Gist Plus, {city}
        </p>
        <h1 className="mt-2 text-4xl sm:text-5xl font-extrabold text-gray-900 leading-tight">
          Your town, plus a little more.
        </h1>
        <p className="mt-4 text-lg text-gray-700 leading-relaxed">
          The Gist is free, and it stays free. Every morning, {city} news, events, and local
          business spotlights land in your inbox, no paywall, no catch.
        </p>
        <p className="mt-3 text-lg text-gray-700 leading-relaxed">
          Gist Plus is for the readers who want in a little deeper. The ones who show up to
          dinner, hunt the local deals, and like finding a small good thing from a local maker
          in their mailbox.
        </p>

        <div className="mt-8 grid gap-4 sm:grid-cols-2">
          <section className="rounded-2xl bg-white border border-orange-100 p-5 shadow-sm">
            <h2 className="text-xl font-bold text-gray-900">Half-price Dinner Club</h2>
            <p className="mt-2 text-gray-700 leading-relaxed">
              Dinner Club registration is $7.50 for Plus members, about half the regular $15.75.
              Same table, same new people, same afterparty. Your member code rotates each month
              and Chad emails it to members. It is on your member page too, right after you join.
            </p>
            <p className="mt-2 text-gray-700 leading-relaxed">
              Coming to dinner most months? $10 for Plus plus $7.50 for dinner is $17.50, just
              $1.75 more than a regular seat, and everything below comes with it.
            </p>
          </section>
          <section className="rounded-2xl bg-white border border-orange-100 p-5 shadow-sm">
            <h2 className="text-xl font-bold text-gray-900">The Gist Deals, included</h2>
            <p className="mt-2 text-gray-700 leading-relaxed">
              Every local deal in the {city} book, yours as long as you are Plus. Deals alone is
              $15 a year. Plus members never think about it again.
            </p>
            <p className="mt-2 text-gray-700 leading-relaxed">
              Already have Deals? Lifetime owners keep lifetime, and Plus is $8 a month or $75
              for the year for paid lifetime owners. On the $15 a year plan, we credit the time
              you have left toward Plus. Nobody pays twice for the same thing.
            </p>
          </section>
          <section className="rounded-2xl bg-white border border-orange-100 p-5 shadow-sm">
            <h2 className="text-xl font-bold text-gray-900">A quarterly goodie drop</h2>
            <p className="mt-2 text-gray-700 leading-relaxed">
              Four times a year, at the end of March, June, September, and December, a small
              package from local makers shows up in your mailbox. One or two good things, made
              here, bought by us from the people who made them. Not donated, not clearance. We
              pay local makers, you get the goodie, everybody wins.
            </p>
            <p className="mt-2 text-gray-700 leading-relaxed">
              The first drop is March. Join by March 15 and you are in it. Join after the 15th
              of a drop month and your first drop is the next quarter. That is the whole rule.
              Drops start with Decatur makers for everyone while Plus is new.
            </p>
          </section>
          <section className="rounded-2xl bg-white border border-orange-100 p-5 shadow-sm">
            <h2 className="text-xl font-bold text-gray-900">Your name in the newsletter</h2>
            <p className="mt-2 text-gray-700 leading-relaxed">
              Plus members are listed in every issue as the supporters keeping it going. Because
              you are. This newsletter runs on readers who show up, and we would rather print
              your name than pretend otherwise. Rather stay quiet? Check the opt-out box below.
            </p>
          </section>
        </div>

        <section className="mt-8 rounded-2xl bg-[#24726f] text-white p-6 sm:p-8 shadow-sm">
          <h2 className="text-2xl font-extrabold">Join founding Plus</h2>
          <p className="mt-2 text-teal-50 leading-relaxed">
            $10 a month, or $99 for the founding year. Paid lifetime Deals owners are recognized
            automatically at $8 a month or $75 for the year. Enter the email on your Deals
            membership so we can match it.
          </p>

          {launched === false ? (
            <p className="mt-5 rounded-xl bg-white/10 px-4 py-3 font-semibold">
              Plus opens in {city} soon. We are putting the finishing touches on it, and the
              newsletter will announce it first.
            </p>
          ) : (
            <div className="mt-5 space-y-3">
              <label className="block">
                <span className="text-sm font-semibold text-teal-50">Your email</span>
                <input
                  type="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="you@example.com"
                  className="mt-1 w-full rounded-xl border-0 px-4 py-3 text-base text-gray-900"
                />
              </label>
              <label className="block">
                <span className="text-sm font-semibold text-teal-50">
                  Name for the supporter roll (first name and last initial is plenty)
                </span>
                <input
                  type="text"
                  value={displayName}
                  onChange={(e) => setDisplayName(e.target.value)}
                  placeholder="Jane S."
                  className="mt-1 w-full rounded-xl border-0 px-4 py-3 text-base text-gray-900"
                />
              </label>
              <label className="flex items-start gap-2 text-sm text-teal-50">
                <input
                  type="checkbox"
                  checked={nameOptOut}
                  onChange={(e) => setNameOptOut(e.target.checked)}
                  className="mt-1"
                />
                <span>Keep my name out of the newsletter supporter roll.</span>
              </label>
              {error ? (
                <p className="rounded-xl bg-red-50 px-4 py-3 text-sm font-semibold text-red-800">
                  {error}
                </p>
              ) : null}
              <div className="flex flex-col sm:flex-row gap-3 pt-1">
                <button
                  onClick={() => join("monthly")}
                  disabled={busy !== null || launched === null}
                  className="flex-1 rounded-xl bg-white px-5 py-3.5 font-bold text-[#1b5a57] disabled:opacity-60"
                >
                  {busy === "monthly" ? "Opening checkout..." : "Join for $10 a month"}
                </button>
                {foundingOpen ? (
                  <button
                    onClick={() => join("annual")}
                    disabled={busy !== null || launched === null}
                    className="flex-1 rounded-xl bg-[#f59e0b] px-5 py-3.5 font-bold text-gray-900 disabled:opacity-60"
                  >
                    {busy === "annual" ? "Opening checkout..." : "Join for $99 for the year"}
                  </button>
                ) : null}
              </div>
              <p className="text-sm text-teal-50">
                Cancel monthly anytime. Annual founding memberships run the full year, which is
                how we can afford to buy goodies ahead. We will ask for your mailing address
                right after checkout, for the goodie drop.
              </p>
            </div>
          )}
        </section>

        <section className="mt-8 text-gray-700 leading-relaxed space-y-3">
          <h2 className="text-xl font-bold text-gray-900">Questions, answered plainly</h2>
          <p>
            <strong>Is The Gist still free?</strong> Yes. The daily newsletter stays free for
            everyone. Plus is extra, for readers who want dinner, deals, and goodies on top.
          </p>
          <p>
            <strong>I already bought Deals. What happens?</strong> Lifetime stays lifetime. The
            $15 a year plan keeps renewing if you stay put. If you upgrade to Plus, we credit
            your remaining Deals time, pause your Deals renewal so you are never double-billed,
            and your remaining Deals days come back if you ever leave Plus.
          </p>
          <p>
            <strong>What if I live in {otherCity.name}?</strong> Plus is per city, so your Deals
            book and supporter roll match your town.{" "}
            <a href={otherCity.url} className="font-semibold text-[#24726f] underline">
              Join Plus in {otherCity.name}
            </a>{" "}
            instead. Dinner Club runs in Decatur, and the monthly code works there for members
            from either city.
          </p>
          <p>
            <strong>Can I cancel?</strong> Monthly, anytime, no hard feelings and no exit
            interview. Annual founding memberships run the full year.
          </p>
          <p>Questions? Reply to any Gist email. A person reads them. Usually Chad.</p>
        </section>
      </main>
    </div>
  );
}

export default function PlusPage() {
  return (
    <Suspense fallback={null}>
      <PlusPageInner />
    </Suspense>
  );
}
