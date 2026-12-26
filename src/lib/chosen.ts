/**
 * For each button of a row of which one is the chosen one, as tabs and filters are. A screen reader
 * says which one it is, and the arrow keys begin at it (see `chosenOf` in keyboard-navigation.ts).
 * A switch that is on or off by itself takes only `aria-pressed`.
 */
export const chosen = (on: boolean) => ({ "aria-pressed": on, "data-chosen": on });
