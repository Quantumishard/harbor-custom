import assert from "node:assert/strict";
import test from "node:test";
import { loadModule, readSource } from "../scripts/benchmark-discover.mjs";

const jsx = (type, props) => ({ type, props });
const Row = () => null;
const { FeedShelf } = loadModule(readSource("src/components/feed-shelf.tsx"), {
  react: {
    createContext: (value) => ({ value, Provider: () => null }),
    useContext: ({ value }) => value,
    useState: (value) => [value, () => {}],
  },
  "react/jsx-runtime": { jsx, jsxs: jsx },
  "@/lib/settings": { useSettings: () => ({ settings: { cardTitleScale: 1 } }) },
  "@/lib/theme-auth": {},
  "@/lib/scene/scene-page": {},
  "@/themes/harbor/spotlight-row": { withSpotlight: (_on, metas, card) => metas.map(card) },
  "./catalog/catalog-faces": { FeedFaces: { value: null } },
  "./catalog/catalog-rows": {},
  "./poster-title": { posterTitleHeight: () => 36 },
  "./pick-card": { PickCard: () => null },
  "./row": { Row, RowSkeletonCard: () => null, usePosterRow: () => ({ shape: "portrait" }) },
});

test("the row's saved place waits for the titles, the loading boxes do not use it up", () => {
  const shelf = { id: "popular", title: "Popular" };
  const loading = FeedShelf({ shelf, items: null, scrollKey: "discover:popular" });
  assert.equal(loading.type, Row);
  assert.equal(loading.props.scrollKey, undefined);
  const loaded = FeedShelf({
    shelf,
    items: [{ id: "tt1", type: "movie", name: "One" }],
    scrollKey: "discover:popular",
  });
  assert.equal(loaded.type, Row);
  assert.equal(loaded.props.scrollKey, "discover:popular");
});
