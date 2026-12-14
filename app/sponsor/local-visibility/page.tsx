import type { Metadata } from "next";
import SiteHeader from "@/components/SiteHeader";
import PackageLanding from "@/components/sponsor/PackageLanding";
import { getAudienceCounts } from "@/lib/audience-counts";
import { getWorkspace } from "@/lib/workspace";

export const dynamic = "force-dynamic";

// Local Visibility landing page. Decatur only: the Effingham domain renders the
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
    title: "Local Visibility, $59/month | The Gist Decatur",
    description: "Stay recognizable and easy to find in Decatur: your listing spotlighted on its own 4 times a month, a Premium Directory spot, and a welcome offer for new subscribers.",
  };
}

export default async function Page() {
  const audienceCounts = await getAudienceCounts();
  return (
    <div className="min-h-screen">
      <SiteHeader />
      <PackageLanding packageKey="local_visibility" audienceCounts={audienceCounts} />
    </div>
  );
}
