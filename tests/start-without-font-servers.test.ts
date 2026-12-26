import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { JSDOM } from "jsdom";

const HOME = "https://tauri.localhost";
const hostOf = (sheet: HTMLLinkElement) => new URL(sheet.href, HOME).host;
/** The stylesheets that come from a server. */
const sheets = ({ window }: JSDOM) =>
  [...window.document.querySelectorAll<HTMLLinkElement>('link[rel="stylesheet"]')].filter(
    (sheet) => hostOf(sheet) !== new URL(HOME).host,
  );

for (const page of ["index.html", "index-tv.html"]) {
  const html = readFileSync(new URL(`../${page}`, import.meta.url), "utf8");

  test(`${page} does not wait for the servers that have the fonts`, () => {
    // A stylesheet for the screen holds back the first picture and every script, one for paper neither.
    for (const sheet of sheets(new JSDOM(html))) assert.equal(sheet.media, "print");
  });

  test(`${page} asks for the fonts all the same, and takes them when they are there`, () => {
    const started = new JSDOM(html, { runScripts: "dangerously", url: HOME });
    const asked = sheets(started);
    assert.deepEqual(asked.map(hostOf).sort(), ["api.fontshare.com", "fonts.googleapis.com"]);
    for (const sheet of asked) {
      // Safari's engine also waits for a sheet that a script adds, but not for one for paper.
      assert.equal(sheet.media, "print");
      sheet.dispatchEvent(new started.window.Event("load"));
      assert.equal(sheet.media, "all");
    }
    started.window.close();
  });
}
