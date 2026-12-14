import SiteHeader from "@/components/SiteHeader";
import SponsorshipLanding from "@/components/sponsor/SponsorshipLanding";
import { getAudienceCounts } from "@/lib/audience-counts";

export const dynamic = "force-dynamic";

// Free Community Partner listing page, served on both city domains.
// Same signup mechanics as the old sponsor hero (email gate, website
// auto-fill, personal cell opt-in, Starred and Premium add-ons); paid
// packages live on /sponsor and are only teased below the signup.
export default async function FreeListingPage() {
  const audienceCounts = await getAudienceCounts();
  return (
    <div className="min-h-screen">
      <SiteHeader />
      <SponsorshipLanding audienceCounts={audienceCounts} variant="free" />
    </div>
  );
}
