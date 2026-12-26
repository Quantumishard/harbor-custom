import assert from "node:assert/strict";
import test from "node:test";
import * as React from "react";
import { evaluateModule, withDomPage } from "./helpers/module-dom.ts";
import { LANGUAGES } from "../src/lib/i18n/languages.ts";
import { pluralForm } from "../src/lib/i18n/translate.ts";

const h = React.createElement;
const nothing = new Proxy({}, { get: (_, key) => (key === "__esModule" ? true : () => null) });
const asked = new Map();
/** Marks what went through the translation, so a word that did not is told apart. */
const t = (key, vars = {}) => {
  asked.set(key, vars);
  return `‹${key.replace(/\{(\w+)\}/g, (_, name) => vars[name])}›`;
};
/** The module's own code, with every import that is not listed drawing nothing. */
const load = (file, mocks) =>
  evaluateModule(
    file,
    new Proxy(
      { "@/lib/i18n": { t, useT: () => t }, ...mocks },
      { has: () => true, get: (own, key) => own[key] ?? nothing },
    ),
  );

/** Every text a person can read or hear, less what went through the translation. */
function untranslated(document) {
  const rest = [];
  const add = (text) => {
    const left = (text ?? "").replace(/‹[^›]*›/g, "").trim();
    if (left) rest.push(left);
  };
  const walker = document.createTreeWalker(document.getElementById("root"), 4);
  while (walker.nextNode()) add(walker.currentNode.nodeValue);
  for (const el of document.querySelectorAll("[title], [aria-label], [placeholder]"))
    for (const name of ["title", "aria-label", "placeholder"]) add(el.getAttribute(name));
  return rest;
}

/** Every sentence asked for so far has its words, and its counted forms, in every language. */
async function assertEveryLanguage() {
  for (const { code } of LANGUAGES) {
    if (code === "en") continue;
    const { default: words } = await import(`../src/lib/i18n/locales/${code}.ts`);
    for (const [key, vars] of asked) {
      assert.ok(words[key], `${code}: ${key}`);
      if (typeof vars.n !== "number") continue;
      for (const n of [1, 3]) {
        const form = pluralForm(code, n);
        if (form && form !== "many") assert.ok(words[`${key}#${form}`], `${code}: ${key}#${form}`);
      }
    }
  }
}

test("the window for a missing source is translated as a whole, with a real list", async () => {
  asked.clear();
  const { NoSourcesConfiguredModal } = load("src/views/play-picker/no-sources-modal.tsx", {
    "@/lib/view": { useView: () => ({ goBack() {}, setView() {}, openSettings() {} }) },
  });
  await withDomPage(async (page) => {
    await page.render(h(NoSourcesConfiguredModal, { meta: { name: "Dune" } }));
    assert.deepEqual(untranslated(page.document), ["Harbor"]);
    assert.match(page.document.body.textContent, /Dune/);
    const items = [...page.document.querySelectorAll("li")];
    assert.equal(items.length, 2);
    for (const item of items) assert.doesNotMatch(item.textContent, /^‹?[·•・]/);
    assert.match(items[0].parentElement.className, /list-disc/);
  });
  await assertEveryLanguage();
});

const CLOUD = [
  {
    kind: "torrents",
    id: 1,
    name: "Dune",
    files: [
      { id: 1, name: "a.mkv", size: 0 },
      { id: 2, name: "b.mkv", size: 0 },
    ],
  },
  { kind: "usenet", id: 2, name: "Alien", files: [{ id: 3, name: "c.mkv", size: 0 }] },
  { kind: "webdl", id: 3, name: "Heat", files: [] },
];
const torbox = (tbKey, answer) =>
  load("src/views/library/torbox-tab.tsx", {
    "@/lib/settings": { useSettings: () => ({ settings: { tbKey } }) },
    "@/lib/view": { useView: () => ({ openPlayer() {}, openSettings() {} }) },
    "@/lib/media-file": { isPlayableVideoPath: () => true },
    "@/lib/debrid/torbox-cloud": {
      listTorboxCloud: () => answer,
      torboxCloudLink: () => Promise.reject("offline"),
    },
  }).TorboxTab;

test("the TorBox list is translated in each of its states", async () => {
  asked.clear();
  const see = async (tbKey, answer, names, then) =>
    withDomPage(async (page) => {
      await page.render(h(torbox(tbKey, answer)));
      await then?.(page);
      const rest = untranslated(page.document).filter((text) => !names.includes(text));
      assert.deepEqual(rest, []);
    });
  await see("", null, []);
  await see("key", new Promise(() => {}), []);
  await see("key", Promise.resolve([]), []);
  await see("key", Promise.reject("offline"), []);
  await see("key", Promise.resolve(CLOUD), ["Dune", "Alien", "Heat", "·"]);
  await see("key", Promise.resolve(CLOUD), ["Dune", "a.mkv", "b.mkv"], async (page) => {
    const row = [...page.document.querySelectorAll("button")].find((b) =>
      b.textContent.includes("Dune"),
    );
    await page.act(() => row.click());
    assert.match(page.document.querySelector("section p").textContent, /2/);
  });
  await see("key", Promise.resolve(CLOUD), ["Dune", "Alien", "Heat", "·"], async (page) => {
    const row = [...page.document.querySelectorAll("button")].find((b) =>
      b.textContent.includes("Alien"),
    );
    await page.act(() => row.click());
    assert.ok(page.document.querySelector('[role="alert"]'));
  });
  await assertEveryLanguage();
});

test("how a media server plays a title is said in the language of the app", async () => {
  asked.clear();
  const connection = { id: "c", provider: "plex", name: "Home" };
  const item = { id: "i", versions: [], identity: {} };
  const mocks = {
    "@/lib/i18n": { t },
    "./sync": {},
    "./connections": {},
    "./index-store": {},
    "./playback-policy": {},
  };
  const { mediaServerPlayerSrc } = evaluateModule("src/lib/media-server/playback.ts", mocks);
  for (const direct of [true, false]) {
    const { subtitle } = mediaServerPlayerSrc({
      meta: { name: "Dune" },
      connection,
      item,
      playback: { url: "http://x", direct },
    });
    assert.match(subtitle, /^Plex · Home · ‹.+›$/);
  }
  assert.equal(asked.size, 2);
  await assertEveryLanguage();
});
