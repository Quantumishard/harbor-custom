# tests/ (Node test suite)

Flat `tests/<topic>.test.{ts,tsx,mjs}`, run by `pnpm test` through `scripts/node-test-loader.mjs` (resolves `@/` to `src/`, extensionless imports, image and CSS imports; gives `import.meta.env` `{ MODE: "test", DEV: false, PROD: false }`) and `scripts/node-test-environment.mjs`. The single-file command is in the root `AGENTS.md`.

## Layout

- The glob covers the top level only: a test in a subfolder never runs. `test-file-placement.test.ts` fails on any `*.test.*`/`*.spec.*` file in the repo that the `test` script's globs miss (git-ignored files, dot folders, `node_modules`, `target`, `vendor` and `dist` aside). `tests/helpers/` and `tests/fixtures/` are support folders; `tests/_*.ts` are stubs (`_localstorage-stub.ts`, `_indexeddb-stub.ts`) that install a global only if missing, so import them before the module under test reads `localStorage` or `indexedDB`.
- Name a new file after the family it joins (`player-*`, `cw-*`, `games-*`, `music-*`, `hotkey-*`, `settings-*`, ...).
- Python tests in `tests/` (`test_*.py`) are not part of `pnpm test`: `ci.yml` runs them on every PR. `scripts/test-extensions-module*.py` and `scripts/test-music-module-ipc.py` run in no workflow.

## Harnesses

- `helpers/hook-harness.ts` (`hookHarness(file, exportName, mocks)`, `flushPromises`) runs a hook from source with mocked imports. Others: `mpv-bridge-harness.ts`, `playback-persistence-harness.ts` (`use-resume-autosave`), `subtitle-memory-harness.ts`, `text-sync-harness.ts`, `picker-dom.tsx`, `modern-picker.tsx`, `load-source.ts` (`loadSource(file, imports)` runs a component from source for a real React render), `shader-card.tsx` (the Shaders settings card). Reuse one before writing new mocks.
- These harnesses (and many single tests) evaluate the source with a mock `require` that allows only listed imports. A new import in the module under test fails them with `Unexpected import` or `Unexpected dependency` until the mock gets an entry; `git grep` the module path in `tests/` when adding an import.
- About 150 tests read source files and match text (a marker present or absent). Renaming the matched text fails them with a "did not match" style error; `git grep` the old text in `tests/` before renaming.

## Writing tests

- Run the code: a real import through the loader, or a harness for hooks and modules with awkward imports. Don't add new `readFileSync` + regex checks on TypeScript source.
- Never assert on real elapsed time; files run in parallel. Use `t.mock.timers` or pass a fake `setTimeout`. When the code under test compares a fixture's fixed date with now, pin the clock too (`t.mock.timers.enable({ apis: ["Date"], now: Date.parse("2027-01-01") })`), or the test starts failing once that date passes.
- Never pin UI wording; assert translation keys, roles, props and calls.
- Prove a new test can fail: break the code it covers, see it go red, restore.
- `hotkey-bindings.test.ts` checks every pair of live default bindings, so a new default key must not collide.
