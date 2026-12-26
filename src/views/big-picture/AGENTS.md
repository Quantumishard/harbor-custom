# src/views/big-picture/

The ten-foot UI. It runs inside the desktop app (`BigPictureShell`, `bp-shell.tsx`) and as the whole Android TV app (`BpTvApp`, `bp-tv-app.tsx`, booted by `src/main-tv.tsx`).

## Entry and mounting

- `bp-tv-app.tsx` calls `setBpTvShell(true)` before mount: on TV, Big Picture must always mount (a kid profile that declined would leave a black screen). Don't add a guard that skips it.
- The desktop entry must never import `bp-tv-app.tsx` or `main-tv.tsx`; that would change the desktop bundle. Desktop opens Big Picture through `bp-entry-button.tsx` and `src/chrome/sidebar/big-picture-entry.tsx`.
- The TV entry has no PiP, modal, HDR overlay or remote window; those are desktop windows.
- `index-tv.html` builds with a `chrome87` target (`vite build --mode android`), so code reachable from it can't use newer syntax.

## Focus

- Big Picture has its own focus engine (`use-bp-focus.ts`, `bp-focus-core.ts`); the shell's keyboard navigation (`src/lib/keyboard-navigation.ts`) is off while it is open. Move focus only through the `bp-focus-core` helpers (`applyBpFocus`, `currentBpFocus`, `bpFocusScope`, `bpRailStep`).
- Mark rows and grids with `data-bp-row` / `data-bp-grid` and the first focus target with `data-bp-autofocus`. A focus candidate that can't take focus is rejected before it is chosen; keep the guard order and the DOM-query fallback in `bp-focus-core.ts`, which portalled surfaces rely on.
- Rows (`data-bp-scroll-x`) glide through `glideBpTrack`, never `behavior: "smooth"`: the browser's smooth scroll has a fixed duration, so the row would still move under a ring that already landed (`centerScroll` in `bp-focus-core.ts`).
- Moving focus never activates, except in fields marked `data-tv-text-auto` (`src/lib/remote/text-entry.ts`): there focus alone publishes text entry and arms the phone keyboard. Four Big Picture fields opt in: `search/bp-search-input.tsx`, `onboarding/bp-onboard-field.tsx`, `sports/bp-sports-addon-listings.tsx` and `sports/bp-sports-broadcast-search.tsx` (the desktop `src/components/search/search-overlay.tsx` does too). A phone submit (the keyboard's Enter/Search key, or voice search) calls `submitFocusedText`, which blurs and moves `down`, so it lands on whatever sits below the field; the phone's "Done" button only disarms (`disarmFocusedTextEntry`) and leaves focus where it is.
- Vertical moves use per-row memory. Don't restore the nearest-centre scan; keep `anchorX` with its accessor (`bp-focus-core.ts` explains why deleting it silently breaks `setBpAnchorFrom`).
- No `data-bp-focusable` on skeletons or placeholders: every focus stop must do something.
- Disable a focusable with `data-bp-disabled="true"` plus `aria-disabled`, never the native `disabled` attribute: the pool selector only honours `data-bp-disabled`; a natively disabled button stays a candidate the engine cannot focus (`onboarding/bp-step-parts.tsx`).

## Settings storage

- State that need not survive a restart stays in session memory, never localStorage; the ~5MB quota is already tight (`use-bp-live-panels.ts`). Onboarding resumes from its own key, `harbor.onboarding.bp`, never `harbor.onboarding`.
- `bp-safe-area.ts` duplicates `STORAGE_KEY` from `src/lib/settings/defaults.ts` on purpose, so it can read overscan before settings load; change both together.
