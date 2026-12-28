import test from "node:test";
import assert from "node:assert/strict";
import {
  cityDisplayName,
  pastSubjectExamples,
  buildIntroPrompt,
  buildSubjectPrompt,
  cleanAiIntro,
  cleanAiSubject,
  generateIntro,
  generateSubject,
} from "../lib/compose-ai";

// Synthetic checks for compose AI autowrite. No database, no real
// model call (fetch is mocked), no sends.

test("city name comes from the workspace name", () => {
  assert.equal(cityDisplayName("The Gist Decatur"), "Decatur");
  assert.equal(cityDisplayName("The Gist Effingham"), "Effingham");
  assert.equal(cityDisplayName("The Gist Coles County"), "Coles County");
});

test("subject examples are Chad's real past subjects, city aware", () => {
  assert.ok(pastSubjectExamples("decatur").includes("🍣 Should We Get Sushi?"));
  assert.ok(pastSubjectExamples("effingham").includes("🎁 Wrap Em Up"));
  assert.equal(pastSubjectExamples("mattoon-charleston").length, 10);
});

test("intro prompt demands Chad's exact layout and bans dashes", () => {
  const { system, user } = buildIntroPrompt(
    "cold morning, lots of Christmas stuff this weekend",
    [{ title: "Santa at the Transfer House", description: "Final hours" }],
    "Decatur"
  );
  assert.ok(system.includes("Good morning, Decatur!"));
  assert.ok(system.includes("1 to 3 sentences"));
  assert.ok(system.includes("short outro"));
  assert.ok(system.includes("Never use em dashes"));
  assert.ok(user.includes("cold morning"));
  assert.ok(user.includes("Santa at the Transfer House"));
});

test("intro prompt with empty idea drafts from the articles", () => {
  const { user } = buildIntroPrompt(
    "",
    [{ title: "Gift wrapping at the mall" }],
    "Effingham"
  );
  assert.ok(user.includes("left the intro blank"));
  assert.ok(user.includes("Gift wrapping at the mall"));
});

test("intro cleaning forces greeting, body, outro layout", () => {
  const cleaned = cleanAiIntro(
    "Good morning, Springfield!\n\nIt is a cold one out there, but the town is full of Christmas plans this weekend. Santa is making his last rounds too.\n\nBundle up and come see.",
    "Decatur"
  );
  assert.equal(
    cleaned,
    "Good morning, Decatur!\n\nIt is a cold one out there, but the town is full of Christmas plans this weekend. Santa is making his last rounds too.\n\nBundle up and come see."
  );
});

test("intro cleaning adds outro, caps sentences, strips dashes", () => {
  const cleaned = cleanAiIntro(
    "One. Two. Three. Four should go — really.",
    "Effingham"
  );
  const paras = cleaned.split("\n\n");
  assert.equal(paras.length, 3);
  assert.equal(paras[0], "Good morning, Effingham!");
  assert.ok(!paras[1].includes("Four"));
  assert.ok(!cleaned.includes("—"));
  assert.equal(paras[2], "Let's get into it.");
  assert.equal(cleanAiIntro("", "Decatur"), "");
  assert.equal(cleanAiIntro("Good morning, Decatur!", "Decatur"), "");
});

test("subject prompt carries past examples and one emoji rule", () => {
  const { system, user } = buildSubjectPrompt(
    [{ title: "Santa's final Transfer House hours", description: "Through Christmas Eve" }],
    "Decatur",
    "decatur"
  );
  assert.ok(system.includes("🍣 Should We Get Sushi?"));
  assert.ok(system.includes("exactly one emoji"));
  assert.ok(user.includes("Transfer House"));
});

test("subject cleaning keeps one leading emoji and caps length", () => {
  assert.equal(cleanAiSubject('"🎅 Santa Is Almost Done 🎄"'), "🎅 Santa Is Almost Done");
  assert.equal(cleanAiSubject("Santa Is Almost Done 🎅"), "🎅 Santa Is Almost Done");
  assert.equal(cleanAiSubject("No emoji here"), "");
  assert.equal(cleanAiSubject(""), "");
  const long = cleanAiSubject("🎄 " + "Very Long Subject Phrase ".repeat(6));
  assert.ok(long.length <= 60);
  assert.ok(!cleanAiSubject("🎄 Christmas — Almost Here").includes("—"));
});

test("generate intro with no idea and no articles is a friendly error", async () => {
  let called = false;
  const result = await generateIntro("", [], "Decatur", {
    token: "test",
    fetchImpl: async () => {
      called = true;
      return { ok: true, json: async () => ({}) };
    },
  });
  assert.ok("error" in result && result.error.includes("Jot a quick idea"));
  assert.equal(called, false);
});

test("generate subject with zero articles is a friendly error", async () => {
  const result = await generateSubject([], "Decatur", "decatur", { token: "test" });
  assert.ok("error" in result && result.error.includes("Select at least one article"));
});

