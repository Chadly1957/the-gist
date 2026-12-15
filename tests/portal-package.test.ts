import test from "node:test";
import assert from "node:assert/strict";
import {
  placementBelongsToProfile,
  placementEditable,
  readPlacementEdit,
  validatePlacementEdit,
} from "../lib/portal-package";

// Synthetic checks for portal package ad editing. No database, no real
// clients: every name and date here is made up.

const fields = (body: string) =>
  readPlacementEdit({ headline: "Hi", body, ctaLabel: "Go", ctaUrl: "https://example.com", imageUrl: "" });

test("featured copy over 70 words is rejected, solo over 30 is rejected", () => {
  const long71 = Array(71).fill("word").join(" ");
  const long31 = Array(31).fill("word").join(" ");
  assert.match(validatePlacementEdit("featured", fields(long71)) || "", /70 words/);
  assert.match(validatePlacementEdit("compact", fields(long31)) || "", /30 words/);
  assert.equal(validatePlacementEdit("featured", fields("short copy")), null);
  assert.equal(validatePlacementEdit("compact", fields("short copy")), null);
});

test("links must be http(s), copy is required", () => {
  assert.match(
    validatePlacementEdit("featured", readPlacementEdit({ body: "x", ctaUrl: "notaurl" })) || "",
    /button link/
  );
  assert.match(
    validatePlacementEdit("featured", readPlacementEdit({ body: "x", imageUrl: "ftp://x" })) || "",
    /image link/
  );
  assert.match(validatePlacementEdit("featured", fields("")) || "", /required/);
});

test("only upcoming scheduled or proposed placements are editable", () => {
  assert.equal(placementEditable("scheduled", "2027-01-10", "2027-01-01"), true);
  assert.equal(placementEditable("proposed", "2027-01-10", "2027-01-01"), true);
  assert.equal(placementEditable("delivered", "2027-01-10", "2027-01-01"), false);
  assert.equal(placementEditable("scheduled", "2026-12-01", "2027-01-01"), false);
  assert.equal(placementEditable("cancelled", "2027-01-10", "2027-01-01"), false);
});

test("ownership is scoped to own client or exact business name in workspace", () => {
  const profile = { workspaceId: "decatur", businessName: "Prairie Bakery" };
  assert.equal(
    placementBelongsToProfile(
      { workspaceId: "decatur", businessName: "Other", packageClientId: "c1" },
      profile,
      ["c1"]
    ),
    true
  );
  assert.equal(
    placementBelongsToProfile(
      { workspaceId: "decatur", businessName: "Prairie Bakery", packageClientId: null },
      profile,
      []
    ),
    true
  );
  assert.equal(
    placementBelongsToProfile(
      { workspaceId: "decatur", businessName: "Other", packageClientId: "c2" },
      profile,
      ["c1"]
    ),
    false
  );
  assert.equal(
    placementBelongsToProfile(
      { workspaceId: "effingham", businessName: "Prairie Bakery", packageClientId: null },
      profile,
      []
    ),
    false
  );
});
