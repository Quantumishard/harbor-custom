import assert from "node:assert/strict";
import test from "node:test";
import { evaluateModule } from "./helpers/module-dom.ts";
import { LATER, flaky } from "./helpers/flaky-service.ts";

const film = { movies: [{ movie: { title: "Film", ids: { imdb: "tt1" } } }] };
const LISTS = [
  ["watchlist", "src/lib/simkl/watchlist.ts", "fetchWatchlist"],
  ["history", "src/lib/simkl/history.ts", "fetchWatchedHistory"],
] as const;

for (const [name, file, read] of LISTS) {
  const setUp = (t: any, ...answers: unknown[]) => {
    t.mock.timers.enable({ apis: ["Date"], now: 1_000 });
    const simkl = flaky(...answers);
    const state = { marker: "monday", session: { username: "a" } };
    const told: (() => void)[] = [];
    const changeTo = (username: string) => {
      state.session = { username };
      for (const tell of told) tell();
    };
    const module = evaluateModule(file, {
      "./activities/gate": { currentActivitiesAll: async () => state.marker },
      "./client": { simklRequest: simkl.fetch },
      "./ids": {},
      "./list-status": {},
      "./session": {
        getSession: () => state.session,
        subscribeSession: (tell: () => void) => void told.push(tell),
      },
      "@/lib/active-profile-id": {},
      "@/lib/tracker-resolve": {},
    });
    return { list: module[read] as () => Promise<unknown[]>, simkl, state, changeTo };
  };

  test(`a Simkl ${name} that did not come is not an empty one until something changes`, async (t) => {
    const { list, simkl } = setUp(t, new Error("offline"), film);
    await assert.rejects(list());
    await assert.rejects(list());
    assert.equal(simkl.asked.length, 1, "not again at once");
    t.mock.timers.tick(LATER);
    assert.equal((await list()).length, 1);
    t.mock.timers.tick(LATER);
    await list();
    assert.equal(simkl.asked.length, 2, "nothing changed, so not again");
  });

  test(`the last Simkl ${name} stays when a new one does not come`, async (t) => {
    const { list, state } = setUp(t, film, new Error("offline"), { movies: [] });
    assert.equal((await list()).length, 1);
    state.marker = "tuesday";
    assert.equal((await list()).length, 1);
    t.mock.timers.tick(LATER);
    assert.equal((await list()).length, 0, "and the new one counts once it is there");
  });

  test(`another account never gets the Simkl ${name} of the one before`, async (t) => {
    const { list, changeTo } = setUp(t, film, new Error("offline"), { movies: [] });
    assert.equal((await list()).length, 1);
    changeTo("b");
    await assert.rejects(list(), "no answer is not the other one's list");
    t.mock.timers.tick(LATER);
    assert.equal((await list()).length, 0);
  });

  test(`a Simkl ${name} still on its way when the account changes reaches nobody`, async (t) => {
    let cancel = (_error: Error) => {};
    const late = () => new Promise((_, fail) => (cancel = fail));
    const { list, state, changeTo } = setUp(t, film, late, { movies: [] });
    await list();
    state.marker = "tuesday";
    const old = list();
    await new Promise(setImmediate);
    changeTo("b");
    // What the client does with a request of the account before.
    cancel(new Error("cancelled after account change"));
    await assert.rejects(old);
    assert.equal((await list()).length, 0, "the new account asks for its own");
  });
}
