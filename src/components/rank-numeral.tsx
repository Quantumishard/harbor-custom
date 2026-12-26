import { useContext } from "react";
import { SceneHost, type TextLayer } from "@/lib/scene/jsx-runtime";

export type RankFrame = { left: number; width: number; height: number };

// The leading feather hides the part of the glyph that crosses the cell edge.
// Only Standard fades the tail. Big Picture needs the solid edge across ambient art.
export function RankNumeral({
  rank,
  picture = false,
  cell = "100cqw",
  frame,
}: {
  rank: number;
  picture?: boolean;
  cell?: string;
  frame?: RankFrame;
}) {
  const render = useContext(SceneHost);
  const width = frame ? frame.width + "px" : cell;
  const layer: TextLayer = {
    // A wide fallback font must still leave the zero visible beside the poster.
    maxWidth: rank === 1 ? 0.25 : rank >= 10 ? 0.52 : 0.48,
    runs:
      rank >= 10
        ? [
            { value: "1" },
            { value: "0", offsetEm: -0.2, color: picture ? undefined : "var(--color-canvas)" },
          ]
        : [{ value: String(rank) }],
    mask: picture
      ? [
          [0, "transparent"],
          [10, "black"],
          [100, "black"],
        ]
      : [
          [0, "transparent"],
          [12, "black"],
          [54, "black"],
          [82, "transparent"],
        ],
  };
  const mask =
    "linear-gradient(to right, " +
    layer.mask.map(([position, color]) => color + " " + position + "%").join(", ") +
    ")";
  const style = {
    insetInlineStart: rank === 1 ? "18%" : "-3%",
    fontFamily: picture ? '"Oswald", "Roboto Condensed", var(--font-rank)' : "var(--font-rank)",
    fontWeight: 600,
    fontSize: "calc(" + width + " * 230 / 228)",
    lineHeight: 1,
    letterSpacing: "-0.01em",
    color: picture ? "var(--bp-void)" : "transparent",
    WebkitTextStrokeWidth: picture ? "calc(" + width + " * 0.016)" : "2.6px",
    WebkitTextStrokeColor: "var(--color-ink-muted)",
    WebkitMaskImage: mask,
    maskImage: mask,
  };
  const className = "pointer-events-none absolute top-0 flex h-full select-none items-center";
  if (render && frame)
    return render({ tag: "span", className, style, textLayer: { ...layer, ...frame } });
  return (
    <span aria-hidden className={className} style={style}>
      <span dir="ltr" className="flex">
        {layer.runs.map((run, i) => (
          <span
            key={i}
            style={{ color: run.color, marginInlineStart: run.offsetEm && run.offsetEm + "em" }}
          >
            {run.value}
          </span>
        ))}
      </span>
    </span>
  );
}
