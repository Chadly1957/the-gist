// Pure placement scheduler for advertising packages (Dec 2026).
// No database imports: the admin API and the entitlement grant feed it
// the month's existing bookings and it proposes dates that respect the
// package inventory rules:
// - at most one featured ad and one solo spotlight listing per issue
// - a client's featured and solo appearances land on different dates
// - monthly counts come from the package definition (calendar month)
// - placements spread across the month (weekly rhythm for 4, roughly
//   twice weekly for 8 featured) instead of stacking at month end
// Existing featured campaign days block the featured slot, because a
// campaign day is that issue's featured ad.

export interface ScheduleInput {
  month: string; // YYYY-MM
  featuredTotal: number;
  compactTotal: number;
  // Dates already promised to this client that count toward the totals
  // (scheduled, delivered, or credited this cycle).
  ownFeaturedDates: string[];
  ownCompactDates: string[];
  // Dates whose slot is taken by anyone (including this client).
  occupiedFeaturedDates: string[];
  occupiedCompactDates: string[];
  // Featured campaign run days; they occupy the featured slot.
  campaignDates: string[];
  // No proposal before this date (YYYY-MM-DD), e.g. today or the paid
  // period start. Omit for a full future month.
  earliestDate?: string;
}

export interface ScheduleProposal {
  featuredDates: string[];
  compactDates: string[];
  featuredShortfall: number;
  compactShortfall: number;
}

export function monthDayCount(month: string): number {
  const parts = month.split("-").map(Number);
  return new Date(Date.UTC(parts[0], parts[1], 0)).getUTCDate();
}

export function monthDates(month: string): string[] {
  const count = monthDayCount(month);
  const out: string[] = [];
  for (let d = 1; d <= count; d++) {
    out.push(`${month}-${String(d).padStart(2, "0")}`);
  }
  return out;
}

export function nextMonth(month: string): string {
  const parts = month.split("-").map(Number);
  const y = parts[1] === 12 ? parts[0] + 1 : parts[0];
  const m = parts[1] === 12 ? 1 : parts[1] + 1;
  return `${y}-${String(m).padStart(2, "0")}`;
}

// The date `count` business days before `date` (YYYY-MM-DD). Used for
// the creative asset deadline: assets due 3 business days before the
// first placement.
export function businessDaysBefore(date: string, count: number): string {
  const parts = date.split("-").map(Number);
  const d = new Date(Date.UTC(parts[0], parts[1] - 1, parts[2]));
  let remaining = count;
  while (remaining > 0) {
    d.setUTCDate(d.getUTCDate() - 1);
    const day = d.getUTCDay();
    if (day !== 0 && day !== 6) remaining--;
  }
  return d.toISOString().slice(0, 10);
}

function pickSpread(
  month: string,
  need: number,
  totalForRhythm: number,
  blocked: Set<string>,
  earliestDate: string | undefined
): string[] {
  if (need <= 0) return [];
  const days = monthDates(month);
  const dayCount = days.length;
  const rhythm = Math.max(totalForRhythm, need);
  const chosen: string[] = [];
  for (let i = 0; i < need; i++) {
    // Ideal position spreads the full monthly count evenly; when some
    // placements are already booked, the remaining proposals still aim
    // for even spacing across the month.
    const ideal = Math.round(((i + 0.5) * dayCount) / rhythm);
    let best: string | null = null;
    let bestDist = Infinity;
    for (let idx = 0; idx < days.length; idx++) {
      const date = days[idx];
      if (blocked.has(date) || chosen.indexOf(date) >= 0) continue;
      if (earliestDate && date < earliestDate) continue;
      const dist = Math.abs(idx + 1 - ideal);
      if (dist < bestDist) {
        bestDist = dist;
        best = date;
      }
    }
    if (best) chosen.push(best);
  }
  return chosen.sort();
}

export function proposeSchedule(input: ScheduleInput): ScheduleProposal {
  const ownDates = new Set<string>([...input.ownFeaturedDates, ...input.ownCompactDates]);
  const featuredBlocked = new Set<string>([
    ...input.occupiedFeaturedDates,
    ...input.campaignDates,
    ...Array.from(ownDates),
  ]);
  const featuredNeed = Math.max(0, input.featuredTotal - input.ownFeaturedDates.length);
  const featuredDates = pickSpread(
    input.month,
    featuredNeed,
    input.featuredTotal,
    featuredBlocked,
    input.earliestDate
  );

  const compactBlocked = new Set<string>([
    ...input.occupiedCompactDates,
    ...Array.from(ownDates),
    ...featuredDates,
  ]);
  const compactNeed = Math.max(0, input.compactTotal - input.ownCompactDates.length);
  const compactDates = pickSpread(
    input.month,
    compactNeed,
    input.compactTotal,
    compactBlocked,
    input.earliestDate
  );

  return {
    featuredDates,
    compactDates,
    featuredShortfall: featuredNeed - featuredDates.length,
    compactShortfall: compactNeed - compactDates.length,
  };
}

// First available date for one make-good placement on or after
// `fromDate`, searching the rest of that month and then the next month.
// Returns null when both months are full for that format.
export function firstMakeGoodDate(args: {
  format: "featured" | "compact";
  fromDate: string; // YYYY-MM-DD
  occupiedFeaturedDates: string[];
  occupiedCompactDates: string[];
  campaignDates: string[];
  ownDates: string[];
}): string | null {
  const startMonth = args.fromDate.slice(0, 7);
  const months = [startMonth, nextMonth(startMonth)];
  const occupied = new Set<string>(
    args.format === "featured"
      ? [...args.occupiedFeaturedDates, ...args.campaignDates, ...args.ownDates]
      : [...args.occupiedCompactDates, ...args.ownDates]
  );
  for (const month of months) {
    for (const date of monthDates(month)) {
      if (date < args.fromDate) continue;
      if (!occupied.has(date)) return date;
    }
  }
  return null;
}
