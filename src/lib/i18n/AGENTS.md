# src/lib/i18n/

All UI text goes through `t()` / `useT()` (`translate.ts`). Sixteen languages: `ar de en es fr hi id it ja ko pl pt ru tr vi zh` (`languages.ts`).

## Layout

- `locales/<lang>.ts` is a barrel that imports and spreads topic files from `locales/<lang>/`. Only English is compiled in; `load-locale.ts` loads the selected language at startup and on a language change (`registerUiCatalog`).
- Lookup order (`resolve` in `translate.ts`): the plural variant `key#one|few|many` when the key has a numeric `{name}` placeholder, then the active catalog, then `en`, then the raw key.
- Keys are mostly the English text itself ("Continuous scrolling"). Dot keys ("settings.harborCursor.scale") also exist and must be defined in `en`, or English users see the raw key.

## Adding strings

- Add each new key to a topic file in every language: create `locales/<lang>/<feature>.ts` in all 16 folders (or append to an existing topic file) and spread it into each `<lang>.ts`. A topic file that no barrel spreads is dead.
- `locales/ui-fallback.ts` holds English copy that has no topic file yet. Only `en.ts` spreads it, first, so any English topic entry for the same key wins; every other language reaches it through the `en` fallback. Never spread it into another language: its English values, including raw-key placeholders such as `"music.connections.streaming": "music.connections.streaming"`, would shadow both `en` and that language's earlier topic files.
- Placeholders must match the English key exactly. Plural variants (`#one`, `#few`, `#many`) are valid only for the languages in `PLURAL_RULES`.
- Write long values on the next line (`"key":\n    "value",`); `vp fmt` applies `quoteProps: "consistent"` to locale files (`.oxfmtrc.json`).

## Checks

- `node scripts/check-i18n.mjs` (add `--list-missing` for gaps) treats every `locales/*.ts` except `*-fallback.ts` as a language and reports orphan topic files, placeholder mismatches, dot keys missing from `en` and plural variants in non-plural languages. CI does not run it.
- `tests/i18n-ui-fallback.test.ts` fails on any dot key whose `ui-fallback.ts` value is the key itself while no `en` topic file defines it.
- `tests/i18n-coverage.test.ts` (in `pnpm test`) scans every `t(` call in `src/` and requires a translation per language, but it counts `ui-fallback.ts` as present for all of them, so passing it does not prove a string is translated.
