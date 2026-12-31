import { test } from "node:test";
import assert from "node:assert/strict";
import { facebookShareUrl } from "../lib/share";

test("Decatur article canonical URL is shared encoded", () => {
  assert.equal(
    facebookShareUrl(
      "https://www.thegistdecatur.com/articles/chatgpt-named-12-of-34-decatur-plumbers-and-roofers"
    ),
    "https://www.facebook.com/sharer/sharer.php?u=https%3A%2F%2Fwww.thegistdecatur.com%2Farticles%2Fchatgpt-named-12-of-34-decatur-plumbers-and-roofers"
  );
});

test("Effingham article keeps its own domain", () => {
  const href = facebookShareUrl(
    "https://www.thegisteffingham.com/articles/firefly-grill-serves-new-year-s-eve-tasting-menus"
  );
  assert.ok(href.includes("thegisteffingham.com"));
  assert.ok(!href.includes("thegistdecatur.com"));
});

test("query strings and fragments cannot break out of the u parameter", () => {
  const href = facebookShareUrl(
    "https://www.thegistdecatur.com/articles/a-slug?utm_source=x&next=/evil#frag"
  );
  const parsed = new URL(href);
  assert.equal(parsed.hostname, "www.facebook.com");
  assert.equal(
    parsed.searchParams.get("u"),
    "https://www.thegistdecatur.com/articles/a-slug?utm_source=x&next=/evil#frag"
  );
  assert.equal(parsed.searchParams.get("next"), null);
});

test("evergreen local story URL shares the same way", () => {
  assert.equal(
    facebookShareUrl("https://www.thegistdecatur.com/local/best-pizza"),
    "https://www.facebook.com/sharer/sharer.php?u=https%3A%2F%2Fwww.thegistdecatur.com%2Flocal%2Fbest-pizza"
  );
});
