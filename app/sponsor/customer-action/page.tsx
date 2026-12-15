import type { Metadata } from "next";
import SiteHeader from "@/components/SiteHeader";
import PackageLanding from "@/components/sponsor/PackageLanding";
import { getAudienceCounts } from "@/lib/audience-counts";
import { getWorkspace } from "@/lib/workspace";

export const dynamic = "force-dynamic";

// Customer Action landing page. Decatur only: the Effingham domain renders the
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
    title: "Customer Action, $149/month | The Gist Decatur",
    description: "Promote one offer, service, booking, or purchase in Decatur: 4 featured ads, 4 solo spotlights, a Premium Directory spot, and agreed action tracking.",
  };
}

export default async function Page() {
  const audienceCounts = await getAudienceCounts();
  return (
    <div className="min-h-screen">
      <SiteHeader />
      <PackageLanding packageKey="customer_action" audienceCounts={audienceCounts} />
    </div>
  );
}
