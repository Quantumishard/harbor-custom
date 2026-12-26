import assert from "node:assert/strict";
import test, { type TestContext } from "node:test";
import type { MetaFilter } from "@/lib/view";
import { act } from "./helpers/picker-dom.tsx";
import { wholePage } from "./helpers/whole-page.tsx";
import { settle } from "./helpers/window-keys.tsx";

/** The lists that were asked for. The cards ask for more, each in its own time. */
let asked: string[] = [];
globalThis.fetch = async (address) => {
  const url = String(address);
  if (!url.includes("/discover/")) return Response.json({ results: [], cast: [], crew: [] });
  asked.push(url);
  const page = Number(/[?&]page=(\d+)/.exec(url)?.[1] ?? 1);
  return Response.json({
    results: Array.from({ length: 20 }, (_, at) => ({
      id: page * 100 + at,
      title: `Film ${page * 100 + at}`,
      name: `Film ${page * 100 + at}`,
      poster_path: `/${page * 100 + at}.jpg`,
    })),
  });
};
Object.assign(globalThis, { __APP_VERSION__: "0.0.0", self: window, Image: class {} });
const { createRoot } = await import("react-dom/client");
const { inApp } = await import("./helpers/in-app.tsx");
const { FilterView } = await import("@/views/filter");

const genre = (id: number, name: string): MetaFilter => ({
  kind: "genre",
  id,
  name,
  mediaType: "movie",
});
/** The rows of the page that show titles, and how many still show loading boxes. */
const rows = () => {
  const all = [...document.querySelectorAll("main [data-row-near]")];
  const full = all.filter((row) => /Film \d/.test(row.innerHTML)).length;
  return { full, loading: all.length - full };
};

async function open(t: TestContext) {
  localStorage.clear();
  for (const place of ["harbor.settings", "harbor.settings.shared"])
    localStorage.setItem(place, JSON.stringify({ tmdbKey: "made-up-key" }));
  const root = createRoot(document.getElementById("root")!);
  t.after(() => act(() => root.unmount()));
  const draw = async (filter: MetaFilter) => {
    await act(() => root.render(inApp(wholePage(<FilterView filter={filter} />))));
    await settle(2_000);
  };
  return draw;
}

test("a genre that is clicked again while it is open keeps its rows", async (t) => {
  const draw = await open(t);
  await draw(genre(878, "Sci-Fi"));
  const before = rows();
  assert.equal(before.full > 1, true);
  assert.equal(before.loading, 0);
  asked = [];
  await draw(genre(878, "Sci-Fi"));
  assert.deepEqual(rows(), before);
  assert.deepEqual(asked, []);
});

test("another genre in its place loads its own rows", async (t) => {
  const draw = await open(t);
  await draw(genre(878, "Sci-Fi"));
  asked = [];
  await draw(genre(27, "Horror"));
  assert.equal(rows().full > 1, true);
  assert.equal(rows().loading, 0);
  assert.equal(
    asked.some((url) => /with_genres=27\b/.test(url)),
    true,
  );
});
