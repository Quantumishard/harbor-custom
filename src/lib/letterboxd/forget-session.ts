/** Earlier versions signed in to Letterboxd through Stremboxd and kept its token here. */
export function forgetStremboxdSession(): void {
  try {
    localStorage.removeItem("harbor.letterboxd.session.v1");
  } catch {
    return;
  }
}
