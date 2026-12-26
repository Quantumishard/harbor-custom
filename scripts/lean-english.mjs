import { runnerImport } from "vite";

const TABLE = /\/src\/lib\/i18n\/locales\/en\.ts$/;

/**
 * The entries a lookup needs. A missing phrase already reads as its own key, so one that maps to
 * itself says nothing, unless another key has the same text: finding a key by its text takes the
 * first of them.
 */
export function withoutRepeatedPhrases(table) {
  const uses = new Map();
  for (const text of Object.values(table)) uses.set(text, (uses.get(text) ?? 0) + 1);
  return Object.fromEntries(
    Object.entries(table).filter(([key, text]) => key !== text || uses.get(text) > 1),
  );
}

/** English is part of every start, and most of its table maps a sentence to the same sentence. */
export function leanEnglish() {
  return {
    name: "harbor-lean-english",
    apply: "build",
    enforce: "pre",
    async load(id) {
      if (!TABLE.test(id)) return null;
      const { module } = await runnerImport(id);
      const table = withoutRepeatedPhrases(module.default);
      // One string is quicker for the engine to read than an object literal of this size.
      return `export default JSON.parse(${JSON.stringify(JSON.stringify(table))});`;
    },
  };
}
