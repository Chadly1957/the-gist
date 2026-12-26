import { getWorkspace } from "@/lib/workspace";
import { NextRequest, NextResponse } from "next/server";
import { plusMembershipIsActive, nextPlusDrop } from "@/lib/plus";
import { getDinnerCode } from "@/lib/plus-server";
import { findPlusMemberBySession, findPlusMemberByToken } from "@/lib/plus-member-auth";

export const dynamic = "force-dynamic";

// Member status for the success and manage pages. The rotating Dinner Club
// code is only returned to an active member holding their magic token or
// their just-completed checkout session, never publicly.
export async function POST(req: NextRequest) {
  const body = await req.json().catch(() => ({}));
  const workspace = await getWorkspace();
  const member =
    (typeof body.token === "string"
      ? await findPlusMemberByToken(workspace.id, body.token)
      : null) ??
    (typeof body.sessionId === "string"
      ? await findPlusMemberBySession(workspace.id, body.sessionId)
      : null);
  if (!member) {
    return NextResponse.json({ error: "Membership not found yet." }, { status: 404 });
  }
  const active = plusMembershipIsActive(member);
  const dinner = active ? await getDinnerCode(workspace.id) : { code: null, month: null };
  const drop = nextPlusDrop(member.createdAt);
  return NextResponse.json({
    email: member.email,
    plan: member.plan,
    founding: member.founding,
    liferDiscount: member.liferDiscount,
    active,
    subscriptionStatus: member.subscriptionStatus,
    currentPeriodEnd: member.currentPeriodEnd?.toISOString() ?? null,
    cancelAtPeriodEnd: member.cancelAtPeriodEnd,
    displayName: member.displayName,
    nameOptOut: member.nameOptOut,
    dinnerCode: dinner.code,
    dinnerCodeMonth: dinner.month,
    firstDropLabel: drop.label,
    address: {
      shipName: member.shipName,
      shipLine1: member.shipLine1,
      shipLine2: member.shipLine2,
      shipCity: member.shipCity,
      shipState: member.shipState,
      shipZip: member.shipZip,
    },
  });
}
