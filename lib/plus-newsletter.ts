import { basePrisma } from "@/lib/db-base";
import {
  DEALS_BUYER_COPY,
  PLUS_MEMBER_COPY,
  PLUS_PITCH_COPY,
  resolveDealsPlaceholders,
  type DealsCopy,
} from "@/lib/template-renderer";
import { isPlusLaunched } from "@/lib/plus-server";
import { plusMembershipIsActive } from "@/lib/plus";

// Per-recipient deals_signup variant resolution, shared by every send
// path (queue, test, resend, resend-unopened, send-missed,
// send-existing-issue) so the three variants can never drift:
//   Plus member          -> member copy, member page link
//   Grandfathered owner  -> buyer copy, Deals book link (unchanged)
//   Everyone else        -> Plus pitch after launch, template pitch before
export interface DealsVariantMaps {
  launched: boolean;
  buyerTokens: Map<string, string>;
  plusTokens: Map<string, string>;
}

export async function loadDealsVariantMaps(workspaceId: string): Promise<DealsVariantMaps> {
  const [launched, purchases, members] = await Promise.all([
    isPlusLaunched(workspaceId),
    basePrisma.couponBookPurchase.findMany({
      where: { workspaceId, active: true },
      select: { email: true, magicToken: true, source: true },
      orderBy: { createdAt: "asc" },
    }),
    basePrisma.plusMembership.findMany({
      where: { workspaceId },
      select: {
        email: true,
        subscriptionStatus: true,
        currentPeriodEnd: true,
        plusDealsPurchaseId: true,
      },
    }),
  ]);

  const buyerTokens = new Map<string, string>();
  const plusRowTokens = new Map<string, string>();
  for (const p of purchases) {
    const key = p.email.trim().toLowerCase();
    if (p.source === "plus") plusRowTokens.set(key, p.magicToken);
    else if (!buyerTokens.has(key)) buyerTokens.set(key, p.magicToken);
  }
  const plusTokens = new Map<string, string>();
  for (const m of members) {
    if (!plusMembershipIsActive(m)) continue;
    const key = m.email.trim().toLowerCase();
    const token = plusRowTokens.get(key);
    if (token) plusTokens.set(key, token);
  }
  return { launched, buyerTokens, plusTokens };
}

export function resolveDealsForRecipient(
  html: string,
  email: string,
  templateCopy: DealsCopy,
  appUrl: string,
  maps: DealsVariantMaps,
): string {
  const key = email.trim().toLowerCase();
  const plusToken = maps.plusTokens.get(key);
  if (plusToken) {
    return resolveDealsPlaceholders(html, PLUS_MEMBER_COPY, `${appUrl}/plus/manage?token=${plusToken}`);
  }
  const buyerToken = maps.buyerTokens.get(key);
  if (buyerToken) {
    return resolveDealsPlaceholders(html, DEALS_BUYER_COPY, `${appUrl}/deals?token=${buyerToken}`);
  }
  if (maps.launched) {
    return resolveDealsPlaceholders(html, PLUS_PITCH_COPY, `${appUrl}/plus?source=newsletter`);
  }
  return resolveDealsPlaceholders(html, templateCopy, `${appUrl}/deals?source=newsletter`);
}
