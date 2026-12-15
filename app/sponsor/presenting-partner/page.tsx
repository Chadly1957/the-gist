import type { Metadata } from "next";
import SiteHeader from "@/components/SiteHeader";
import PackageLanding from "@/components/sponsor/PackageLanding";
import { getAudienceCounts } from "@/lib/audience-counts";
import { getWorkspace } from "@/lib/workspace";

export const dynamic = "force-dynamic";

// Presenting Partner landing page. Decatur only: the Effingham domain renders the
// launching-in-Decatur-first state, and metadata carries no Decatur
// package price there either.
export async function generateMetadata(): Promise<Metadata> {
  const ws = await getWorkspace();
  if (ws.slug !== "decatur") {
    return {
      title: "Packages launching in Decatur first | The Gist Effingham",
      description:
        "Monthly advertising packages are launching in Decatur first, with Effingham pricing kept separate. Effingham businesses can start with a free listing today.",
    };
  }
  return {
    title: "Presenting Partner, $299/month | The Gist Decatur",
    description: "Sustained prominence in Decatur: 8 featured ads, 4 solo spotlights, a Starred spot in every issue, and a protected category. Two positions.",
  };
}

export default async function Page() {
  const audienceCounts = await getAudienceCounts();
  return (
    <div className="min-h-screen">
      <SiteHeader />
      <PackageLanding packageKey="presenting_partner" audienceCounts={audienceCounts} />
    </div>
  );
}
