# src/views/player/ (with src/views/player.tsx and src/components/player/)

`player.tsx` orchestrates about 90 hooks from `player/hooks/`; behavior lives in the hooks. The transport (bars, buttons, menus, seek bar) is `src/components/player/transport/`.

## Where things go

- New playback behavior goes in a hook under `player/hooks/`, not in `player.tsx`.
- mpv is the source of truth: the bridge (`src/lib/player/mpv.ts`) turns `mpv://event` into state; runtime options are pushed with `mpv_set_property`. Options the user set in Settings > mpv > Advanced win: runtime passes skip every key in `mpvExtraOptionKeys(settings.mpvExtraOptions)` (`src/lib/player/mpv-tuning.ts`, used by `setHdrToSdr` and `sub-style.ts`).
- Leaving for another title uses the same teardown as exiting the player (comment in `player.tsx`).
- The stream switcher opens in place; it never navigates to the full picker (`use-stream-switcher.ts`).

## Controls and layout

- Each bar control renders through `renderControl` (`transport/control-renderer.tsx`). Hidden extra controls (`isExtraControl`) render through `ExtraControl`; custom icons replace a control except back, play/pause, the seek buttons and download.
- The bar layout is per profile in `src/lib/player-chrome.ts` (`readPlayerChromeConfig`, `writePlayerChromeConfig`). `use-chrome-config.ts` reloads on `PLAYER_CHROME_CHANGED_EVENT`, so every writer calls `notifyPlayerChromeChanged`. The editor is `src/views/settings/player-layout-panel/` (see its notes).
- Feedback after a hotkey is the action card, `src/components/player/action-indicator.tsx`.

## Hotkeys

- Every shortcut is a row in `HOTKEYS` (`src/lib/hotkeys.ts`, scopes Player, Global and Manga); resolve keys with `effectiveBinding`, never a raw `e.key` check. A user override always wins. A default is dropped when the user gave its key to another action.
- Global rows stay live inside the player, so a new default must not collide with any Player or Global default; Manga keys are a separate space.
- Number keys are digit groups (`playerJumpDigits`): the row stores only a modifier and `digitFromEvent` reads the digit.
- Windows without `SettingsProvider` (PiP, trailers) read overrides with `storedHotkeyOverrides` and match player rows with `matchPlayerKey`.
- A key shown in a player tooltip goes through `withHotkey`, a `tone="tip"` `KeyChips` or `showsHotkeyInTooltip` (for a `title` or hand-built keys), so "Show player shortcuts in tooltips" and each row's eye toggle apply. Menu chips always show their keys.
