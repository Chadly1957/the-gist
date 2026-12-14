import SiteHeader from "@/components/SiteHeader";
import SponsorshipLanding from "@/components/sponsor/SponsorshipLanding";
import { getAudienceCounts } from "@/lib/audience-counts";

export const dynamic = "force-dynamic";

// Paid sponsorship page, served on both city domains. Decatur leads
// with the monthly goal packages; Effingham sees packages launching
// in Decatur first plus its own a la carte pricing, and Decatur
// package prices never leak onto the Effingham page. The free
// listing lives on /free-listing.
export default async function SponsorPage() {
  const audienceCounts = await getAudienceCounts();
  return (
    <div className="min-h-screen">
      <SiteHeader />
      <SponsorshipLanding audienceCounts={audienceCounts} variant="paid" />
    </div>
  );
}
