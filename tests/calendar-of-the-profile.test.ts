import assert from "node:assert/strict";
import test from "node:test";
import { hookHarness } from "./helpers/hook-harness.ts";
import { turns } from "./helpers/flaky-service.ts";

const settings = { tmdbKey: "", region: "SE", customCalendar: {} };
const args = {
  authKey: "one account for both",
  traktConnected: true,
  simklConnected: true,
  settings,
  year: 2026,
  month: 9,
  animeDub: false,
};

/**
 * The open calendar page, asked for what stands on it as one profile with one source. The accounts
 * of Trakt and Simkl belong to everybody on this PC.
 */
function calendar(t: any) {
  let profile = "";
  const asked: string[] = [];
  const month = (source: string) => async () => {
    asked.push(source);
    return [{ id: source === "library" ? `${source} of ${profile}` : source }];
  };
  const mocks = {
    "@/lib/calendar-core": {},
    "@/lib/platform": { isTvBuild: () => false },
    "@/lib/i18n": { t: (text: string) => text },
    "@/lib/calendar-library": { fetchLibraryCalendar: month("library") },
    "@/lib/calendar-sources": {
      fetchSimklCalendar: month("simkl"),
      fetchTraktCalendar: month("trakt"),
    },
  };
  const page = { setTimeout: () => 0, clearTimeout: () => {} };
  const h = hookHarness("src/views/calendar/use-calendar-data.ts", "useCalendarData", mocks, {
    window: page,
  });
  t.after(h.unmount);
  const look = (profileId: string, source: string) => {
    profile = profileId;
    h.render({ ...args, source, profileId });
    const { items, loading } = h.render({ ...args, source, profileId });
    return { ids: items.map((item: { id: string }) => item.id), loading };
  };
  return { look, asked };
}

test("an open calendar of the library goes along to the next profile", async (t) => {
  const { look } = calendar(t);
  look("anna", "library");
  await turns();
  assert.deepEqual(look("anna", "library"), { ids: ["library of anna"], loading: false });
  assert.deepEqual(look("ben", "library"), { ids: [], loading: true });
  await turns();
  assert.deepEqual(look("ben", "library"), { ids: ["library of ben"], loading: false });
});

for (const source of ["simkl", "trakt"])
  test(`the calendar of an account that all share stands still (${source})`, async (t) => {
    const { look, asked } = calendar(t);
    look("anna", source);
    await turns();
    assert.deepEqual(look("ben", source), { ids: [source], loading: false });
    await turns();
    assert.deepEqual(asked, [source]);
  });

test("a calendar with another source does not begin with the things of the last one", async (t) => {
  const { look } = calendar(t);
  look("anna", "simkl");
  await turns();
  assert.deepEqual(look("anna", "trakt"), { ids: [], loading: true });
  await turns();
  assert.deepEqual(look("anna", "trakt"), { ids: ["trakt"], loading: false });
});
