import SiteHeader from "@/components/SiteHeader";
import SponsorshipLanding, { type AudienceCounts } from "@/components/sponsor/SponsorshipLanding";
import { basePrisma } from "@/lib/db-base";

export const dynamic = "force-dynamic";

// Sponsorship landing page: one combined-markets page served on both
// city domains. Audience counts are pulled live from the database on
// every request so the page can never go stale; if the database is
// unreachable we pass null and the landing falls back to conservative
// rounded figures instead of old exact numbers.
async function getAudienceCounts(): Promise<AudienceCounts | null> {
  try {
    const [decatur, effingham] = await Promise.all([
      basePrisma.subscriber.count({ where: { active: true, workspace: { slug: "decatur" } } }),
      basePrisma.subscriber.count({ where: { active: true, workspace: { slug: "effingham" } } }),
    ]);
    if (decatur <= 0 && effingham <= 0) return null;
    return { decatur, effingham, combined: decatur + effingham };
  } catch {
    return null;
  }
}

export default async function SponsorPage() {
  const audienceCounts = await getAudienceCounts();
  return (
    <div className="min-h-screen">
      <SiteHeader />
      <SponsorshipLanding audienceCounts={audienceCounts} />
    </div>
  );
}
