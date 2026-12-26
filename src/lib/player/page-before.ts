/** How long the app waits for this before it is drawn. */
export const LAST_FILM_MS = 2_000;

/**
 * A film plays on when the page is loaded anew, and the new page has no player to stop it with.
 * The desktop side leaves alone what is not small and does not play.
 */
export async function endFilmOfPageBefore(): Promise<void> {
  const start = performance.now();
  const { invoke } = await import("@tauri-apps/api/core");
  for (const command of ["pip_window_exit", "window_pip_exit", "mpv_stop"]) {
    // The app is there by now, and what plays may be a film of its own.
    if (performance.now() - start > LAST_FILM_MS) return;
    await invoke(command).catch(() => {});
  }
}
