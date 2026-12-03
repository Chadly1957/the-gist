"use client";

import { useSearchParams } from "next/navigation";
import { useWorkspace } from "@/components/workspace/WorkspaceProvider";
import Link from "@/components/workspace/WorkspaceLink";
import SiteHeader from "@/components/SiteHeader";
import GreetFormSurvey from "@/components/GreetFormSurvey";

// Post-signup welcome page. New subscribers land here right after the
// subscribe call succeeds, with their email in the URL so the survey can
// identify them. The survey gets the whole page to itself: it grows
// naturally, and the offer wall GreetForm shows at the end has room too.
// Non-Decatur workspaces have no GreetForm publication yet, so they get a
// plain welcome instead of the survey.
export default function WelcomeContent() {
  const { workspace } = useWorkspace();
  const params = useSearchParams();
  const email = params.get("email") || "";
  const isDecatur = workspace.slug === "decatur";

  return (
    <div className="min-h-screen bg-[#f2f6f1] flex flex-col">
      <SiteHeader />

      <main className="flex-1">
        <section className="max-w-4xl mx-auto px-6 py-10 sm:py-14">
          <div className="rounded-3xl bg-white p-6 sm:p-10 shadow-xl shadow-gray-900/10">
            <h1 className="text-2xl sm:text-3xl font-extrabold text-gray-900 tracking-tight mb-2">
              You&apos;re subscribed!
            </h1>
            {isDecatur ? (
              <>
                <p className="text-gray-500 mb-2">
                  Four quick questions so we can send you more of what you
                  actually want, plus a couple of offers picked for you at
                  the end.
                </p>
                <GreetFormSurvey email={email} workspaceSlug={workspace.slug} />
              </>
            ) : (
              <p className="text-gray-500">
                You&apos;re in! Your first issue arrives tomorrow morning.
              </p>
            )}
            <p className="text-center text-sm text-gray-400 mt-8">
              <Link href="/" className="underline underline-offset-2 hover:text-gray-600">
                Skip for now, take me to the homepage
              </Link>
            </p>
          </div>
        </section>
      </main>
    </div>
  );
}
