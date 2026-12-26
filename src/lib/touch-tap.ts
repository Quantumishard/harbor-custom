/** True on devices with no way to hover, where controls shown on hover can never appear. */
export function cannotHover(): boolean {
  return typeof window.matchMedia === "function" && window.matchMedia("(hover: none)").matches;
}

/** True when a click came from a finger, also on a laptop that has both a touchscreen and a mouse. */
export function isTouchTap(event: MouseEvent): boolean {
  return (event as PointerEvent).pointerType === "touch" || cannotHover();
}
