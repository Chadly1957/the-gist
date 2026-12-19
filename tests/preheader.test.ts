import test from "node:test";
import assert from "node:assert/strict";
import {
  normalizePreheader,
  preheaderHtml,
  cleanAiPreheader,
  buildPreheaderPrompt,
  generatePreheader,
} from "../lib/preheader";
import { renderTemplate } from "../lib/template-renderer";

// Synthetic checks for the compose preheader. No database, no real
// model call (fetch is mocked), no sends.

test("empty preheader renders nothing, old behavior unchanged", () => {
  assert.equal(preheaderHtml(""), "");
  assert.equal(preheaderHtml("   "), "");
  assert.equal(preheaderHtml(undefined), "");
  const html = renderTemplate([], [], {}, undefined, [], undefined, undefined, undefined, undefined, undefined, undefined, "");
  assert.ok(!html.includes("mso-hide"));
});

test("preheader renders hidden with padding, first in body", () => {
  const html = renderTemplate([], [], {}, undefined, [], undefined, undefined, undefined, undefined, undefined, undefined, "Sushi, Elvis, and a bell ringing showdown");
  const bodyIdx = html.indexOf("<body>");
  const preIdx = html.indexOf("Sushi, Elvis");
  const wrapIdx = html.indexOf('class="wrapper"');
  assert.ok(bodyIdx < preIdx && preIdx < wrapIdx);
  assert.ok(html.includes("display:none"));
  assert.ok(html.includes("&zwnj;&nbsp;"));
});

test("html is escaped and whitespace collapsed, long text capped", () => {
  assert.equal(normalizePreheader("  a\n\n b  "), "a b");
  const html = preheaderHtml('<script>alert("x")</script>');
  assert.ok(!html.includes("<script>"));
  assert.ok(html.includes("&lt;script&gt;"));
  assert.equal(normalizePreheader("x".repeat(500)).length, 200);
});

test("AI prompt uses only selected titles and decks, bans dashes", () => {
  const { system, user } = buildPreheaderPrompt(
    [{ title: "Creedence Revived Saturday", description: "Lincoln Square" }],
    "Decatur"
  );
  assert.ok(system.includes("ONE sentence"));
  assert.ok(system.includes("Never use em dashes"));
  assert.ok(user.includes("Creedence Revived Saturday"));
});

test("AI reply cleaning strips quotes, dashes, and caps length", () => {
  assert.equal(cleanAiPreheader('"Big news — tonight!"'), "Big news, tonight!");
  const long = cleanAiPreheader("word ".repeat(60));
  assert.ok(long.length <= 111);
});

test("generate with zero articles is a friendly error, no model call", async () => {
  let called = false;
  const result = await generatePreheader([], "Decatur", {
    token: "test",
    fetchImpl: async () => {
      called = true;
      return { ok: true, json: async () => ({}) };
    },
  });
  assert.ok("error" in result && result.error.includes("Select at least one article"));
  assert.equal(called, false);
});

test("generate returns cleaned sentence from mocked Qwen response", async () => {
  const result = await generatePreheader(
    [{ title: "Christmas with Elvis Sunday", description: "Lincoln Square" }],
    "Decatur",
    {
      token: "test",
      fetchImpl: async (url, init) => {
        assert.ok(String(url).includes("ai-gateway.vercel.sh"));
        const body = JSON.parse(String(init.body));
        assert.equal(body.model, "alibaba/qwen4-35b-a3b");
        // Reasoning tokens count against the cap; 80 starved the reply.
        assert.ok(body.max_tokens >= 500);
        return {
          ok: true,
          json: async () => ({
            choices: [{ message: { content: '"Elvis is in the building Sunday, plus sushi talk."' } }],
          }),
        };
      },
    }
  );
  assert.deepEqual(result, { preheader: "Elvis is in the building Sunday, plus sushi talk." });
});

test("generate handles missing token and model failure plainly", async () => {
  const noToken = await generatePreheader([{ title: "X" }], "Decatur", { token: "" });
  assert.ok("error" in noToken && noToken.error.includes("not configured"));
  const failed = await generatePreheader([{ title: "X" }], "Decatur", {
    token: "test",
    fetchImpl: async () => ({ ok: false, status: 403, json: async () => ({}), text: async () => "forbidden" }),
  });
  assert.ok("error" in failed && failed.error.includes("failed") && failed.error.includes("403"));
});
