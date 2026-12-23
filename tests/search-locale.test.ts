import assert from "node:assert/strict";
import test from "node:test";
import { searchLocale } from "../src/lib/search-locale.ts";
import { countryCodes } from "../src/lib/providers/country-qid.ts";

test("the search bar resolves countries and languages beyond Discover", () => {
  assert.deepEqual(searchLocale("  iCELand  "), {
    kind: "country",
    iso: "IS",
    name: "Iceland",
    mediaType: "movie",
    label: "Movies from Iceland",
  });
  assert.deepEqual(searchLocale("Icelandic"), {
    kind: "language",
    iso: "is",
    name: "Icelandic",
    mediaType: "tv",
    label: "Movies and series in Icelandic",
  });
  assert.equal(searchLocale("shows from Iceland")?.label, "Series from Iceland");
  assert.equal(searchLocale("movies from Bhutan")?.iso, "BT");
  assert.equal(searchLocale("French movies")?.iso, "fr");
  assert.equal(searchLocale("series in Finnish")?.iso, "fi");
  assert.equal(searchLocale("UK")?.label, "Movies from the United Kingdom");
  assert.equal(searchLocale("USA")?.label, "Movies from the United States");
});

test("native names, accents and explicit ISO codes resolve to Harbor filter IDs", () => {
  for (const [query, iso] of Object.entries({
    日本語: "ja",
    한국어: "ko",
    Français: "fr",
    Francais: "fr",
    Português: "pt",
    Español: "es",
    Türkiye: "TR",
    Turkey: "TR",
    "South   Korea": "KR",
    "language:uk": "uk",
    "country:in": "IN",
    "language:IT": "it",
    Akan: "ak",
    Twi: "tw",
    Indonesia: "ID",
    Indonesian: "id",
    Russia: "RU",
    USSR: "SU",
    Serbia: "RS",
    Yugoslavia: "YU",
  }))
    assert.equal(searchLocale(query)?.iso, iso, query);
});

test("country names round-trip without historical or native-language collisions", () => {
  let count = 0;
  for (const iso of countryCodes) {
    const match = searchLocale("country:" + iso);
    if (!match) continue;
    count++;
    assert.equal(searchLocale(match.name)?.iso, iso, match.name);
  }
  assert.ok(count >= 249);
});

test("ordinary titles, genres, years and unrelated phrases have no locale shortcut", () => {
  for (const q of [
    "",
    "It",
    "Us",
    "Up",
    "In",
    "1997",
    "Horror",
    "Lost in Translation",
    "Paris, Texas",
    "The French Connection",
    "language:Japan",
    "country:Japanese",
    "movies from German",
    "https://example.org/is",
  ]) {
    assert.equal(searchLocale(q), null, q);
  }
});
