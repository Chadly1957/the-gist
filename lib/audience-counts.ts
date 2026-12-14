import { basePrisma } from "@/lib/db-base";

export type AudienceCounts = { decatur: number; effingham: number };

// Live audience counts for the partner pages (/sponsor and
// /free-listing), pulled from the database on every request so the
// pages can never go stale. If the database is unreachable we return
// null and the landing falls back to conservative rounded figures
// instead of old exact numbers. Each city only ever displays its own
// count.
export async function getAudienceCounts(): Promise<AudienceCounts | null> {
  try {
    const [decatur, effingham] = await Promise.all([
      basePrisma.subscriber.count({ where: { active: true, workspace: { slug: "decatur" } } }),
      basePrisma.subscriber.count({ where: { active: true, workspace: { slug: "effingham" } } }),
    ]);
    if (decatur <= 0 && effingham <= 0) return null;
    return { decatur, effingham };
  } catch {
    return null;
  }
}
