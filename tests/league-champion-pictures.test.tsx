import assert from "node:assert/strict";
import test from "node:test";
import { evaluateModule, quietImports, withDomPage } from "./helpers/module-dom.ts";

const group = { ids: [1, 2], wins: 1, games: 2 };
const build = {
  core: group,
  start: group,
  boots: group,
  spells: group,
  runes: group,
  skillMax: [],
  skillOrder: [],
  videos: [],
  weak: [{ id: 7, name: "Annie", games: 3, winRate: 0.4 }],
  strong: [],
};
const champion = { id: 1, key: "Ahri", name: "Ahri", portrait: "a", splash: "s", tags: [] };

test("a champion's page keeps its pictures when a further part of it arrives", async () => {
  const arrived: Record<string, unknown> = { build };
  const { LeagueChampionView } = evaluateModule(
    "src/views/games/game-league-champion.tsx",
    quietImports({
      "@/lib/i18n": { useT: () => (key: string) => key },
      "@/lib/games/league-data": {
        DRAGON: "",
        LEAGUE_ROLES: [],
        roleIcon: () => "",
        leagueDisplayPatch: () => "",
      },
      "@/components/hover-tooltip": { HoverTooltip: ({ children }: any) => children },
      "./game-art": { GameArt: ({ src }: { src: string }) => <img src={src || "none"} /> },
      "./use-league-feed": {
        useLeagueFeed: (key: string) => ({
          data: arrived[key.split(":")[0]] ?? null,
          busy: false,
          failed: false,
        }),
      },
    }),
  );
  await withDomPage(async ({ document, render }) => {
    const page = () => (
      <LeagueChampionView
        champion={champion}
        champions={[champion, { ...champion, id: 7, portrait: "annie" }]}
        patch="1"
        language="en"
        active
        role="mid"
        setRole={() => {}}
        save={() => {}}
        choose={() => {}}
      />
    );
    await render(page());
    const pictures = () => [
      ...document.querySelectorAll(".league-build-icons img, .league-counters img"),
    ];
    const before = pictures();
    assert.equal(before.length, 11);
    arrived.items = { 1: { name: "Boots", image: "boots.png" } };
    await render(page());
    assert.ok(
      pictures().every((picture, i) => picture === before[i]),
      "the same pictures as before",
    );
    assert.match(before[0].getAttribute("src")!, /boots/, "the new part is on the page");
  });
});
