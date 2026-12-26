import { getWorkspace } from "@/lib/workspace";
import { NextRequest, NextResponse } from "next/server";
import { basePrisma } from "@/lib/db-base";
import { findPlusMemberBySession, findPlusMemberByToken } from "@/lib/plus-member-auth";

export const dynamic = "force-dynamic";

// Save the goodie drop shipping address and name-roll preference. Called
// from the success page (checkout session) and the member manage page
// (magic token). Address is collected after payment, never as a checkout
// gate.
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

  const clean = (v: unknown, max: number) =>
    typeof v === "string" ? v.trim().slice(0, max) || null : null;
  const shipName = clean(body.shipName, 120);
  const shipLine1 = clean(body.shipLine1, 200);
  const shipLine2 = clean(body.shipLine2, 200);
  const shipCity = clean(body.shipCity, 100);
  const shipState = clean(body.shipState, 50);
  const shipZip = clean(body.shipZip, 20);
  const hasAddress = Boolean(shipName && shipLine1 && shipCity && shipState && shipZip);
  if (body.requireAddress && !hasAddress) {
    return NextResponse.json(
      { error: "Name, street, city, state, and ZIP are all needed for the goodie drop." },
      { status: 400 },
    );
  }

  await basePrisma.plusMembership.update({
    where: { id: member.id },
    data: {
      ...(hasAddress ? { shipName, shipLine1, shipLine2, shipCity, shipState, shipZip } : {}),
      ...(typeof body.displayName === "string"
        ? { displayName: body.displayName.trim().slice(0, 80) || null }
        : {}),
      ...(typeof body.nameOptOut === "boolean" ? { nameOptOut: body.nameOptOut } : {}),
    },
  });
  return NextResponse.json({ ok: true, hasAddress });
}
