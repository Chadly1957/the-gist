import { NextRequest, NextResponse } from "next/server";
import { basePrisma } from "@/lib/db-base";
import { packageByKey } from "@/lib/packages";
import { readIntakeFields, validateIntake } from "@/lib/package-intake";
import { logPackageEvent } from "@/lib/package-fulfillment";

export const dynamic = "force-dynamic";

// Client creative intake by private token link (sent by Chad, never
// auto-emailed). The token names one PackageClient; the form collects
// goal, offer, destination link, action code, variation copy with word
// limits, image link, and the Offer Wall bonus text. Submitting marks
// the creative submitted for Chad's one approval round. Refresh
// requests count against the monthly allowance.

async function clientByToken(token: string) {
  if (!token || token.length < 10) return null;
  return basePrisma.packageClient.findUnique({ where: { intakeToken: token } });
}

function publicView(client: NonNullable<Awaited<ReturnType<typeof clientByToken>>>) {
  const def = packageByKey(client.packageKey);
  return {
    businessName: client.businessName,
    contactName: client.contactName,
    packageKey: client.packageKey,
    packageName: def?.name || client.packageKey,
    status: client.status,
    goal: client.goal || "",
    offer: client.offer || "",
    destinationUrl: client.destinationUrl || "",
    actionCode: client.actionCode || "",
    imageUrl: client.imageUrl || "",
    offerWallText: client.offerWallText || "",
    offerWallStatus: client.offerWallStatus,
    variationAHeadline: client.variationAHeadline || "",
    variationABody: client.variationABody || "",
    variationBHeadline: client.variationBHeadline || "",
    variationBBody: client.variationBBody || "",
    variationCHeadline: client.variationCHeadline || "",
    variationCBody: client.variationCBody || "",
    variationDHeadline: client.variationDHeadline || "",
    variationDBody: client.variationDBody || "",
    approvalStatus: client.approvalStatus,
    approvalRound: client.approvalRound,
    refreshesUsed: client.refreshesUsed,
    refreshAllowance: def?.refreshesPerMonth ?? 0,
    assetDeadline: client.assetDeadline,
  };
}

export async function GET(req: NextRequest) {
  const token = req.nextUrl.searchParams.get("token") || "";
  const client = await clientByToken(token);
  if (!client) return NextResponse.json({ error: "This link is not valid." }, { status: 404 });
  return NextResponse.json({ client: publicView(client) });
}

export async function POST(req: NextRequest) {
  const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
  const token = typeof body.token === "string" ? body.token : "";
  const client = await clientByToken(token);
  if (!client) return NextResponse.json({ error: "This link is not valid." }, { status: 404 });
  if (client.status === "ended" || client.status === "hold_expired") {
    return NextResponse.json(
      { error: "This package is no longer active. Email Chad and he will sort it out." },
      { status: 409 }
    );
  }
  const def = packageByKey(client.packageKey);

  if (body.action === "request_refresh") {
    const allowance = def?.refreshesPerMonth ?? 0;
    if (client.refreshesUsed >= allowance) {
      return NextResponse.json(
        { error: `Your package includes ${allowance} creative refresh(es) per month and they are used up for this cycle.` },
        { status: 409 }
      );
    }
    const updated = await basePrisma.packageClient.update({
      where: { id: client.id },
      data: { refreshesUsed: client.refreshesUsed + 1, approvalStatus: "refresh_submitted" },
    });
    await logPackageEvent(
      client.workspaceId,
      client.id,
      client.businessName,
      "refresh_requested",
      `Client requested a creative refresh (${updated.refreshesUsed} of ${allowance} this cycle).`
    );
    return NextResponse.json({ ok: true, client: publicView(updated) });
  }

  const fields = readIntakeFields(body);
  const error = validateIntake(client.packageKey, fields);
  if (error) return NextResponse.json({ error }, { status: 400 });

  const updated = await basePrisma.packageClient.update({
    where: { id: client.id },
    data: {
      goal: fields.goal || null,
      offer: fields.offer || null,
      destinationUrl: fields.destinationUrl || null,
      actionCode: fields.actionCode || null,
      imageUrl: fields.imageUrl || null,
      offerWallText: fields.offerWallText || null,
      offerWallStatus:
        fields.offerWallText && client.offerWallStatus === "awaiting_offer"
          ? "queued"
          : client.offerWallStatus,
      variationAHeadline: fields.variationAHeadline || null,
      variationABody: fields.variationABody || null,
      variationBHeadline: fields.variationBHeadline || null,
      variationBBody: fields.variationBBody || null,
      variationCHeadline: fields.variationCHeadline || null,
      variationCBody: fields.variationCBody || null,
      variationDHeadline: fields.variationDHeadline || null,
      variationDBody: fields.variationDBody || null,
      // Any client copy change goes back through Chad's approval.
      approvalStatus: "submitted",
    },
  });
  await logPackageEvent(
    client.workspaceId,
    client.id,
    client.businessName,
    "intake_submitted",
    "Client submitted creative intake for approval."
  );
  return NextResponse.json({ ok: true, client: publicView(updated) });
}
