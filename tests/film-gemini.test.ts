import "./_localstorage-stub";
import assert from "node:assert/strict";
import { test } from "node:test";
import { geminiPicks } from "../src/lib/film-gemini";
import { DEFAULT_GEMINI_MODEL, GEMINI_MODELS } from "../src/lib/film-gemini-models";
import { FILM_GEMINI_KEY, setSecret } from "../src/lib/secret-store";
import { hasSensitiveRequestHeaders } from "../src/lib/fetch-fallback-policy";
import { ideas, previewIdeas, filmPrompt } from "../src/lib/film-picks";

const model = DEFAULT_GEMINI_MODEL;
const profile = "gemini-test";
const secret = FILM_GEMINI_KEY + "." + profile;
const prompt = filmPrompt({ type: "movie", id: "tt1", name: "Seed" }, ["slow"], ["Avoid"], "both");
const event = (text: string, finishReason?: string) =>
  "data: " +
  JSON.stringify({
    candidates: [
      { content: { parts: [{ thought: true, text: "ignore" }, { text }] }, finishReason },
    ],
  }) +
  "\r\n\r\n";

test("Gemini streams mixed picks with the shared prompt and a profile-only header", async (t) => {
  setSecret(secret, " test-key ");
  t.after(() => setSecret(secret, null));
  assert.equal(GEMINI_MODELS.length, 8);
  assert.equal(model, "gemini-3.5-flash-lite");
  const first = '[{"type":"movie","title":"Café","year":2020,"why":"Quiet"}';
  const rest = ',{"type":"series","title":"Show","year":2021,"why":"Slow"}]';
  const bytes = new TextEncoder().encode(event(first) + event(rest, "STOP"));
  const previews: string[] = [];
  const result = await geminiPicks(
    profile,
    model,
    prompt,
    (s) => previews.push(s),
    async (url, init) => {
      assert.equal(
        url,
        "https://generativelanguage.googleapis.com/v1beta/models/" +
          model +
          ":streamGenerateContent?alt=sse",
      );
      assert.equal(new Headers(init?.headers).get("x-goog-api-key"), "test-key");
      assert.ok(hasSensitiveRequestHeaders(init?.headers));
      assert.equal(JSON.parse(String(init?.body)).contents[0].parts[0].text, prompt);
      return new Response(
        new ReadableStream({
          start(c) {
            for (const b of bytes) c.enqueue(Uint8Array.of(b));
            c.close();
          },
        }),
      );
    },
  );
  assert.equal(previewIdeas(previews[0], "both")[0].title, "Café");
  assert.equal(ideas(result, "both")[1].type, "series");
  await assert.rejects(
    geminiPicks(
      "another",
      model,
      prompt,
      () => {},
      async () => assert.fail(),
    ),
    (e) => e === "gemini-missing",
  );
});
test("Gemini rejects incomplete outputs, unavailable models and provider errors", async (t) => {
  setSecret(secret, "fake");
  t.after(() => setSecret(secret, null));
  const run = (body: string, status = 200, id = model) =>
    geminiPicks(
      profile,
      id,
      prompt,
      () => {},
      async () => new Response(body, { status }),
    );
  await assert.rejects(run(event("[]")), /incomplete/);
  await assert.rejects(run(event("[]", "MAX_TOKENS")), /gemini/);
  await assert.rejects(run("", 200, "unknown"), /model/);
  await assert.rejects(run("", 403), (e) => e === "gemini-key");
  await assert.rejects(run("", 429), (e) => e === "limit");
});
