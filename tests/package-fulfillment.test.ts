import test from "node:test";
import assert from "node:assert/strict";
import {
  businessDaysBefore,
  firstMakeGoodDate,
  proposeSchedule,
} from "../lib/package-scheduler";
import { buildAssetReminder, buildPackageReport } from "../lib/package-report";
import { placementCopyFor, readIntakeFields, validateIntake } from "../lib/package-intake";

// Synthetic checks for package fulfillment automation. No database, no
// Stripe, no real clients: every name and date here is made up.

test("Local Visibility: 4 solo spotlights spread weekly, no featured", () => {
  const p = proposeSchedule({
    month: "2027-01",
    featuredTotal: 0,
    compactTotal: 4,
    ownFeaturedDates: [],
    ownCompactDates: [],
    occupiedFeaturedDates: [],
    occupiedCompactDates: [],
    campaignDates: [],
  });
  assert.equal(p.featuredDates.length, 0);
  assert.equal(p.compactDates.length, 4);
  assert.equal(p.compactShortfall, 0);
  const days = p.compactDates.map((d) => Number(d.slice(8)));
  for (let i = 1; i < days.length; i++) {
    assert.ok(days[i] - days[i - 1] >= 5, `spread too tight: ${days}`);
  }
});

test("Customer Action: 4 featured + 4 solo, never same date, slots respected", () => {
  const p = proposeSchedule({
    month: "2027-02",
    featuredTotal: 4,
    compactTotal: 4,
    ownFeaturedDates: [],
    ownCompactDates: [],
    occupiedFeaturedDates: ["2027-02-04", "2027-02-11"],
    occupiedCompactDates: ["2027-02-08"],
    campaignDates: ["2027-02-18", "2027-02-19"],
  });
  assert.equal(p.featuredDates.length, 4);
  assert.equal(p.compactDates.length, 4);
  const overlap = p.featuredDates.filter((d) => p.compactDates.indexOf(d) >= 0);
  assert.deepEqual(overlap, []);
  for (const blocked of ["2027-02-04", "2027-02-11", "2027-02-18", "2027-02-19"]) {
    assert.ok(p.featuredDates.indexOf(blocked) < 0, `featured on blocked ${blocked}`);
  }
  assert.ok(p.compactDates.indexOf("2027-02-08") < 0);
});

test("Presenting: 8 featured roughly twice weekly plus 4 solo on other dates", () => {
  const p = proposeSchedule({
    month: "2027-03",
    featuredTotal: 8,
    compactTotal: 4,
    ownFeaturedDates: [],
    ownCompactDates: [],
    occupiedFeaturedDates: [],
    occupiedCompactDates: [],
    campaignDates: [],
  });
  assert.equal(p.featuredDates.length, 8);
  assert.equal(p.compactDates.length, 4);
  assert.deepEqual(p.featuredDates.filter((d) => p.compactDates.indexOf(d) >= 0), []);
  const days = p.featuredDates.map((d) => Number(d.slice(8)));
  assert.ok(days[0] <= 4 && days[7] >= 27, `featured not spread: ${days}`);
});

test("already booked placements count toward the monthly allowance", () => {
  const p = proposeSchedule({
    month: "2027-01",
    featuredTotal: 4,
    compactTotal: 4,
    ownFeaturedDates: ["2027-01-05", "2027-01-12"],
    ownCompactDates: ["2027-01-07"],
    occupiedFeaturedDates: ["2027-01-05", "2027-01-12"],
    occupiedCompactDates: ["2027-01-07"],
    campaignDates: [],
  });
  assert.equal(p.featuredDates.length, 2);
  assert.equal(p.compactDates.length, 3);
  for (const d of [...p.featuredDates, ...p.compactDates]) {
    assert.ok(["2027-01-05", "2027-01-07", "2027-01-12"].indexOf(d) < 0);
  }
});

test("mid-month start proposes only remaining dates and reports shortfall honestly", () => {
  const occupiedCompact: string[] = [];
  for (let d = 20; d <= 31; d++) occupiedCompact.push(`2027-01-${d}`);
  const p = proposeSchedule({
    month: "2027-01",
    featuredTotal: 0,
    compactTotal: 4,
    ownFeaturedDates: [],
    ownCompactDates: [],
    occupiedFeaturedDates: [],
    occupiedCompactDates: occupiedCompact,
    campaignDates: [],
    earliestDate: "2027-01-25",
  });
  assert.equal(p.compactDates.length, 0);
  assert.equal(p.compactShortfall, 4);
});

test("asset deadline is 3 business days before first placement", () => {
  // Monday 2027-01-04 minus 3 business days is Wednesday 2026-12-30.
  assert.equal(businessDaysBefore("2027-01-04", 3), "2026-12-30");
  // Friday 2027-01-08 minus 3 business days is Tuesday 2027-01-05.
  assert.equal(businessDaysBefore("2027-01-08", 3), "2027-01-05");
});

