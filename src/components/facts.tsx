import { Children, isValidElement, type CSSProperties, type ReactNode } from "react";

// The dot stands in the gap before its fact. At the start of a line that gap lies outside the row
// and is cut off, so no line begins or ends with a dot. The row reaches a little further than its
// facts (px-1), so that the ring around a chosen button is not cut off with it.
const FACT =
  "relative flex min-w-0 max-w-full items-[inherit] empty:hidden before:absolute before:top-1/2 before:start-[calc(var(--facts-gap)/-2_-_1.5px)] before:size-[3px] before:-translate-y-1/2 before:rounded-full before:bg-current before:opacity-50";

/**
 * Facts in a row with a dot between them. Every child is one fact, so what belongs to one fact goes
 * into one element. A child that is not there or draws nothing leaves no dot behind.
 */
export function Facts({
  as: Row = "div",
  gap = 5,
  baseline = false,
  className = "",
  children,
  ...rest
}: {
  as?: "div" | "p" | "span";
  /** From one fact to the next, as in `gap-5`. Below 3.5 the dots at the edge would show. */
  gap?: number;
  baseline?: boolean;
  className?: string;
  children: ReactNode;
}) {
  const facts = Children.toArray(children).filter((fact) => fact !== "");
  if (facts.length === 0) return null;
  return (
    <Row
      {...rest}
      className={`-mx-1 flex flex-wrap ${baseline ? "items-baseline" : "items-center"} gap-x-[var(--facts-gap)] overflow-x-clip px-1 ${className}`}
      style={{ "--facts-gap": `calc(var(--spacing) * ${gap})` } as CSSProperties}
    >
      {facts.map((fact, i) => (
        <span key={isValidElement(fact) ? fact.key : i} className={FACT}>
          {fact}
        </span>
      ))}
    </Row>
  );
}
