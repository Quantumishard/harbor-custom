// Use the browser's computed colors and lengths. Commas inside rgb(), etc.
// are part of the stop, so a split on commas alone loses theme colors.
function parts(input: string) {
  const out: string[] = [];
  let depth = 0,
    start = 0;
  for (let i = 0; i < input.length; ++i) {
    if (input[i] === "(") depth++;
    if (input[i] === ")") depth--;
    if (!depth && input[i] === ",") {
      out.push(input.slice(start, i).trim());
      start = i + 1;
    }
  }
  out.push(input.slice(start).trim());
  return out;
}

export function linearLayer(value: string, width: number, height: number) {
  if (!value.startsWith("linear-gradient(") || !value.endsWith(")")) return null;
  const tokens = parts(value.slice(16, -1));
  let dx = 0,
    dy = 1;
  const angle = /^(-?[\d.]+)(deg|turn|rad|grad)$/.exec(tokens[0]);
  if (angle) {
    const unit = { deg: Math.PI / 180, turn: 2 * Math.PI, rad: 1, grad: Math.PI / 200 };
    const a = Number(angle[1]) * unit[angle[2] as keyof typeof unit];
    dx = Math.sin(a);
    dy = -Math.cos(a);
    tokens.shift();
  } else if (tokens[0].startsWith("to ")) {
    const dir = tokens.shift()!;
    dx = dir.includes("left") ? -1 : dir.includes("right") ? 1 : 0;
    dy = dir.includes("top") ? -1 : dir.includes("bottom") ? 1 : 0;
    if (dx && dy) {
      const diagonal = Math.hypot(width, height);
      dx *= height / diagonal;
      dy *= width / diagonal;
    }
  }
  const length = Math.abs(dx) * width + Math.abs(dy) * height;
  if (!length || tokens.length < 2) return null;
  const stops = readStops(tokens, length);
  if (!stops) return null;
  const min = Math.min(0, stops[0].at),
    max = Math.max(1, stops[stops.length - 1].at);
  for (const stop of stops) stop.at = (stop.at - min) / (max - min);
  return {
    type: "linear" as const,
    x0: width / 2 + dx * length * (min - 0.5),
    y0: height / 2 + dy * length * (min - 0.5),
    x1: width / 2 + dx * length * (max - 0.5),
    y1: height / 2 + dy * length * (max - 0.5),
    stops,
  };
}

function readStops(tokens: string[], length: number) {
  const stops: { color: string; at: number }[] = [];
  let previous = 0;
  for (const token of tokens) {
    const stop = /^(.*?)(?:\s+(-?[\d.]+)(%|px))?$/.exec(token);
    if (!stop || !stop[1]) return null;
    let at = stop[2] == null ? NaN : Number(stop[2]) / (stop[3] === "%" ? 100 : length);
    const i = stops.length;
    if (Number.isNaN(at) && !i) at = 0;
    if (Number.isNaN(at) && i === tokens.length - 1) at = 1;
    if (i && Number.isFinite(at)) {
      const from = stops[previous].at;
      at = Math.max(from, at);
      for (let j = previous + 1; j < i; j++) {
        stops[j].at = from + ((at - from) * (j - previous)) / (i - previous);
      }
      previous = i;
    }
    stops.push({ color: stop[1], at });
  }

  return stops;
}

export function radialLayer(value: string, width: number, height: number) {
  const repeating = value.startsWith("repeating-radial-gradient(");
  if (repeating) value = value.slice("repeating-".length);
  if (!value.startsWith("radial-gradient(") || !value.endsWith(")")) return null;
  const tokens = parts(value.slice(16, -1));
  const size =
    /^(?:(?:ellipse )?([\d.]+)% ([\d.]+)% |(circle|ellipse) )?at (-?[\d.]+)% (-?[\d.]+)%$/.exec(
      tokens.shift() ?? "",
    );
  if (!size || tokens.length < 2) return null;
  const x0 = (Number(size[4]) * width) / 100,
    y0 = (Number(size[5]) * height) / 100;
  // CSS defaults to farthest-corner. The default ellipse passes through
  // that corner with the same proportions as the farthest-side ellipse.
  const dx = Math.max(x0, width - x0),
    dy = Math.max(y0, height - y0);
  const circle = size[3] === "circle";
  let rx = size[1]
    ? (Number(size[1]) * width) / 100
    : circle
      ? Math.hypot(dx, dy)
      : dx * Math.SQRT2;
  let ry = size[2] ? (Number(size[2]) * height) / 100 : circle ? rx : dy * Math.SQRT2;
  if (!(rx > 0 && ry > 0)) return null;
  const stops = readStops(tokens, rx);
  if (!stops || stops.some((stop) => stop.at < 0 || stop.at > 1)) return null;
  if (repeating) {
    const period = stops[stops.length - 1].at;
    // Bound the number of canvas stops. Leave offset, very fine or
    // elliptical repeats to the native face rather than losing a ring.
    if (!circle || stops[0].at !== 0 || !period) return null;
    const count = Math.ceil(1 / period);
    const n = stops.length;
    if (count * n > 512) return null;
    const extent = count * period;
    rx *= extent;
    ry *= extent;
    for (let i = 0; i < n; i++) stops[i].at /= extent;
    for (let k = 1; k < count; k++) {
      for (let i = 0; i < n; i++)
        stops.push({ color: stops[i].color, at: Math.min(1, stops[i].at + k / count) });
    }
  }
  return { type: "radial" as const, x0, y0, x1: x0 + rx, y1: y0 + ry, rx, ry, stops };
}

