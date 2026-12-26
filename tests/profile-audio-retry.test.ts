import assert from "node:assert/strict";
import test from "node:test";
import { evaluateModule } from "./helpers/module-dom.ts";
import { FAILURES, LATER, cacheParts, flaky, json } from "./helpers/flaky-service.ts";

const audio = { provider: "youtube", url: "https://youtu.be/x" };
const setUp = (t: any, ...answers: unknown[]) => {
  t.mock.timers.enable({ apis: ["Date"], now: 1_000 });
  const service = flaky(...answers);
  const { fetchAudioMeta } = evaluateModule("src/lib/social/profile-audio.ts", {
    ...cacheParts,
    "@/lib/safe-fetch": { safeFetch: service.fetch },
  });
  return {
    title: async (signal?: AbortSignal) => (await fetchAudioMeta(audio, signal))?.title,
    service,
  };
};

for (const [name, failure] of FAILURES) {
  test(`the title of a profile's song comes back a minute after ${name}`, async (t) => {
    const { title, service } = setUp(t, failure, json({ title: "Song" }));
    assert.equal(await title(), undefined);
    assert.equal(await title(), undefined);
    assert.equal(service.asked.length, 1, "not again within the minute");
    t.mock.timers.tick(LATER);
    assert.equal(await title(), "Song");
  });
}

test("leaving a profile early does not count as a song without a title", async (t) => {
  const { title } = setUp(t, new Error("aborted"), json({ title: "Song" }));
  assert.equal(await title(AbortSignal.abort()), undefined);
  assert.equal(await title(), "Song", "the next visit asks at once");
});
