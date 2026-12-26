# src/views/settings/

`settings.tsx` (one level up) is the page; `nav.tsx` holds the rail and the search registry; `groups.ts` holds `TOP_GROUPS`, the categories and the `SectionId`s each one lists. Panels live in `*-panel/` folders or flat `*-panel.tsx` files.

## Making a setting findable

- Every row the search should find is an entry in `SETTINGS_OPTIONS` (`nav.tsx`): `label`, `section`, `tab`, `anchorTitle`, `keywords`. `section` must be a `SectionId` listed in `groups.ts`. `anchorTitle` must match the group title the row sits under, so a search hit scrolls to it.
- Keep every field a string literal and `keywords` a literal array: `scripts/settings-search-entries.mjs` reads the array from the TypeScript AST and throws on anything computed.
- After changing rows or keywords run `pnpm check:search` (natural-language queries must find their expected top result and match at most 25 rows) and `pnpm check:settings`. CI runs neither.

## Settings values

- A new setting needs a field in `src/lib/settings/types.ts`, a default in `defaults.ts` and a sanitizer in `load.ts`, which also migrates renamed fields. Old profiles load through `load.ts`, so a missing field must read as its default.
- Secrets (API keys, tokens) go through `src/lib/secret-store.ts`, not the settings blob.
- New UI strings follow `src/lib/i18n/AGENTS.md`.

## Player layout editor

- `player-layout-panel/` is the player bar editor. `use-layout-editor.ts` holds the editing logic. Both Settings (`index.tsx`) and the in-player editor (`in-player-editor.tsx`) render the same `EditorOverlay`; keep one editor.
- Layouts are stored per profile in `src/lib/player-chrome.ts`. Every write calls `notifyPlayerChromeChanged`, or the open player keeps the old layout.
