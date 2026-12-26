// On a TV the page marks its startup sheet. Place the complete
// cascade in the same position, ahead of compatibility and user styles.
export function loadGamesStyles() {
  const startup = document.querySelector<HTMLLinkElement>("link[data-games-styles]");
  const href = startup?.dataset.gamesStyles;
  if (!startup || !href) return;
  return new Promise<void>((resolve, reject) => {
    const full = document.createElement("link");
    full.rel = "stylesheet";
    full.href = href;
    full.onload = () => {
      startup.remove();
      resolve();
    };
    full.onerror = () => {
      full.remove();
      reject(new Error("Unable to load the bundled Games stylesheet"));
    };
    startup.after(full);
  });
}
