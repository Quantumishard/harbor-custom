# harbor-core/ (Rust stream engine)

Pure Rust parse, trust, score and rank, built as `cdylib` + `rlib`. `src-tauri` links the `rlib`; nothing in the app loads the WASM build.

## What runs in the app

- Desktop calls one command, `streams_run_pipeline` (`src-tauri/src/streams.rs`): `trust::apply_trust`, `scoring::compute_corpus_stats`, `score_stream`, `rank_and_pick`, on streams the TypeScript `parseStream` already parsed.
- `src/lib/streams/pipeline.ts` (`runCorePipeline`) falls back to the TypeScript trust and scoring outside Tauri or on any invoke error.
- `parser.rs` does not run in the app: no Tauri command exposes it; the wasm exports in `src/lib.rs` are unused (CI still builds them). A parser fix goes in `src/lib/streams/parser/` first.
- The TypeScript twins live in `src/lib/streams/` (`trust.ts`, `scoring/`). No fixture is shared between the two, so a trust or scoring change in one must be ported to the other by hand, or desktop and browser rank differently.

## Checks

- CI (`.github/workflows/harbor-core.yml`, on changes under `harbor-core/`) runs on Linux, macOS and Windows inside `harbor-core/`: `cargo check --all-targets`, `cargo test --all-targets`, `cargo clippy --all-targets -- -D warnings`, plus `cargo check --target wasm32-unknown-unknown` and `wasm-pack build --target bundler`. Any clippy warning fails it.
- CI never runs `cargo fmt`; don't reformat files inside a feature diff.
