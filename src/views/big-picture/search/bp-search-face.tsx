import type { ReactNode } from "react";
import type { SceneItem } from "../../home/scene-model";
import { bpBoxCss, type BpArtBox } from "../bp-art";

export type SearchFace =
  | "person"
  | "manga"
  | "ebook"
  | "music"
  | "collection"
  | "channel"
  | "addon";

// These small local vectors are shared by the DOM and the scene probe. The
// latter can measure an intrinsic SVG without mounting a second React tree.
function glyph(
  kind: SearchFace | "installed",
  size: number,
  strokeWidth: number,
  className: string,
) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={strokeWidth}
      strokeLinecap="round"
      strokeLinejoin="round"
      className={className}
      aria-hidden
    >
      {kind === "person" && <circle cx="12" cy="7" r="4" />}
      <path d={paths[kind]} />
    </svg>
  );
}

const paths = {
  person: "M4 21v-1q0-5 5-5h6q5 0 5 5v1",
  manga: "M12 6Q8 3 2 4v15q6-1 10 2 4-3 10-2V4q-6-1-10 2v15",
  ebook: "M5 3h14v18H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2 M3 19a2 2 0 0 1 2-2h14 M8 8h6",
  music: "M9 18V5l12-2v13 M9 18a3 3 0 1 1-6 0 3 3 0 0 1 6 0 M21 16a3 3 0 1 1-6 0 3 3 0 0 1 6 0",
  collection: "M2 7l10-5 10 5-10 5z M2 12l10 5 10-5 M2 17l10 5 10-5",
  channel: "M8 2l4 4 4-4 M4 6h16q2 0 2 2v11q0 2-2 2H4q-2 0-2-2V8q0-2 2-2z",
  addon: "M3 3h7v7H3z M3 14h7v7H3z M14 14h7v7h-7z M17 2l5 5-5 5-5-5z",
  installed: "M4 12l5 5L20 6",
};

export const HEADSHOT_BOX: BpArtBox = { min: 84, vw: 6.8, max: 126 };
const HEADSHOT_CELL = bpBoxCss(HEADSHOT_BOX);
export const MANGA_BOX: BpArtBox = { min: 132, vw: 10.6, max: 210 };
const MANGA_CELL = bpBoxCss(MANGA_BOX);
export const COLLECTION_BOX: BpArtBox = { min: 230, vw: 19, max: 340 };
const COLLECTION_CELL = bpBoxCss(COLLECTION_BOX);

const COLLECTION_SCRIM =
  "linear-gradient(to top, color-mix(in oklab, var(--bp-void) 92%, transparent) 0%, color-mix(in oklab, var(--bp-void) 45%, transparent) 52%, transparent 100%)";

const LOGO_CELL = "clamp(44px, 3.4vw, 62px)";
type CardContent = Pick<SceneItem["meta"], "id" | "name" | "description">;
function sceneImage(className: string) {
  return <img alt="" className={className} />;
}

export function searchTemplate(
  kind: SearchFace,
  installed = false,
): NonNullable<SceneItem["template"]> {
  return (item, loaded) => searchFace(kind, item.meta, installed, loaded ? sceneImage : undefined);
}

