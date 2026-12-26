# src/ (React + TypeScript)

Folder notes: `lib/i18n/`, `views/settings/`, `views/big-picture/`, `views/player/`.

## Views and layers

- Screens are pushed on the view stack (`lib/view.tsx`). `App.tsx` keeps visited screens mounted: `layerProps` hides an inactive layer with `hidden`, `inert` and `data-layer-inactive`; `parkLayerProps` keeps Home and Discover rendered but invisible. Mount a new top-level view through one of them, or it loses its state on every navigation.
- Code that measures, scrolls or moves focus must skip `[data-layer-inactive]`, `[hidden]` and `[inert]` (see `lib/keyboard-navigation.ts`), since parked layers stay in the DOM.
- A change of page is never black: `lib/page-handover.ts` keeps the page one leaves over the new one (`data-page-leaving`, `data-page-removed` when React took it away) until that has drawn something, at most 1.2 s. It is off on TV builds and where the player, the picker, Big Picture or a full-screen channel is in front.
- Secondary windows (PiP, video PiP, modal overlay, HDR overlay, DJ deck, captions) boot from `main.tsx` and talk to the main window through events, never shared state.

## Network

- Outbound HTTP goes through `safeFetch` (`lib/safe-fetch.ts`): in Tauri it uses the native `harbor_fetch`; in a browser it rewrites listed hosts to `/api-proxy/<host>/...`. A new third-party host goes into `PROXY_HOSTS` there and into the dev proxy list in `vite.config.ts` (a separate, hard-coded list).
- Harbor's own services default to `harborcommunity.site` (`lib/config/endpoints.ts`), each overridable with a `VITE_HARBOR_*_BASE` variable.

## Storage

- Settings: `lib/settings/` (types, defaults, `load.ts` sanitizers and migrations, per-profile blobs in `profile-store.ts`).
- Account sync (`lib/profile-sync/` engine, `lib/settings-sync/` settings, `lib/layout-sync/` lists, `lib/devices/account-pairing.ts` pairing): every key of `Settings` needs an entry in `settings-sync/scopes.ts`. `shared` is one value for all devices, `platform` one each for computers, phones and TVs, `device` stays here (folders, hardware, free-form URLs, custom code), `key` follows Sync API keys, `paid` uses only the opt-in encrypted account store, and `secret` is never sent. Add a `platform` setting to its page in `views/settings/page-settings.ts` too, which is what "Apply to all devices" sends. `tests/account-sync-devices.test.ts` runs several simulated devices; `HARBOR_SYNC_ROUTER` points it at the real server's `sync-v1.js`. The README Privacy section lists what is sent.
- `lib/account/secret-sync.ts` shares Stremio, Trakt, AniList, MyAnimeList and Simkl sessions by default. The server can decrypt those sessions and opt-in paid keys to deliver them to other devices. Keep them out of ordinary sync, backups and diagnostics. `tests/account-secrets.test.ts` also runs against the hosted identity router when `HARBOR_SECRET_ROUTER` points to its identity.js.
- Secrets go through `lib/secret-store.ts` (Rust `secrets.json`), never localStorage alone.
- The Stremio session lives in localStorage as `harbor.auth.<profile>` because many modules read it synchronously. Write or remove it only through `writeStremioSession` (`lib/stremio-session.ts`), which mirrors it into `secrets.json`; `restoreStremioSessions` copies it back at boot after the WebView data is wiped.
- What was watched in a profile belongs to the Stremio account that was signed in there. `lib/stremio-watched-accounts.ts` puts it aside when that account leaves and brings it back with it, so a new per-profile store of watched things needs a row in its `WATCHED` table.
- User data that must survive a cleared WebView is mirrored to `user-data.json` by `lib/durable-store.ts`: add the key's prefix to `DURABLE_PREFIXES` and write through `durableSetItem` (or call `syncDurableStore` after a bulk change). Caches and view toggles stay in localStorage only.

## Input and focus

- The shell's focus engine is `lib/keyboard-navigation.ts`, driven by `data-tv-*` attributes (`data-tv-nav-zone`, `data-tv-nav-cell`, `data-tv-text-field`, `data-tv-skip`). Mark new layouts with them instead of custom key handlers.
- Activation keys are Enter, remote Select and Space (`CENTER_KEYCODES`). Search-like fields take focus only and start editing on activation (`isSearchLikeField`). Back and Escape are always swallowed so the OS never closes the app.
- Match elements by type, role or `inputmode`, never by translated label text.
- Shortcuts are `HOTKEYS` rows (`lib/hotkeys.ts`); see `views/player/AGENTS.md`.

## Text

- All UI text goes through `t()` / `useT()`; see `lib/i18n/AGENTS.md`.

## Themes

- On the phone layout a theme (`theme.css`/`html`/`js`) brings only its paint: `src/lib/theme-phone.ts` keeps colours, fonts, borders, shadows and page backdrops and drops sizes, positions, markup and scripts. A rule, script or markup that names `data-harbor-phone-layout` is meant for the phone and is kept whole. Big Picture uses a theme's colours and fonts only.
