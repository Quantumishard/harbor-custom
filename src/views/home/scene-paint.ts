import { clearOf } from "@/lib/scene/css-gradient";
import type { cardTemplates } from "@/lib/scene/card-template";
import type { Meta } from "@/lib/cinemeta";
import { drawCover, type PosterImage } from "@/lib/poster-scene-layout";
import type { layoutScene, SceneItem } from "./scene-model";

type Shelf = ReturnType<typeof layoutScene>["shelves"][number];
type Context = CanvasRenderingContext2D;
export type Palette = {
  ink: string;
  focus?: string;
  muted: string;
  canvas: string;
  raised: string;
  accent: string;
  font: string;
  radius: number;
  picture: boolean;
};

export function paint(
  width: number,
  height: number,
  draw: (ctx: Context) => void,
  reused?: HTMLCanvasElement,
) {
  const canvas = reused ?? document.createElement("canvas");
  if (!reused) {
    canvas.width = Math.ceil(width);
    canvas.height = Math.ceil(height);
  }
  const ctx = canvas.getContext("2d")!;
  if (reused) ctx.clearRect(0, 0, canvas.width, canvas.height);
  ctx.save();
  ctx.textBaseline = "top";
  draw(ctx);
  ctx.restore();
  return canvas;
}

function rounded(ctx: Context, x: number, y: number, w: number, h: number, r: number) {
  r = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

export function lettering(
  ctx: Context,
  value: string,
  x: number,
  y: number,
  width: number,
  size: number,
  lines: number,
  color: string,
  face: string,
  weight = 500,
) {
  ctx.fillStyle = color;
  ctx.font = weight + " " + size + "px " + face;
  const words = value.trim().split(/\s+/);
  let line = "";
  for (const word of words) {
    if (line && ctx.measureText(line + " " + word).width > width) {
      if (--lines === 0) {
        while (line.length && ctx.measureText(line + "…").width > width) line = line.slice(0, -1);
        ctx.fillText(line + "…", x, y, width);
        return y + size;
      }
      ctx.fillText(line, x, y, width);
      y += size * 1.25;
      line = word;
    } else line += (line ? " " : "") + word;
  }
  ctx.fillText(line, x, y, width);
  return y + size;
}

export function drawRing(s: Shelf, palette: Palette, overlay?: (c: Context) => void) {
  return paint(s.w + 14, s.h + 14, (c) => {
    overlay?.(c);
    if (s.episode) {
      const h = Math.round((s.w * 9) / 16);
      c.fillStyle = "rgba(0,0,0,.48)";
      rounded(c, 7, 7, s.w, h, palette.radius);
      c.fill();
      c.save();
      c.translate(7 + s.w / 2, 7 + h / 2);
      c.fillStyle = palette.ink;
      c.beginPath();
      c.moveTo(-8, -12);
      c.lineTo(12, 0);
      c.lineTo(-8, 12);
      c.closePath();
      c.fill();
      c.restore();
    }
    c.strokeStyle = palette.picture ? (palette.focus ?? palette.ink) : palette.accent;
    c.lineWidth = 3;
    rounded(c, 3, 3, s.w + 8, s.h + 8, palette.radius + 4);
    c.stroke();
  });
}

// One low-resolution fill per result shape, shared by every pending slot.
// The real artwork alone counts towards the ready state.
export function drawSearchPlate(s: Shelf, radius: number, color: string) {
  return paint(s.w / 2, s.h / 2, (c) => {
    c.scale(0.5, 0.5);
    if (s.shape === "people") {
      const side = s.w * 0.75;
      rounded(c, (s.w - side) / 2, (15 * s.w) / 168, side, side, side / 2);
    } else rounded(c, 0, 0, s.w, s.h, radius);
    c.fillStyle = color;
    c.fill();
  });
}

function drawSearchCard(c: Context, s: Shelf, m: Meta, p: Palette, img: PosterImage | null) {
  const { w, h, shape } = s;
  const compact = shape === "card",
    person = shape === "people";
  const scale =
    w /
    (person
      ? 168
      : compact
        ? 340
        : shape === "hero"
          ? 576
          : shape === "poster"
            ? 204
            : shape === "banner"
              ? 340
              : 365);
  const pad = Math.round(15 * scale);
  c.save();
  rounded(c, 0, 0, w, h, p.radius);
  c.clip();
  if (!person) {
    c.fillStyle = p.raised;
    c.fillRect(0, 0, w, h);
  }
  if (img) {
    c.save();
    const side = Math.round((person ? 126 : 62) * scale);
    const iw = person || compact ? side : w,
      ih = person || compact ? side : h;
    c.translate(person ? (w - side) / 2 : compact ? pad : 0, person || compact ? pad : 0);
    if (person || compact) {
      rounded(c, 0, 0, side, side, person ? side / 2 : p.radius);
      c.clip();
    }
    if (shape === "banner") c.globalAlpha = 0.7;
    drawCover(c, img, 0, 0, iw, ih);
    c.restore();
  }
  if (person || compact) {
    const x = person ? w / 2 : img ? Math.round(90 * scale) : pad;
    const y = Math.round((person ? 148 : 24) * scale);
    const space = person ? w - pad : w - x - pad;
    if (person) c.textAlign = "center";
    lettering(c, m.name, x, y, space, Math.round(17 * scale), 1, p.ink, p.font, 600);
    if (m.description)
      lettering(
        c,
        m.description,
        x,
        y + 24 * scale,
        space,
        Math.round(14 * scale),
        1,
        p.muted,
        p.font,
      );
  } else {
    const shade = c.createLinearGradient(0, 0, 0, h);
    shade.addColorStop(0, "transparent");
    shade.addColorStop(0.55, "rgba(0,0,0,0.24)");
    shade.addColorStop(1, "rgba(0,0,0,0.92)");
    c.fillStyle = shade;
    c.fillRect(0, 0, w, h);
    const size = Math.round((shape === "poster" ? 16 : 20) * scale);
    c.font = "600 " + size + "px " + p.font;
    const lines = c.measureText(m.name).width > w - 2 * pad ? 2 : 1;
    lettering(
      c,
      m.name,
      pad,
      h - pad - size * (lines === 2 ? 2.25 : 1),
      w - 2 * pad,
      size,
      lines,
      p.ink,
      p.font,
      600,
    );
  }
  c.restore();
}

function drawEpisodeMedia(
  c: Context,
  s: Shelf,
  item: SceneItem,
  p: Palette,
  img: PosterImage | null,
) {
  const ep = item.episode!;
  const z = s.w / 336;
  c.save();
  c.scale(z, z);
  const w = 336,
    h = 189;
  if (img) {
    c.save();
    c.beginPath();
    c.rect(0, 0, w, h);
    c.clip();
    drawCover(c, img, 0, 0, w, h);
    c.restore();
  } else {
    c.save();
    c.textAlign = "center";
    lettering(c, String(ep.number), w / 2, h / 2 - 25, w, 50, 1, p.muted, p.font, 600);
    c.restore();
  }
  function badge(text: string, x: number, y: number, size: number) {
    c.font = "700 " + size + "px " + p.font;
    const width = Math.min(w - x - 8, Math.ceil(c.measureText(text).width) + 18);
    c.fillStyle = "rgba(0,0,0,.84)";
    rounded(c, x, y, width, size + 12, (size + 12) / 2);
    c.fill();
    c.fillStyle = p.ink;
    c.fillText(text, x + 9, y + 5, width - 18);
  }
  if (ep.next) badge(ep.next.toUpperCase(), 8, 8, 18);
  if (ep.watched) badge("✓", w - 42, 8, 17);
  if (ep.rating != null) badge((ep.imdb ? "IMDb  " : "★  ") + ep.rating.toFixed(1), 8, h - 38, 15);
  if (item.progress && item.progress > 0.01 && item.progress < 0.97) {
    c.fillStyle = "rgba(0,0,0,.6)";
    c.fillRect(0, h - 5, w, 5);
    c.fillStyle = p.accent;
    c.fillRect(0, h - 5, w * item.progress, 5);
  }
  c.restore();
}

// Paint status into the poster texture once, so each mark travels with the
// same sprite during focus zoom and scrolling.
function drawMarks(
  c: Context,
  marks: NonNullable<SceneItem["marks"]>,
  p: Palette,
  w: number,
  h: number,
  labelInTemplate = false,
) {
  const scale = w / 220;
  c.save();
  c.scale(scale, scale);
  const bottom = h / scale - 22;
  const ribbon = marks.ribbon;
  const ribbonHeight = ribbon ? (60 * ribbon.image.naturalHeight) / ribbon.image.naturalWidth : 0;
  const start = ribbon?.side === "left" ? ribbonHeight + 7 : 7;
  const end = ribbon?.side === "right" ? ribbonHeight + 22 : 22;
  if (ribbon) c.drawImage(ribbon.image, ribbon.side === "left" ? 7 : 153, 0, 60, ribbonHeight);
  if (marks.label && !labelInTemplate) {
    const text = marks.label.toUpperCase();
    c.font = "700 13px " + p.font;
    const width = Math.min(
      ribbon?.side === "right" ? 139 : 164,
      Math.ceil(c.measureText(text).width) + 18,
    );
    c.fillStyle = p.ink;
    rounded(c, 7, start, width, 22, 4);
    c.fill();
    c.fillStyle = p.canvas;
    c.textBaseline = "middle";
    c.fillText(text, 16, start + 11, width - 18);
  }
  function icon(kind: "saved" | "watched" | "local", x: number, y: number) {
    c.save();
    c.translate(x, y);
    c.fillStyle = p.canvas;
    c.beginPath();
    c.arc(0, 0, 15, 0, 2 * Math.PI);
    c.fill();
    c.fillStyle = c.strokeStyle = p.ink;
    c.lineCap = c.lineJoin = "round";
    c.lineWidth = 2;
    c.beginPath();
    if (kind === "watched") {
      c.moveTo(-6, 0);
      c.lineTo(-2, 4);
      c.lineTo(6, -4);
      c.stroke();
    } else if (kind === "local") {
      c.moveTo(-7, 1);
      c.lineTo(-4, -6);
      c.lineTo(4, -6);
      c.lineTo(7, 1);
      c.stroke();
      rounded(c, -7, 1, 14, 5, 2);
      c.stroke();
    } else {
      c.moveTo(-5, -7);
      c.lineTo(5, -7);
      c.lineTo(5, 7);
      c.lineTo(0, 4);
      c.lineTo(-5, 7);
      c.fill();
    }
    c.restore();
  }
  if (marks.local) icon("local", 22, bottom);
  if (marks.watched) icon("watched", 198, marks.watched === "topEnd" ? end : bottom);
  switch (marks.bookmark) {
    case "topStart":
      icon("saved", 22, start + (marks.label ? 42 : 15));
      break;
    case "bottomStart":
      icon("saved", marks.local ? 57 : 22, bottom);
      break;
    case "topEnd":
      icon("saved", 198, marks.watched === "topEnd" ? end + 35 : end);
      break;
    case "bottomEnd":
      icon("saved", 198, marks.watched === "bottomEnd" ? bottom - 35 : bottom);
      break;
  }
  c.restore();
}

export function drawCard(
  s: Shelf,
  item: SceneItem,
  palette: Palette,
  img: PosterImage | null,
  templates: ReturnType<typeof cardTemplates>,
  template: SceneItem["template"],
  images?: readonly (HTMLImageElement | null)[],
  reused?: HTMLCanvasElement,
) {
  const { w, h, caption } = s;
  const m = item.meta;
  return paint(
    w,
    h + caption,
    (c) => {
      if (template && (!item.marks || img)) {
        templates(
          c,
          template(images ? { ...item, layers: images } : item, !!img || !!images?.some(Boolean)),
          img,
          item.episode
            ? (context) => drawEpisodeMedia(context, s, item, palette, img)
            : item.marks
              ? (context, width, height) =>
                  drawMarks(context, item.marks!, palette, width, height, !palette.picture)
              : undefined,
          images ?? item.icons,
        );
        return;
      }
      if (s.shape) return drawSearchCard(c, s, m, palette, img);
      c.save();
      rounded(c, 0, 0, w, h, palette.radius);
      c.fillStyle = palette.raised;
      c.fill();
      c.clip();
      if (item.seeAll) {
        c.textAlign = "center";
        c.fillStyle = palette.ink;
        c.font = "600 16px " + palette.font;
        c.fillText(m.name + "  ›", w / 2, h / 2, w - 16);
        c.restore();
        return;
      }
      if (img) {
        drawCover(c, img, 0, 0, w, h);
      }
      if (!img || item.progress !== undefined) {
        const shade = c.createLinearGradient(0, h * 0.45, 0, h);
        shade.addColorStop(0, "transparent");
        shade.addColorStop(1, "rgba(0,0,0,.95)");
        c.fillStyle = shade;
        c.fillRect(0, 0, w, h);
        lettering(c, m.name, 16, h - 51, w - 32, 20, 1, "white", palette.font, 700);
      }
      if (item.progress !== undefined) {
        c.fillStyle = "#ffffff55";
        c.fillRect(16, h - 16, w - 32, 4);
        c.fillStyle = "#ffffff";
        c.fillRect(16, h - 16, (w - 32) * Math.min(1, Math.max(0, item.progress)), 4);
      } else if (item.marks) {
        drawMarks(c, item.marks, palette, w, h);
      } else if (m.imdbRating) {
        c.fillStyle = "rgba(0,0,0,.8)";
        rounded(c, w - 76, h - 31, 68, 23, 6);
        c.fill();
        lettering(c, "IMDb", w - 71, h - 25, 28, 11, 1, "#ffcf31", palette.font, 700);
        lettering(c, m.imdbRating, w - 39, h - 27, 27, 14, 1, "white", palette.font, 600);
      }
      c.restore();
      if (caption) lettering(c, m.name, 0, h + 9, w, 14, 2, palette.ink, palette.font);
    },
    reused,
  );
}

export function drawCaption(meta: Meta, p: Palette) {
  return paint(720, 390, (c) => {
    const detailsY =
      lettering(c, meta.name, 0, 0, 710, 54, 2, p.ink, "Sentient, " + p.font, 700) + 26;
    const facts = [
      meta.releaseInfo,
      meta.imdbRating ? "★ " + meta.imdbRating : "",
      ...(meta.genres ?? []).slice(0, 3),
    ].filter(Boolean);
    if (facts.length)
      lettering(c, facts.join("  ·  "), 0, detailsY, 700, 22, 1, p.ink, p.font, 600);
    if (meta.description)
      lettering(
        c,
        meta.description,
        0,
        facts.length ? detailsY + 46 : detailsY,
        646,
        22,
        5,
        p.muted,
        p.font,
      );
  });
}

export function drawShade(p: Palette) {
  return paint(480, 216, (c) => {
    const horizontal = c.createLinearGradient(0, 0, 445, 0);
    horizontal.addColorStop(0, p.canvas);
    horizontal.addColorStop(0.3, p.canvas);
    horizontal.addColorStop(1, clearOf(p.canvas));
    c.fillStyle = horizontal;
    c.fillRect(0, 0, 480, 216);
    const vertical = c.createLinearGradient(0, 80, 0, 216);
    vertical.addColorStop(0, clearOf(p.canvas));
    vertical.addColorStop(1, p.canvas);
    c.fillStyle = vertical;
    c.fillRect(0, 0, 480, 216);
  });
}
