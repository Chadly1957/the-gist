// Pure monthly report draft builder for package clients (Dec 2026).
// The draft lands in Admin > Packages for Chad to approve and send
// himself; nothing here sends email. Click numbers are labeled
// honestly: recorded clicks are totals, not unique people, and are
// not filtered for automated activity.

export interface ReportEntry {
  format: string; // featured | compact
  date: string; // YYYY-MM-DD
  status: string; // proposed | scheduled | delivered | missed | credited | cancelled
  actionCount: number;
  actionCode: string | null;
}

export interface ReportInput {
  businessName: string;
  packageName: string;
  month: string; // YYYY-MM
  featuredAllowance: number;
  compactAllowance: number;
  entries: ReportEntry[]; // this cycle month
  nextEntries: ReportEntry[]; // scheduled or proposed after this month
  clicksByType: Record<string, number>;
  premiumStatus: string; // human label, e.g. "active" or "not set up yet"
  starredStatus: string | null; // null when the package has no Starred
  offerWallStatus: string;
  renewalDate: string | null; // YYYY-MM-DD
  cancelAtPeriodEnd: boolean;
  reviewStatus: string | null; // Presenting only
}

const CLICK_LABELS: Record<string, string> = {
  featured_ad: "Featured ad link",
  compact_reminder: "Solo spotlight link",
  spotlight: "Community Partners listing link",
  presenting_sponsor: "Presenting link",
  presenting_logo_bar: "Logo bar link",
  presenting_spotlight: "Presenting spotlight link",
  in_article_ad: "Campaign ad link",
  board: "Community Board link",
};

function formatLabel(format: string): string {
  return format === "featured" ? "Featured ad" : "Solo spotlight listing";
}

export function buildPackageReport(input: ReportInput): string {
  const lines: string[] = [];
  lines.push(`${input.businessName}, ${input.packageName} monthly report, ${input.month}`);
  lines.push("");

  const delivered = input.entries.filter((e) => e.status === "delivered");
  const scheduled = input.entries.filter((e) => e.status === "scheduled" || e.status === "proposed");
  const missed = input.entries.filter((e) => e.status === "missed");
  const credited = input.entries.filter((e) => e.status === "credited");
  const deliveredFeatured = delivered.filter((e) => e.format === "featured").length;
  const deliveredCompact = delivered.filter((e) => e.format === "compact").length;

  lines.push("Placements delivered");
  if (input.featuredAllowance > 0) {
    lines.push(`Featured ads: ${deliveredFeatured} of ${input.featuredAllowance} included this month.`);
  }
  lines.push(`Solo spotlight listings: ${deliveredCompact} of ${input.compactAllowance} included this month.`);
  if (delivered.length > 0) {
    for (const e of delivered) lines.push(`- ${e.date}: ${formatLabel(e.format)}`);
  } else {
    lines.push("- None delivered yet this month.");
  }
  if (scheduled.length > 0) {
    lines.push("");
    lines.push("Still scheduled this month");
    for (const e of scheduled) lines.push(`- ${e.date}: ${formatLabel(e.format)}`);
  }
  if (missed.length > 0 || credited.length > 0) {
    lines.push("");
    lines.push("Corrections");
    for (const e of missed) {
      lines.push(`- ${e.date}: ${formatLabel(e.format)} did not run. We will reschedule it or credit it, your choice.`);
    }
    for (const e of credited) {
      lines.push(`- ${e.date}: ${formatLabel(e.format)} was credited back to your account.`);
    }
  }

  lines.push("");
  lines.push("Recorded clicks");
  const clickTypes = Object.keys(input.clicksByType).filter((t) => input.clicksByType[t] > 0);
  if (clickTypes.length === 0) {
    lines.push("No advertiser link clicks recorded this month yet.");
  } else {
    for (const t of clickTypes) {
      lines.push(`- ${CLICK_LABELS[t] || t}: ${input.clicksByType[t]}`);
    }
  }
  lines.push(
    "Recorded clicks are totals across every tap on the link. They are not a count of unique people and they are not filtered for automated activity, so treat them as a directional signal, not a headcount."
  );

  const actions = input.entries.reduce((sum, e) => sum + e.actionCount, 0);
  const codes = Array.from(
    new Set(input.entries.map((e) => e.actionCode).filter(Boolean) as string[])
  );
  lines.push("");
  lines.push("Agreed action tracking");
  if (codes.length > 0) {
    lines.push(`Redemption code: ${codes.join(", ")}. Confirmed actions recorded: ${actions}.`);
  } else {
    lines.push(`Confirmed actions recorded: ${actions}.`);
  }

  lines.push("");
  lines.push("Always-on placements");
  lines.push(`- Premium Directory: ${input.premiumStatus}.`);
  if (input.starredStatus) lines.push(`- Starred Community Partners: ${input.starredStatus}.`);
  lines.push(`- Welcome Offer Wall bonus: ${input.offerWallStatus}.`);

  if (input.nextEntries.length > 0) {
    lines.push("");
    lines.push("Coming up next");
    for (const e of input.nextEntries.slice(0, 12)) {
      lines.push(`- ${e.date}: ${formatLabel(e.format)}`);
    }
  }

  lines.push("");
  if (input.cancelAtPeriodEnd && input.renewalDate) {
    lines.push(`Your package is set to end after ${input.renewalDate}. Benefits run through that date. Unused placements do not roll over.`);
  } else if (input.renewalDate) {
    lines.push(`Your package renews on ${input.renewalDate}. Cancel any time before then and benefits run through the paid period. Unused placements do not roll over.`);
  }
  if (input.reviewStatus) {
    lines.push(`Monthly review: ${input.reviewStatus}.`);
  }
  lines.push("");
  lines.push("Questions or a copy refresh for next month? Just reply to this email.");
  return lines.join("\n");
}

// Deadline reminder draft. Generated for Chad to copy and send; the
// system never emails the client on its own.
export function buildAssetReminder(args: {
  businessName: string;
  contactName: string;
  packageName: string;
  assetDeadline: string;
  firstPlacementDate: string | null;
  intakeUrl: string;
}): string {
  const first = args.firstPlacementDate
    ? ` Your first placement is scheduled for ${args.firstPlacementDate}.`
    : "";
  return [
    `Hi ${args.contactName},`,
    "",
    `Quick reminder on your ${args.packageName} package with The Gist Decatur: creative assets are due ${args.assetDeadline} (three business days before the first placement).${first}`,
    "",
    `You can send everything here: ${args.intakeUrl}`,
    "",
    "If assets come in late, the placement moves to the next available date so it still runs in full.",
    "",
    "Thanks,",
    "Chad",
    "The Gist Decatur",
  ].join("\n");
}

export function buildReviewReminder(args: {
  contactName: string;
  bookingUrl: string;
}): string {
  return [
    `Hi ${args.contactName},`,
    "",
    "Your Presenting Partner package includes a 20-minute monthly review. Pick a time that works for you here:",
    args.bookingUrl,
    "",
    "We will look at delivery, recorded clicks, and what to promote next month.",
    "",
    "Thanks,",
    "Chad",
    "The Gist Decatur",
  ].join("\n");
}
