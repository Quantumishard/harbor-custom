import type { CSSProperties } from "react";

/**
 * The sizes under the poster of a Harbor card, in px (the title's at a card title scale of 1).
 * The cards draw with them. The placeholder rules in harbor.css reserve the same room and have to
 * repeat the numbers; tests/theme-harbor-card-caption.test.ts fails when the two differ.
 */
export const CARD_CAPTION = {
  /** Above a poster card's title, on top of the 10 px gap every poster card and placeholder has. */
  top: 2,
  titleSize: 13.5,
  titleLineHeight: 1.35,
  /** The most a title takes: the cards clamp it with the matching line-clamp class. */
  titleLines: 2,
  factsGap: 6,
  factsSize: 12,
  factsLineHeight: 1.375,
} as const;

/** The number card: its poster's share of the card's width, and the space above its title. */
export const NUMBER_CARD = { posterShare: 0.66, captionGap: 12 } as const;

/**
 * The room under the poster for two title lines and the facts line. A card keeps it from its first
 * frame, as its placeholder does: the row stays as tall when a score or an award arrives later.
 */
export function captionRoom(titleScale: number): number {
  const { titleLines, titleLineHeight, titleSize, factsGap, factsLineHeight, factsSize } =
    CARD_CAPTION;
  return (
    titleLines * titleLineHeight * titleSize * titleScale + factsGap + factsLineHeight * factsSize
  );
}

export function captionTitleStyle(titleScale: number): CSSProperties {
  return {
    fontSize: `${CARD_CAPTION.titleSize * titleScale}px`,
    lineHeight: CARD_CAPTION.titleLineHeight,
  };
}

export const FACTS_LINE_STYLE: CSSProperties = {
  marginTop: CARD_CAPTION.factsGap,
  fontSize: CARD_CAPTION.factsSize,
  lineHeight: CARD_CAPTION.factsLineHeight,
};

/** One line of facts, and no more: a second one would move everything below the row. */
export const FACTS_BOX_STYLE = {
  height: CARD_CAPTION.factsSize * CARD_CAPTION.factsLineHeight,
} as const;

/** Friends' faces at the end of the facts line: no taller than its text. */
export const FRIENDS_IN_FACTS = { face: 16, ...FACTS_BOX_STYLE } as const;

/** The same faces under a title that has no facts: they bring the line's gap themselves. */
export const FRIENDS_ALONE = { ...FRIENDS_IN_FACTS, marginTop: CARD_CAPTION.factsGap } as const;
