# src-tauri/src/music

Native music player: engines and DJ decks on libmpv, Spotify (librespot and the Soloist Connect daemon), connectors, the local library database and the virtual audio cable. The UI is `src/lib/music/` (player orchestration in `player.ts`, decks in `decks.ts`), `src/components/music/`, `src/views/music/` and `src/views/dj/`.

## Where to look

| Area             | Files                                                                                                                                                                      |
| ---------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Module root      | `../music.rs`: every `mod` line, the `music-sidecar` swap and `try_run_connector_worker`. A new file is declared here, or in `engine.rs` if it is part of the engine       |
| Tauri commands   | `commands/` (`playback.rs`, `search.rs`, `collection.rs`, `accounts.rs`, `audio.rs`, `fx.rs`, `scratch.rs`, `cable*.rs`), `catalog_commands.rs`, `../dj_deck.rs`           |
| Engine and decks | `engine.rs` and its `#[path]` children `deck.rs`, `deck_audio.rs`, `deck_events.rs`, `broadcast.rs`, `telemetry.rs`, `spectrum.rs`, `core_setup.rs` (macOS and Linux)      |
| Sidecar build    | `engine_sidecar.rs` (feature `music-sidecar`, the Windows release) drives `src-tauri/music-module/` over a pipe; `m3u.rs` owns that pipe                                   |
| Spotify          | `spotify/` (`auth`, `api`, `player` = librespot or `player_sidecar.rs` under `music-sidecar`, `soloist/` = Connect daemon, `devices`, `library`)                           |
| Connectors       | `connectors/` (`youtube_music/`, `soundcloud/`, `subsonic/`, `plex/`, `jellyfin/`, `local/`), metadata-only `connectors/catalog/`; worker `worker.rs` + `worker_policy.rs` |
| Storage          | `store.rs`, `db/`, `migrations.rs`, `registry.rs`, `connector.rs` (trait)                                                                                                  |
| Virtual cable    | `cable_win/`, `cable_mac/` (CoreAudio device UID `HarborVirtualMic:0`), `commands/cable_linux.rs` + `commands/cable_pulse.rs` / `commands/cable_pipewire.rs`               |

## Events

- Rust emits `music://event` (playback state) and `music://lastfm` (scrobbles); `src/lib/music/player.ts` listens to both. A new state field goes into the event payload, not into a polled command.

## Rules from the code

- libmpv teardown resets FFmpeg's process-wide log callback: drain every owner of the outgoing context before a new one initializes (`deck.rs` `retire_session`). Never initialize a successor while old references remain. This and the `deck_events.rs` rule below cover the in-process engine (macOS and Linux); on Windows mpv runs in `harbor-music-module.exe`.
- The sidecar must never outlive Harbor, including on force-close. Its pipe is single-threaded: one slow command stalls the rest (`m3u.rs`).
- Stop only the Soloist process Harbor launched; a restarted daemon has a new control port, so never reuse the old socket. Its endpoint is only ever `ws://127.0.0.1:<port>`, never an address read from `ws.addr` (`spotify/soloist.rs`).
- Do not hand a URL that failed mid-play back to mpv (`deck_events.rs`). Broadcast and DJ deck B must not double-count listening time (`m3u.rs`).
- Starting a track stops only the engine that owns playback (`state.active_engine()` in `commands/playback.rs`): an inactive librespot connector may hold a remote Spotify Connect target, whose failed pause would block the new track. Spotify playlist writes are never retried automatically (`spotify/api.rs`).
- YouTube Music (`connectors/youtube_music/`): audio extraction tries anonymously first and uses the borrowed browser session only when that fails (`ytdlp.rs`), but not after a rate limit or bot check (`restriction` in `extraction_cooldown.rs`). Await `auth::ensure` before resolving a stream (`mod.rs`), or a cold start has no session to fall back to.
- Connectors can run in a worker: the binary re-enters itself through `music::try_run_connector_worker` (`../lib.rs` → `worker.rs`); `worker_policy.rs` validates the manifest, URLs and header names it accepts.
- Traces carry provider identifiers only, never titles, URLs or user input (`trace.rs`).
- Guards must not span an `.await` in commands; commands need `Send` futures (`spotify/soloist.rs`).

## Features and tests

- `music-sidecar` is what Windows ships: `scripts/build-shipyard-modules.ps1` builds with `--no-default-features` and it, so `music-legacy-metadata` and `music-legacy-spotify-player` are off there. It swaps `engine.rs` (and its children) for `engine_sidecar.rs` and librespot for `player_sidecar.rs`. PR CI (`ci.yml` Native) builds only the defaults, so mirror engine surface changes in `engine_sidecar.rs` and run `cargo check --manifest-path src-tauri/Cargo.toml --no-default-features --features games,plugins,music,music-sidecar` yourself.
- Rust tests are inline `#[cfg(test)]` modules plus `engine_tests.rs`; YouTube Music fixtures are JSON files beside the connector. `spotify/soloist/playback_live.rs` runs only with `HARBOR_SOLOIST_LIVE=1` and a paired Soloist session, so CI never runs it.
- Frontend tests are `tests/music-*.test.{ts,tsx,mjs}`.