export function backgroundLayers(value: string, width: number, height: number) {
  if (!value || value === "none") return [];
  return parts(value)
    .reverse()
    .map((layer) => {
      const gradient = linearLayer(layer, width, height) ?? radialLayer(layer, width, height);
      if (!gradient) throw new Error("Unsupported scene background");
      return gradient;
    });
}

/** The same colour, fully see-through. */
export function clearOf(color: string) {
  const legacy = /^rgba?\(([^,()]+),([^,()]+),([^,()]+)(?:,[^,()]+)?\)$/.exec(color);
  if (legacy)
    return `rgba(${legacy
      .slice(1, 4)
      .map((n) => n.trim())
      .join(", ")}, 0)`;
  const hex = /^#(?:([a-f\d]{3})[a-f\d]?|([a-f\d]{6})(?:[a-f\d]{2})?)$/i.exec(color);
  if (hex) return hex[1] ? `#${hex[1]}0` : `#${hex[2]}00`;
  const modern = /^([\w-]+)\(([^/()]+)(?:\/[^/()]+)?\)$/.exec(color);
  return modern ? `${modern[1]}(${modern[2].trim()} / 0)` : "transparent";
}

const CLEAR = /^(?:transparent|rgba\(0, ?0, ?0, ?0\))$/;

// CSS fades a colour straight to nothing. A canvas mixes the channels too, so "transparent",
// which is black, would drag a light colour through grey on the way.
export function addStops(
  gradient: Pick<CanvasGradient, "addColorStop">,
  stops: readonly { color: string; at: number }[],
) {
  stops.forEach((stop, i) => {
    if (!CLEAR.test(stop.color)) return gradient.addColorStop(stop.at, stop.color);
    const before = stops[i - 1] && clearOf(stops[i - 1].color);
    const after = stops[i + 1] && clearOf(stops[i + 1].color);
    gradient.addColorStop(stop.at, before ?? after ?? stop.color);
    if (before && after && before !== after) gradient.addColorStop(stop.at, after);
  });
}

export function paintBackground(
  c: CanvasRenderingContext2D,
  layers: ReturnType<typeof backgroundLayers>,
  path: Path2D,
  x = 0,
  y = 0,
  width = c.canvas.width,
  height = c.canvas.height,
) {
  for (const layer of layers) {
    let gradient: CanvasGradient;
    if (layer.type === "radial") {
      c.save();
      c.clip(path);
      c.translate(x + layer.x0, y + layer.y0);
      c.scale(layer.rx, layer.ry);
      gradient = c.createRadialGradient(0, 0, 0, 0, 0, 1);
    } else {
      gradient = c.createLinearGradient(x + layer.x0, y + layer.y0, x + layer.x1, y + layer.y1);
    }
    addStops(gradient, layer.stops);
    c.fillStyle = gradient;
    if (layer.type === "radial") {
      // Gradient edge stops extend outside the ellipse.
      c.fillRect(-layer.x0 / layer.rx, -layer.y0 / layer.ry, width / layer.rx, height / layer.ry);
      c.restore();
    } else c.fill(path);
  }
}

// Mixing one color with transparent only changes its alpha. Older TV
// engines drop the whole gradient when even one stop uses color-mix.
export function resolveAlphaStops(background: string, resolve: (token: string) => string) {
  return background.replace(
    /color-mix\(in (?:oklab|srgb),\s*(var\(--[\w-]+\)|#[a-f\d]{3,8}|rgba?\([^)]+\))\s+([\d.]+)%,\s*transparent\)/gi,
    (stop, token: string, percent: string) => {
      const value = resolve(token);
      return weightedColor(value, percent) ?? stop;
    },
  );
}

// Tailwind falls back to the unmixed token on engines without color-mix.
// Recover the intended alpha only if that fallback is still the winning color.
export function tokenBackground(
  style: Pick<CSSStyleDeclaration, "backgroundColor" | "getPropertyValue">,
  classes: string,
) {
  const color = style.backgroundColor;
  if (!classes.includes("bg-[var(")) return color;
  const match = /(?:^|\s)bg-\[var\((--[\w-]+)\)\]\/(\d+(?:\.\d+)?)(?:\s|$)/.exec(classes);
  if (!match || style.getPropertyValue(match[1]).trim() !== color) return color;
  return weightedColor(color, match[2]) ?? color;
}

function weightedColor(value: string, percent: string) {
  const channels = /^rgba?\((\d+),\s*(\d+),\s*(\d+)(?:,\s*([\d.]+))?\)$/.exec(value);
  const weight = Number(percent) / 100;
  if (!channels || !(weight >= 0 && weight <= 1)) return undefined;
  const [, r, g, b, a = "1"] = channels;
  return `rgba(${r}, ${g}, ${b}, ${Number(a) * weight})`;
}
