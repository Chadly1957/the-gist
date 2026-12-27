import { getWorkspace } from "@/lib/workspace";
import { NextResponse } from "next/server";
import { isPlusFoundingOpen, isPlusLaunched } from "@/lib/plus-server";

export const dynamic = "force-dynamic";

// Public launch state for this city, so client surfaces (shop card, deals
// landing, homepage, OTO) can swap copy only after Chad flips the toggle.
export async function GET() {
  const workspace = await getWorkspace();
  return NextResponse.json({
    launched: await isPlusLaunched(workspace.id),
    foundingOpen: await isPlusFoundingOpen(workspace.id),
    city: workspace.area,
  });
}
