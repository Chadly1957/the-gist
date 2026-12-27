import { test } from "node:test";
import assert from "node:assert/strict";
import { weatherBucket, sampleWeatherSnapshot } from "../lib/weather";
import { weatherHeaderUrl, hasWeatherHeaderBlock } from "../lib/weather-header";
import { renderTemplate, type Block } from "../lib/template-renderer";

test("bucket: clear and mainly clear are sun", () => {
  assert.equal(weatherBucket(0, 5), "sun");
  assert.equal(weatherBucket(1, 5), "sun");
});

test("bucket: partly, overcast, fog, unknown are cloudy", () => {
  assert.equal(weatherBucket(2, 5), "cloudy");
  assert.equal(weatherBucket(3, 5), "cloudy");
  assert.equal(weatherBucket(45, 5), "cloudy");
  assert.equal(weatherBucket(48, 5), "cloudy");
  assert.equal(weatherBucket(-1, 5), "cloudy");
});

test("bucket: drizzle, rain, showers, thunderstorms are rain", () => {
  assert.equal(weatherBucket(51, 5), "rain");
  assert.equal(weatherBucket(57, 5), "rain");
  assert.equal(weatherBucket(61, 5), "rain");
  assert.equal(weatherBucket(67, 5), "rain");
  assert.equal(weatherBucket(80, 5), "rain");
  assert.equal(weatherBucket(82, 5), "rain");
  assert.equal(weatherBucket(95, 5), "rain");
  assert.equal(weatherBucket(99, 5), "rain");
});

test("bucket: snow codes are snow", () => {
  assert.equal(weatherBucket(71, 5), "snow");
  assert.equal(weatherBucket(77, 5), "snow");
  assert.equal(weatherBucket(85, 5), "snow");
  assert.equal(weatherBucket(86, 5), "snow");
});

test("bucket: wind at 20+ with no precipitation, boundary exact", () => {
  assert.equal(weatherBucket(0, 19), "sun");
  assert.equal(weatherBucket(0, 20), "wind");
  assert.equal(weatherBucket(3, 25), "wind");
  assert.equal(weatherBucket(45, 20), "wind");
});

test("bucket: precipitation beats wind", () => {
  assert.equal(weatherBucket(61, 40), "rain");
  assert.equal(weatherBucket(71, 40), "snow");
  assert.equal(weatherBucket(95, 40), "rain");
});

test("url: decatur absolute, effingham and missing bucket fall back", () => {
  assert.equal(
    weatherHeaderUrl({ workspaceSlug: "decatur", appUrl: "https://www.thegistdecatur.com" }, "snow"),
    "https://www.thegistdecatur.com/weather-header/decatur/snow.gif"
  );
  assert.equal(
    weatherHeaderUrl({ workspaceSlug: "effingham", appUrl: "https://www.thegisteffingham.com" }, "snow"),
    null
  );
  assert.equal(weatherHeaderUrl({ workspaceSlug: "decatur", appUrl: "" }, undefined), null);
  assert.equal(weatherHeaderUrl(undefined, "rain"), null);
});

test("hasWeatherHeaderBlock only for opted-in image blocks", () => {
  assert.equal(hasWeatherHeaderBlock([{ type: "image", content: { weatherHeader: "true" } }]), true);
  assert.equal(hasWeatherHeaderBlock([{ type: "image", content: {} }]), false);
  assert.equal(hasWeatherHeaderBlock([{ type: "weather", content: { weatherHeader: "true" } }]), false);
});

const headerBlock: Block = {
  id: "h1",
  type: "image",
  content: { url: "https://example.com/header.png", alt: "The Gist Decatur", weatherHeader: "true" },
};

test("render: opted-in header swaps to bucket GIF with alt kept", () => {
  const html = renderTemplate(
    [headerBlock], [], {}, undefined, [], undefined, undefined,
    { ...sampleWeatherSnapshot(), bucket: "rain" },
    undefined, undefined, undefined, undefined,
    { workspaceSlug: "decatur", appUrl: "https://www.thegistdecatur.com" }
  );
  assert.ok(html.includes("https://www.thegistdecatur.com/weather-header/decatur/rain.gif"));
  assert.ok(html.includes('alt="The Gist Decatur"'));
  assert.ok(!html.includes("https://example.com/header.png"));
});

test("render: effingham and no-weather keep the set image", () => {
  const eff = renderTemplate(
    [headerBlock], [], {}, undefined, [], undefined, undefined,
    { ...sampleWeatherSnapshot(), bucket: "rain" },
    undefined, undefined, undefined, undefined,
    { workspaceSlug: "effingham", appUrl: "https://www.thegisteffingham.com" }
  );
  assert.ok(eff.includes("https://example.com/header.png"));
  const noWeather = renderTemplate([headerBlock]);
  assert.ok(noWeather.includes("https://example.com/header.png"));
});

test("render: plain image block never swaps", () => {
  const plain: Block = { id: "i1", type: "image", content: { url: "https://example.com/photo.jpg" } };
  const html = renderTemplate(
    [plain], [], {}, undefined, [], undefined, undefined,
    sampleWeatherSnapshot(), undefined, undefined, undefined, undefined,
    { workspaceSlug: "decatur", appUrl: "https://www.thegistdecatur.com" }
  );
  assert.ok(html.includes("https://example.com/photo.jpg"));
  assert.ok(!html.includes("weather-header"));
});
