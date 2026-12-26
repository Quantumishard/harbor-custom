type Strip = {
  wrap: HTMLElement;
  thumb: HTMLElement;
  buttons: readonly (HTMLButtonElement | null)[];
  active: number;
  previous: number;
  afterLayout: boolean;
};

function bounds(el: HTMLElement) {
  return { left: el.offsetLeft, top: el.offsetTop, width: el.offsetWidth, height: el.offsetHeight };
}

export function observeSegmentThumb({
  wrap,
  thumb,
  buttons,
  active,
  previous,
  afterLayout,
}: Strip) {
  const view = wrap.ownerDocument.defaultView;
  const selected = buttons[active];
  if (!selected) return;
  let prior = buttons[previous];
  const position = () => {
    // Read both boxes before moving the thumb. Interleaving offset reads
    // with style writes forces layout again for each changed property.
    const to = bounds(selected);
    const from =
      prior && prior !== selected && !view?.matchMedia?.("(prefers-reduced-motion: reduce)").matches
        ? bounds(prior)
        : null;
    prior = null;
    thumb.style.left = `${to.left}px`;
    thumb.style.top = `${to.top}px`;
    thumb.style.width = `${to.width}px`;
    thumb.style.height = `${to.height}px`;
    thumb.style.opacity = "1";
    if (!from) return;
    if (from.top === to.top) {
      const edge = Math.min(from.left, to.left);
      const far = Math.max(from.left + from.width, to.left + to.width);
      thumb.animate(
        [
          { left: `${from.left}px`, width: `${from.width}px` },
          { left: `${edge}px`, width: `${far - edge}px`, offset: 0.5 },
          { left: `${to.left}px`, width: `${to.width}px` },
        ],
        { duration: 420, easing: "ease-in-out" },
      );
    } else {
      thumb.animate(
        [
          { left: `${from.left}px`, top: `${from.top}px`, width: `${from.width}px` },
          { left: `${to.left}px`, top: `${to.top}px`, width: `${to.width}px` },
        ],
        { duration: 320, easing: "ease-in-out" },
      );
    }
  };
  // LG can deliver the initial measurement before paint without forcing
  // the incoming settings panel to lay out inside React's commit.
  if (!afterLayout || !view?.ResizeObserver) position();
  if (!view?.ResizeObserver) return;
  const observer = new view.ResizeObserver(position);
  observer.observe(wrap);
  for (const button of buttons) if (button) observer.observe(button);
  return () => observer.disconnect();
}
