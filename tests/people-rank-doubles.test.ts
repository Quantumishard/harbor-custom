import assert from "node:assert/strict";
import test from "node:test";
import { evaluateModule } from "./helpers/module-dom.ts";

const title = (metaId: string, name: string) => ({ metaId, title: name, role: "Lead" });

function rankModule(answer: unknown) {
  const kept: unknown[] = [];
  const rank = evaluateModule("src/lib/harbor-rank.ts", {
    "@/lib/idb-cache": {
      evictLocalPrefix: () => {},
      idbCacheGet: async () => null,
      idbCacheSet: async (_key: string, entry: { data: unknown }) => void kept.push(entry.data),
    },
    "./safe-fetch": {
      safeFetch: async () => ({
        ok: true,
        headers: new Headers({ "content-type": "application/json" }),
        json: async () => structuredClone(answer),
      }),
    },
    "./config/endpoints": { HARBOR_API_BASE: "https://harbor.invalid" },
  });
  return { rank, kept };
}

test("a film the ranking names under two titles stands once with a person", async () => {
  const { rank, kept } = rankModule([
    {
      id: 1,
      rank: 1,
      topTitles: [
        title("tt1", "The Queen"),
        title("tt2", "Prime Suspect 3"),
        title("tt2", "Prime Suspect 2"),
        title("tt3", "Gosford Park"),
        title("tt2", "Prime Suspect"),
      ],
    },
  ]);
  const result = await rank.fetchRankList("harbor", "Acting", null);
  assert.deepEqual(
    result.list[0].topTitles.map((entry: { title: string }) => entry.title),
    ["The Queen", "Prime Suspect 3", "Gosford Park"],
  );
  assert.deepEqual(kept, [result], "what is kept for the next start has no doubles either");
});

test("somebody the ranking names twice stands once, at the better place", async () => {
  for (const source of ["harbor", "contenders"]) {
    const { rank } = rankModule({
      list: [
        { id: 7, rank: 1 },
        { id: 8, rank: 2, topTitles: [] },
        { id: 7, rank: 3 },
      ],
    });
    const result = await rank.fetchRankList(source, "Directing", null);
    assert.deepEqual(
      result.list.map((person: { id: number; rank: number }) => [person.id, person.rank]),
      [
        [7, 1],
        [8, 2],
      ],
    );
  }
});