test("make-good finds the next open slot and skips campaign days", () => {
  const date = firstMakeGoodDate({
    format: "featured",
    fromDate: "2027-01-10",
    occupiedFeaturedDates: ["2027-01-10", "2027-01-12"],
    occupiedCompactDates: [],
    campaignDates: ["2027-01-11"],
    ownDates: ["2027-01-13"],
  });
  assert.equal(date, "2027-01-14");
});

test("intake word limits: 70 featured, 30 solo, links checked", () => {
  const long = Array.from({ length: 71 }, () => "word").join(" ");
  const fields = readIntakeFields({ variationABody: long, destinationUrl: "notaurl" });
  assert.ok(validateIntake("customer_action", fields)?.includes("destination link"));
  fields.destinationUrl = "https://example.com";
  assert.ok(validateIntake("customer_action", fields)?.includes("70 words"));
  const local = readIntakeFields({
    variationABody: Array.from({ length: 31 }, () => "word").join(" "),
  });
  assert.ok(validateIntake("local_visibility", local)?.includes("30 words"));
});

test("placement copy rotates variations and flags missing solo copy", () => {
  const fields = readIntakeFields({
    offer: "A very long offer that keeps going with more and more words added until it clearly passes thirty words in total length for sure yes indeed it does and then some more words follow here",
    variationAHeadline: "A headline",
    variationABody: "Variation A copy.",
    variationBHeadline: "B headline",
    variationBBody: "Variation B copy.",
  });
  assert.equal(placementCopyFor("customer_action", "featured", 0, fields, "Bakery")?.body, "Variation A copy.");
  assert.equal(placementCopyFor("customer_action", "featured", 1, fields, "Bakery")?.body, "Variation B copy.");
  assert.equal(placementCopyFor("customer_action", "featured", 2, fields, "Bakery")?.body, "Variation A copy.");
  // Offer is over 30 words, so solo copy is flagged missing, never auto-trimmed.
  assert.equal(placementCopyFor("customer_action", "compact", 0, fields, "Bakery"), null);
  const short = readIntakeFields({ offer: "Fresh bread every morning on Prairie Street." });
  assert.equal(
    placementCopyFor("customer_action", "compact", 0, short, "Bakery")?.body,
    "Fresh bread every morning on Prairie Street."
  );
});

test("report draft labels clicks honestly and carries credits and renewal", () => {
  const body = buildPackageReport({
    businessName: "Prairie Street Bakery",
    packageName: "Customer Action",
    month: "2027-01",
    featuredAllowance: 4,
    compactAllowance: 4,
    entries: [
      { format: "featured", date: "2027-01-05", status: "delivered", actionCount: 3, actionCode: "GIST10" },
      { format: "compact", date: "2027-01-07", status: "delivered", actionCount: 0, actionCode: "GIST10" },
      { format: "featured", date: "2027-01-12", status: "missed", actionCount: 0, actionCode: null },
      { format: "compact", date: "2027-01-14", status: "credited", actionCount: 0, actionCode: null },
    ],
    nextEntries: [{ format: "featured", date: "2027-02-02", status: "scheduled", actionCount: 0, actionCode: null }],
    clicksByType: { featured_ad: 12, compact_reminder: 4 },
    premiumStatus: "active, included in your package",
    starredStatus: null,
    offerWallStatus: "approved and running for new subscribers",
    renewalDate: "2027-02-01",
    cancelAtPeriodEnd: false,
    reviewStatus: null,
  });
  assert.ok(body.includes("Featured ads: 1 of 4"));
  assert.ok(body.includes("not a count of unique people"));
  assert.ok(body.includes("not filtered for automated activity"));
  assert.ok(body.includes("GIST10"));
  assert.ok(body.includes("Confirmed actions recorded: 3"));
  assert.ok(body.includes("credited back"));
  assert.ok(body.includes("renews on 2027-02-01"));
  assert.ok(body.includes("2027-02-02"));
  assert.ok(!body.includes("—") && !body.includes("–"));
});

test("asset reminder draft is copy Chad sends, with deadline and intake link", () => {
  const draft = buildAssetReminder({
    businessName: "Prairie Street Bakery",
    contactName: "Pat",
    packageName: "Local Visibility",
    assetDeadline: "2027-01-04",
    firstPlacementDate: "2027-01-07",
    intakeUrl: "https://www.thegistdecatur.com/package-intake/example",
  });
  assert.ok(draft.includes("2027-01-04"));
  assert.ok(draft.includes("next available date"));
  assert.ok(!draft.includes("—") && !draft.includes("–"));
});
