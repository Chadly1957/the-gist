import { basePrisma } from "@/lib/db-base";

// Resolve a Plus member from a credential the reader already holds: the
// magic token on their Plus-granted Deals row (emailed at signup, same
// portal credential as Deals), or the Stripe checkout session id on the
// success page right after payment.
export async function findPlusMemberByToken(workspaceId: string, token: string) {
  if (!token) return null;
  const purchase = await basePrisma.couponBookPurchase.findFirst({
    where: { workspaceId, magicToken: token, active: true },
    select: { email: true },
  });
  if (!purchase) return null;
  return basePrisma.plusMembership.findUnique({
    where: { workspaceId_email: { workspaceId, email: purchase.email } },
  });
}

export async function findPlusMemberBySession(workspaceId: string, sessionId: string) {
  if (!sessionId) return null;
  return basePrisma.plusMembership.findFirst({
    where: { workspaceId, stripeSessionId: sessionId },
  });
}