export function searchFace(
  kind: SearchFace,
  { id, name, description }: CardContent,
  installed: boolean,
  image?: (className: string) => ReactNode,
  activate?: () => void,
) {
  const key = kind === "addon" ? id.replace(/^addonhit:/, "addon:") : id;
  if (kind === "person")
    return (
      <button
        type="button"
        data-bp-focusable
        data-bp-tile
        data-bp-restore-key={key}
        onClick={activate}
        aria-label={name}
        className="flex shrink-0 flex-col items-center gap-[clamp(6px,0.8vh,11px)] rounded-[var(--bp-r-lg)] p-[clamp(7px,0.7vw,13px)] transition-[transform,box-shadow] duration-[var(--bp-dur)] ease-[var(--bp-ease)]"
        style={{ width: "clamp(112px, 9vw, 168px)" }}
      >
        <span
          className="relative flex items-center justify-center overflow-hidden rounded-full bg-[var(--bp-panel-2)]"
          style={{ width: HEADSHOT_CELL, height: HEADSHOT_CELL }}
        >
          {image ? image("h-full w-full object-cover") : glyph(kind, 26, 1.7, "text-ink-subtle")}
        </span>
        <span className="flex w-full flex-col items-center gap-0.5">
          <span className="line-clamp-1 w-full text-center text-[clamp(11.5px,1.55vh,17.5px)] font-semibold leading-tight text-ink">
            {name}
          </span>
          <span className="line-clamp-1 w-full text-center text-[clamp(10px,1.3vh,14.5px)] font-medium leading-tight text-ink-subtle">
            {description}
          </span>
        </span>
      </button>
    );

  if (kind === "collection")
    return (
      <button
        type="button"
        data-bp-focusable
        data-bp-tile
        data-bp-restore-key={key}
        onClick={activate}
        aria-label={name}
        className="relative flex shrink-0 items-end overflow-hidden rounded-[var(--bp-r-md)] border border-[var(--bp-edge)] bg-[var(--bp-panel)] text-start transition-[transform,box-shadow] duration-[var(--bp-dur)] ease-[var(--bp-ease)]"
        style={{ width: COLLECTION_CELL, aspectRatio: "16 / 9" }}
      >
        {image && image("absolute inset-0 h-full w-full object-cover opacity-70")}
        <span
          aria-hidden
          data-bp-collection-shade
          className="absolute inset-0"
          style={{ background: COLLECTION_SCRIM }}
        />
        <span className="relative flex w-full items-center gap-[clamp(6px,0.5vw,10px)] p-[clamp(10px,0.9vw,17px)]">
          {glyph(kind, 17, 2.2, "shrink-0 text-ink-subtle")}
          <span className="line-clamp-1 min-w-0 w-full text-[clamp(12.5px,1.7vh,19px)] font-semibold leading-tight text-ink">
            {name}
          </span>
        </span>
      </button>
    );

  if (kind === "manga" || kind === "ebook")
    return (
      <button
        type="button"
        data-bp-focusable
        data-bp-tile
        data-bp-restore-key={key}
        onClick={activate}
        aria-label={name}
        className="group relative flex shrink-0 flex-col justify-end overflow-hidden rounded-[var(--bp-r-md)] bg-[var(--bp-panel)] text-start transition-transform duration-[var(--bp-dur-fast)] ease-[var(--bp-ease)]"
        style={{ width: MANGA_CELL, aspectRatio: "2 / 3" }}
      >
        {image ? (
          image("absolute inset-0 h-full w-full object-cover")
        ) : (
          <span className="absolute inset-0 flex items-center justify-center">
            {glyph(kind, 24, 1.7, "text-ink-subtle")}
          </span>
        )}
        <span
          aria-hidden
          data-bp-collection-shade
          className="absolute inset-0"
          style={{ background: COLLECTION_SCRIM }}
        />
        <span className="relative line-clamp-2 w-full p-[clamp(8px,0.7vw,14px)] text-[clamp(11.5px,1.55vh,17px)] font-semibold leading-tight text-ink">
          {name}
        </span>
      </button>
    );

  return (
    <button
      type="button"
      data-bp-focusable
      data-bp-tile
      data-bp-restore-key={key}
      onClick={activate}
      aria-label={name}
      className="flex shrink-0 items-center gap-[clamp(9px,0.8vw,15px)] rounded-[var(--bp-r-md)] border border-[var(--bp-edge)] bg-[var(--bp-panel)] p-[clamp(9px,0.8vw,15px)] text-start transition-[transform,box-shadow] duration-[var(--bp-dur)] ease-[var(--bp-ease)]"
      style={{ width: "clamp(230px, 19vw, 340px)" }}
    >
      <span
        className="flex shrink-0 items-center justify-center overflow-hidden rounded-[var(--bp-r-sm)] bg-[var(--bp-panel-2)]"
        style={{ width: LOGO_CELL, height: LOGO_CELL }}
      >
        {image
          ? image(
              kind === "channel" ? "h-full w-full object-contain" : "h-full w-full object-cover",
            )
          : glyph(kind, 20, 1.8, "text-ink-subtle")}
      </span>
      <span className="flex min-w-0 flex-1 flex-col gap-0.5">
        <span className="line-clamp-1 min-w-0 w-full text-[clamp(12.5px,1.7vh,19px)] font-semibold leading-tight text-ink">
          {name}
        </span>
        <span className="flex min-w-0 items-center gap-1 text-[clamp(10.5px,1.4vh,15px)] font-medium leading-tight text-ink-subtle">
          {installed && glyph("installed", 13, 2.6, "shrink-0")}
          <span className="line-clamp-1 min-w-0 flex-1">{description ?? ""}</span>
        </span>
      </span>
    </button>
  );
}
