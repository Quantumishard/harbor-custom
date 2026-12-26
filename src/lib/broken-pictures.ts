/**
 * Marks every picture that did not come, until one does. index.css then hides the browser's own
 * sign and frame for it, so that what the page draws behind the picture stays clean. They are
 * asked for again when the line is back.
 */
export function markBrokenPictures(page: Document) {
  // These events do not bubble, but a listener on the way down hears them.
  const mark = (event: Event) => {
    const picture = event.target as Element;
    if (picture.localName === "img") {
      picture.toggleAttribute("data-broken", event.type === "error");
    }
  };
  page.addEventListener("error", mark, true);
  page.addEventListener("load", mark, true);
  page.defaultView?.addEventListener("online", () => {
    for (const picture of page.querySelectorAll<HTMLImageElement>("img[data-broken]")) {
      // Setting an address asks for the picture, also when it is the same one.
      const { src } = picture;
      picture.src = src;
    }
  });
}
