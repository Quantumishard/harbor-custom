import assert from "node:assert/strict";
import test from "node:test";
import { groupBySource } from "../src/components/player/subtitle-menu/utils.ts";
import type { TrackInfo } from "../src/lib/player/bridge";

const track = (id: string, provider?: string) =>
  ({ id, provider, external: !!provider }) as unknown as TrackInfo;

test("subtitle sources keep the order of their best match and merge spelling variants", () => {
  const groups = groupBySource(
    [track("1", "SubDL"), track("2"), track("3", "OpenSubtitles"), track("4", "subdl")],
    (t) => t.provider ?? "Embedded",
  );
  assert.deepEqual(
    groups.map((group) => [group.source, group.tracks.map((t) => t.id)]),
    [
      ["SubDL", ["1", "4"]],
      ["Embedded", ["2"]],
      ["OpenSubtitles", ["3"]],
    ],
  );
});
