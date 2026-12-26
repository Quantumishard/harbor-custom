import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { packAwards } from "../scripts/webos-awards.mjs";
import {
  bundledAwardsForTitle,
  bundledAwardsForPerson,
  readAwardHistory,
  readAwardTotals,
  setBundledAwards,
} from "../src/lib/awards-history.ts";

test("award totals count visible winners without unpacking histories on Discover", () => {
  const entries = [
    { year: 1980, title: "Nominee", won: false, recipients: [] },
    { year: 1990, title: null, recipients: ["Artist"] },
    { year: 1991, title: "Winner", recipients: [] },
    { year: 2000, title: "", recipients: ["Hidden"] },
  ];
  const raw = { oscar: { a: { entries }, b: { entries: entries.slice(1, 2) } } };
  const packed = packAwards(raw);
  for (const cat of Object.values(packed.table.oscar)) {
    Object.defineProperty(cat, "rows", {
      get() {
        return assert.fail("decoded award history");
      },
    });
  }
  for (const table of [{}, raw, packed]) {
    setBundledAwards(table);
    assert.deepEqual(readAwardTotals("bafta", [{ key: "a" }]), { wins: 0, first: 0, last: 0 });
    if (table === raw || table === packed) {
      assert.deepEqual(readAwardTotals("oscar", [{ key: "a" }]), {
        wins: 2,
        first: 1990,
        last: 1991,
      });
      assert.deepEqual(readAwardTotals("oscar", [{ key: "b" }, { key: "a" }]), {
        wins: 3,
        first: 1990,
        last: 1991,
      });
    }
  }
  setBundledAwards({});
});

test("the webOS award indexes return the same credits, nominations and categories as the shipped table", () => {
  const table = JSON.parse(
    readFileSync(new URL("../src/data/awards.json", import.meta.url), "utf8"),
  );
  const packed = JSON.parse(JSON.stringify(packAwards(table)));
  setBundledAwards(table, true);
  const titles = new Map();
  const people = new Map();
  const history = new Map();
  for (const [type, group] of Object.entries(table)) {
    history.set(
      type,
      readAwardHistory(
        type,
        Object.keys(group).map((key) => ({ key })),
      ),
    );
    for (const cat of Object.values(group))
      for (const e of cat.entries) {
        if (e.title && !titles.has(e.title)) titles.set(e.title, bundledAwardsForTitle(e.title));
        for (const name of e.recipients)
          if (!people.has(name)) people.set(name, bundledAwardsForPerson(name));
      }
  }
  setBundledAwards(packed, true);
  for (const [title, entries] of titles) assert.deepEqual(bundledAwardsForTitle(title), entries);
  for (const [name, entries] of people) assert.deepEqual(bundledAwardsForPerson(name), entries);
  for (const [type, entries] of history)
    assert.deepEqual(
      readAwardHistory(
        type,
        Object.keys(table[type]).map((key) => ({ key })),
      ),
      entries,
    );
  assert.deepEqual(bundledAwardsForTitle("constructor"), []);
  setBundledAwards({});
  assert.deepEqual(bundledAwardsForTitle(titles.keys().next().value), []);
});
