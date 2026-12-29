import { test } from "node:test";
import assert from "node:assert/strict";
import { renderTemplate, type Block, type CalloutItem } from "../lib/template-renderer";

const articlesBlock: Block = { id: "a1", type: "articles", content: {} };

function article(n: number) {
  return {
    title: `Article ${n}`,
    description: `Desc ${n}`,
    imageUrl: null,
    articleUrl: `https://example.com/${n}`,
    sourceName: "Source",
    publishedAt: new Date("2027-01-04T12:00:00Z"),
  };
}

const callout: CalloutItem = {
  bookingId: "booking123",
  businessName: "Decatur Civic Center",
  headline: "Outdoor Living Expo: exhibitor spots are open",
  body: "The Decatur Civic Center is booking exhibitors for the Outdoor Living Expo, April 3-4.",
  ctaUrl: "https://example.com/exhibitors",
  ctaLabel: "Become an exhibitor",
  logoUrl: "https://example.com/logo.png",
};

test("callout renders between articles, after the second", () => {
  const html = renderTemplate([articlesBlock], [article(1), article(2), article(3)], { callouts: [callout] });
  assert.ok(html.includes("Callout"));
  assert.ok(html.includes("Outdoor Living Expo: exhibitor spots are open"));
  assert.ok(html.includes("Become an exhibitor"));
  const pos2 = html.indexOf("Article 2");
  const posCallout = html.indexOf("Outdoor Living Expo");
  const pos3 = html.indexOf("Article 3");
  assert.ok(pos2 < posCallout && posCallout < pos3, "callout sits between article 2 and 3");
});

test("no callout scheduled renders no callout card", () => {
  const html = renderTemplate([articlesBlock], [article(1)], {});
  assert.ok(!html.includes("Become an exhibitor"));
});

test("callout CTA is click-tracked with booking id", () => {
  const html = renderTemplate(
    [articlesBlock],
    [article(1)],
    { callouts: [callout] },
    { baseUrl: "https://thegistdecatur.com", sign: () => "sig" }
  );
  assert.ok(html.includes("t=callout"));
  assert.ok(html.includes("a=booking123"));
});

test("callout still renders in an issue with no articles", () => {
  const html = renderTemplate([articlesBlock], [], { callouts: [callout] });
  assert.ok(html.includes("Outdoor Living Expo"));
});

test("callout copy is escaped", () => {
  const html = renderTemplate([articlesBlock], [article(1)], {
    callouts: [{ ...callout, headline: "<script>alert(1)</script>" }],
  });
  assert.ok(!html.includes("<script>alert(1)</script>"));
});
