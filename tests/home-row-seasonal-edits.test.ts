import assert from "node:assert/strict";
import test from "node:test";
import * as customSources from "../src/lib/custom-sources.ts";
import * as homeCustomization from "../src/lib/home-customization.ts";
import {
  applyHomeRowCustomization,
  leadWithUnplacedRows,
  type HomeRowCustomization,
} from "../src/lib/home-customization.ts";
import type { HomeRow } from "../src/views/home/home-types.ts";
import { hookHarness } from "./helpers/hook-harness.ts";

const row = (key: string): HomeRow => ({
  key,
  type: "movie",
  name: key,
  metas: [],
  page: 1,
  hasMore: false,
});

const saved = (order: string[], hidden: string[] = []): HomeRowCustomization => ({
  order,
  hidden,
  renamed: {},
  numerals: [],
  heroSource: null,
  customSources: [],
});

const december = [row("christmas-picks")];
const homeRows = [row("top10"), row("popular"), ...december, row("new")];

/** Runs Home's row edits as "Customize home" calls them, and returns what each one saves. */
function edits(stored: HomeRowCustomization, leadRows = december) {
  const saves: HomeRowCustomization[] = [];
  const settings = {
    useSettings: () => ({
      settings: { homeRows: stored },
      update: (patch: { homeRows: HomeRowCustomization }) => saves.push(patch.homeRows),
    }),
  };
  const hook = hookHarness("src/views/home/hooks/use-home-row-edits.ts", "useHomeRowEdits", {
    "@/lib/custom-sources": customSources,
    "@/lib/home-customization": homeCustomization,
    "@/lib/settings": settings,
  });
  // The rows as Home lists them: in the order it shows, the seasonal row leading.
  const rows = applyHomeRowCustomization(homeRows, leadWithUnplacedRows(stored, leadRows), true);
  const handlers = hook.render({ leadRows, rows, streamingSpot: "above" });
  return { handlers, saves, shown: rows.map((r) => r.key) };
}

test("hiding a row in December keeps the seasonal row out of the saved order", () => {
  const { handlers, saves, shown } = edits(saved(["popular", "top10", "new"]));
  assert.deepEqual(shown, ["christmas-picks", "popular", "top10", "new"]);

  handlers.handleToggleHidden("top10");

  assert.deepEqual(saves, [saved(["popular", "top10", "new"], ["top10"])]);
});

test("no edit but a move touches the saved order", () => {
  const order = ["popular", "top10", "new"];
  const { handlers, saves } = edits(saved(order));

  handlers.handleRename("popular", "Trending");
  handlers.handleToggleNumerals("popular");
  handlers.handleToggleHero("popular");
  handlers.handleAddListRow("list-1");
  handlers.handleTogglePlaySquare();
  handlers.handleToggleMoreInfo();
  handlers.handleToggleCwTop();
  handlers.handleToggleAddonNames();
  handlers.handleSaveCustomSources([]);
  handlers.handleDeleteCustomSource("source-x");
  handlers.handleEditFolderImages("x", "y", "", "");

  assert.equal(saves.length, 11);
  for (const next of saves) assert.deepEqual(next.order, order);
});

test("moving another row in December saves its place, not the seasonal row's", () => {
  const { handlers, saves } = edits(saved(["popular", "top10", "new"]));

  handlers.handleMove("new", -1);

  assert.deepEqual(saves.at(-1)?.order, ["popular", "new", "top10"]);
  // Shown again, the seasonal row still leads and the move is where the person put it.
  const after = edits(saves.at(-1)!);
  assert.deepEqual(after.shown, ["christmas-picks", "popular", "new", "top10"]);
});

test("a move that reaches the seasonal row places it for good", () => {
  // The row itself moved down.
  const down = edits(saved(["popular", "top10", "new"]));
  down.handlers.handleMove("christmas-picks", 1);
  assert.deepEqual(down.saves.at(-1)?.order, ["popular", "christmas-picks", "top10", "new"]);

  // Another row moved up past it.
  const up = edits(saved(["popular", "top10", "new"]));
  up.handlers.handleMove("popular", -1);
  assert.deepEqual(up.saves.at(-1)?.order, ["popular", "christmas-picks", "top10", "new"]);

  // Placed, the row keeps its place: it no longer leads.
  const after = edits(up.saves.at(-1)!);
  assert.deepEqual(after.shown, ["popular", "christmas-picks", "top10", "new"]);
});

test("a move that goes nowhere saves the stored customization as it is", () => {
  const stored = saved(["popular", "top10", "new"]);
  const { handlers, saves } = edits(stored);

  handlers.handleMove("christmas-picks", -1);

  assert.equal(saves.at(-1), stored);
});

test("without a saved order Home's own order is saved, as before December", () => {
  const { handlers, saves, shown } = edits(saved([]));
  assert.deepEqual(shown, ["top10", "popular", "christmas-picks", "new"]);

  handlers.handleMove("new", -1);

  assert.deepEqual(saves.at(-1)?.order, ["top10", "popular", "new", "christmas-picks"]);
});

test("a row that is not led is saved where Home shows it, as before", () => {
  const { handlers, saves } = edits(saved(["popular", "top10", "new"]), []);

  handlers.handleMove("new", -1);

  assert.deepEqual(saves.at(-1)?.order, ["popular", "new", "top10", "christmas-picks"]);
});
