import assert from "node:assert/strict";
import test from "node:test";
import { LANGUAGES } from "@/lib/i18n/languages";
import { SHADER_CATALOG, type ShaderContent } from "@/lib/player/shader-catalog";
import { appliesLabel, CONTENT_LABEL } from "@/views/settings/shaders-panel/stage-labels";
import { renderShaderCard } from "./helpers/shader-card";

const LANGS = LANGUAGES.map(({ code }) => code).filter((code) => code !== "en");

// Every state a card has texts for: not downloaded, each of its choices switched on, and locked
// by a setting it cannot run beside.
function states(id: string): Array<Record<string, unknown>> {
  const entry = SHADER_CATALOG.find((candidate) => candidate.id === id)!;
  const on = (variant?: string) => ({ enabled: true, dir: `C:/shaders/${id}`, variant });
  return [
    {},
    ...(entry.variants ?? [undefined]).map((variant) => ({
      playerShaders: { [id]: on(variant?.id) },
    })),
    { playerShaders: { [id]: on() }, playerHdrToSdr: true, playerRtxHdr: true },
  ];
}

test("every language says everything a shader card says", async () => {
  const asked = new Set<string>();
  for (const { id } of SHADER_CATALOG) {
    for (const settings of states(id)) {
      for (const text of (await renderShaderCard(id, { settings })).asked) asked.add(text);
    }
  }
  assert.ok(asked.size > SHADER_CATALOG.length, "the cards were rendered");
  for (const lang of LANGS) {
    const catalog = (await import(`@/lib/i18n/locales/${lang}`)).default as Record<string, string>;
    assert.deepEqual(
      [...asked].filter((text) => catalog[text] === undefined),
      [],
      `${lang} has no words for these, so the card shows them in English`,
    );
  }
});

// No shader is for live action alone yet, so no card shows that line today.
test("every language says who a shader applies to, for each kind of video", async () => {
  const texts = (Object.keys(CONTENT_LABEL) as ShaderContent[]).flatMap((content) => [
    CONTENT_LABEL[content],
    appliesLabel(content),
  ]);
  assert.equal(new Set(texts).size, texts.length);
  for (const lang of LANGS) {
    const catalog = (await import(`@/lib/i18n/locales/${lang}`)).default as Record<string, string>;
    for (const text of texts) assert.ok(catalog[text]?.trim(), `${lang}: ${text}`);
  }
});