test("generate intro returns laid out draft from mocked Qwen", async () => {
  const result = await generateIntro("solstice tonight, cozy vibes", [], "Effingham", {
    token: "test",
    fetchImpl: async (url, init) => {
      assert.ok(String(url).includes("ai-gateway.vercel.sh"));
      const body = JSON.parse(String(init.body));
      assert.equal(body.model, "alibaba/qwen4-35b-a3b");
      assert.ok(body.max_tokens >= 500);
      assert.equal(body.include_reasoning, false);
      return {
        ok: true,
        json: async () => ({
          choices: [
            {
              message: {
                content:
                  "Good morning, Effingham!\n\nThe longest night of the year is here, and there is a cozy way to spend it right in town.\n\nSee you out there.",
              },
            },
          ],
        }),
      };
    },
  });
  assert.deepEqual(result, {
    intro:
      "Good morning, Effingham!\n\nThe longest night of the year is here, and there is a cozy way to spend it right in town.\n\nSee you out there.",
  });
});

test("generate subject returns cleaned subject from mocked Qwen", async () => {
  const result = await generateSubject(
    [{ title: "Santa's final Transfer House hours" }],
    "Decatur",
    "decatur",
    {
      token: "test",
      fetchImpl: async () => ({
        ok: true,
        json: async () => ({
          choices: [{ message: { content: "🎅 Santa Is Almost Done" } }],
        }),
      }),
    }
  );
  assert.deepEqual(result, { subject: "🎅 Santa Is Almost Done" });
});

test("generate handles missing token, gateway failure, empty reply", async () => {
  const noToken = await generateIntro("idea", [], "Decatur", { token: "" });
  assert.ok("error" in noToken && noToken.error.includes("not configured"));
  const failed = await generateSubject([{ title: "X" }], "Decatur", "decatur", {
    token: "test",
    fetchImpl: async () => ({
      ok: false,
      status: 403,
      json: async () => ({}),
      text: async () => "forbidden",
    }),
  });
  assert.ok("error" in failed && failed.error.includes("403"));
  const empty = await generateIntro("idea", [], "Decatur", {
    token: "test",
    fetchImpl: async () => ({
      ok: true,
      json: async () => ({ choices: [{ message: { content: "" } }] }),
    }),
  });
  assert.ok("error" in empty && empty.error.includes("empty"));
});

// --- Subject cycle (Chad, Dec 28, 2026) ---------------------------------
// Presses walk selected articles top to bottom, then wrap. Selection
// or order changes reset via the key. Advance happens on success only
// in the UI; these cover the pure order/wrap/reset rules and that the
// prompt carries only the target story.

import {
  subjectTargetIndex,
  advanceSubjectIndex,
  subjectSelectionKey,
} from "../lib/compose-ai";

test("subject cycle walks top to bottom then wraps", () => {
  const order: number[] = [];
  let next = 0;
  for (let press = 0; press < 7; press++) {
    order.push(subjectTargetIndex(next, 3));
    next = advanceSubjectIndex(next, 3);
  }
  assert.deepEqual(order, [0, 1, 2, 0, 1, 2, 0]);
});

test("subject cycle with one article always targets it", () => {
  assert.equal(subjectTargetIndex(0, 1), 0);
  assert.equal(advanceSubjectIndex(0, 1), 0);
  assert.equal(subjectTargetIndex(5, 1), 0);
  assert.equal(subjectTargetIndex(0, 0), 0);
  assert.equal(advanceSubjectIndex(0, 0), 0);
});

test("subject selection key changes on set or order change, resetting cycle", () => {
  const base = subjectSelectionKey(["a", "b", "c"]);
  assert.equal(subjectSelectionKey(["a", "b", "c"]), base);
  assert.notEqual(subjectSelectionKey(["b", "a", "c"]), base);
  assert.notEqual(subjectSelectionKey(["a", "b"]), base);
  assert.notEqual(subjectSelectionKey(["a", "b", "c", "d"]), base);
  assert.notEqual(subjectSelectionKey([]), base);
});

test("subject prompt carries only the target article", () => {
  const articles = [
    { title: "Top story about the lake", description: "First" },
    { title: "Second story about sushi", description: "Second" },
    { title: "Third story about Santa", description: "Third" },
  ];
  const second = buildSubjectPrompt(articles, "Decatur", "decatur", 1);
  assert.ok(second.user.includes("Second story about sushi"));
  assert.ok(!second.user.includes("Top story"));
  assert.ok(!second.user.includes("Third story"));
  assert.ok(second.system.includes("no other topic"));
  // Out of range wraps instead of breaking.
  const wrapped = buildSubjectPrompt(articles, "Decatur", "decatur", 3);
  assert.ok(wrapped.user.includes("Top story about the lake"));
});

test("generate subject prompts the target article only", async () => {
  let seenUser = "";
  const result = await generateSubject(
    [{ title: "Alpha headline" }, { title: "Beta headline" }],
    "Effingham",
    "effingham",
    {
      token: "test",
      fetchImpl: async (_url, init) => {
        const body = JSON.parse(String(init.body));
        seenUser = body.messages[1].content;
        return {
          ok: true,
          json: async () => ({
            choices: [{ message: { content: "🎁 Beta Time" } }],
          }),
        };
      },
    },
    1
  );
  assert.deepEqual(result, { subject: "🎁 Beta Time" });
  assert.ok(seenUser.includes("Beta headline"));
  assert.ok(!seenUser.includes("Alpha headline"));
});
