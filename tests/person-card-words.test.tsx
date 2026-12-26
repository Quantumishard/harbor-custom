import assert from "node:assert/strict";
import test from "node:test";
import { LANGUAGES } from "../src/lib/i18n/languages.ts";
import { tmdbDepartmentLabelKey } from "../src/lib/providers/tmdb/tmdb-people.ts";
import { evaluateModule, quietImports, withDomPage } from "./helpers/module-dom.ts";

const person = {
  name: "A Name",
  knownForDepartment: "Acting",
  birthday: "1956-07-09",
  placeOfBirth: "Concord, California, USA",
  biography: "",
  cast: [{ title: "A Film", voteCount: 1 }],
  crew: [],
};

test("the small card of a person speaks the language of the app", () =>
  withDomPage(async ({ document, render }) => {
    const { PersonHoverCard } = evaluateModule(
      "src/components/person-hover-card.tsx",
      quietImports({
        "react-dom": { createPortal: (children: React.ReactNode) => children },
        "@/lib/i18n": {
          useT: () => (key: string, values?: Record<string, unknown>) =>
            `<${key.replace(/\{(\w+)\}/g, (_, name) => String(values?.[name]))}>`,
        },
        "@/lib/settings": { useSettings: () => ({ settings: {} }) },
        "@/lib/beside-anchor": { besideAnchor: () => ({}) },
        "@/lib/providers/tmdb/tmdb-people": {
          tmdbPersonCached: () => person,
          tmdbDepartmentLabelKey,
        },
        "@/lib/providers/wikidata": { awardSummary: () => [], useAwards: () => [] },
      }),
    );
    const nothing = () => {};
    const anchor = { left: 0, top: 0, bottom: 10 } as DOMRect;
    await render(
      <PersonHoverCard personId={1} anchor={anchor} onEnter={nothing} onLeave={nothing} />,
    );
    const words = document.body.textContent ?? "";
    for (const said of ["<Acting>", "<Known for>", "<Born 1956>"])
      assert.ok(words.includes(said), `${said} in ${words}`);
  }));

test("what a person does has a word in every language", async () => {
  const jobs = ["Acting", "Art", "Camera", "Costume & Make-Up", "Crew", "Directing", "Editing"];
  jobs.push("Lighting", "Production", "Sound", "Visual Effects", "Writing");
  for (const job of jobs) assert.equal(tmdbDepartmentLabelKey(job), job);
  const missing: string[] = [];
  for (const { code } of LANGUAGES) {
    if (code === "en") continue;
    const { default: words } = await import(`../src/lib/i18n/locales/${code}.ts`);
    for (const key of [...jobs, "Known for", "Born {year}"])
      if (!words[key]) missing.push(`${code}: ${key}`);
  }
  assert.deepEqual(missing, []);
});
