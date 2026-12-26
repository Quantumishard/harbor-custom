/**
 * What a title's logo looks like inside its picture: where the drawing begins and ends, and what it needs to
 * be read on the dark shade. Sides are shares of the picture (0 to 1).
 */
export type LogoLook = {
  width: number;
  height: number;
  left: number;
  right: number;
  top: number;
  bottom: number;
  /** Missing when it reads as it is. A number is how many times lighter its own colors have to be. */
  repair?: LogoRepair;
};

export type LogoRepair = number | "white" | "edge";

const INK = 96;
const SAMPLES = 3000;
/** The dark shade under a title, sRGB 28 28 30, in OKLab. */
const SHADE = oklab(28, 28, 30);
/**
 * OKLab distances from the shade, set on 261 logos of well-known titles: the nine that cannot be read stay below
 * both, a dark red like Dracula does not. Ink as dark as the shade counts as a hole in the drawing, so a black
 * letter with a light line around it is judged by its line.
 */
const READS = 0.25;
const LINES_READ = 0.31;
const READS_WELL = 0.42;
const SEEN = 0.08;
const ALMOST_ALL_BLACK = 0.2;
const ONE_COLOR = 0.1;
const LIGHTEST = 2.6;
/** So much of its picture is filled when a logo brings its own background, which is what it is read on. */
const FILLED = 0.97;

type Ink = [r: number, g: number, b: number, alpha: number];

function linear(value: number): number {
  const v = Math.min(255, value) / 255;
  return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
}

function oklab(red: number, green: number, blue: number): [number, number, number] {
  const r = linear(red);
  const g = linear(green);
  const b = linear(blue);
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  return [
    0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s,
    1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s,
    0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s,
  ];
}

/** How far the ink is from the shade: all of it, what is seen of it, and how much that is. */
function distance(ink: Ink[], lighter = 1): { all: number; seen: number; share: number } {
  let sum = 0;
  let seen = 0;
  let count = 0;
  for (const [r, g, b, alpha] of ink) {
    const [light, green, blue] = oklab(r * lighter, g * lighter, b * lighter);
    const brighter = Math.max(0, light - SHADE[0]);
    const apart = alpha * Math.hypot(brighter, green - SHADE[1], blue - SHADE[2]);
    sum += apart;
    if (apart < SEEN) continue;
    seen += apart;
    count += 1;
  }
  return { all: sum / ink.length, seen: count ? seen / count : 0, share: count / ink.length };
}

function isOneColor(ink: Ink[]): boolean {
  const colors = ink.map(([r, g, b]) => oklab(r, g, b));
  const middle = [0, 1, 2].map((i) => colors.reduce((sum, c) => sum + c[i], 0) / colors.length);
  const spread = colors.reduce(
    (sum, c) => sum + c.reduce((part, v, i) => part + (v - middle[i]) ** 2, 0),
    0,
  );
  return Math.sqrt(spread / colors.length) <= ONE_COLOR;
}

function repairFor(ink: Ink[]): LogoRepair | undefined {
  const now = distance(ink);
  if (now.all >= READS) return undefined;
  if (now.share < ALMOST_ALL_BLACK) return isOneColor(ink) ? "white" : "edge";
  if (now.seen >= LINES_READ) return undefined;
  for (let lighter = 1.2; lighter < LIGHTEST; lighter += 0.1) {
    if (distance(ink, lighter).seen >= READS_WELL) return Math.round(lighter * 10) / 10;
  }
  return LIGHTEST;
}

/** `data` are the points of the picture, `width` x `height`, which may be a smaller copy. Null when empty. */
export function measureLogo(
  data: Uint8ClampedArray,
  width: number,
  height: number,
  natural = { width, height },
): LogoLook | null {
  let left = width;
  let right = 0;
  let top = height;
  let bottom = 0;
  let count = 0;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      if (data[(y * width + x) * 4 + 3] < INK) continue;
      count += 1;
      if (x < left) left = x;
      if (x >= right) right = x + 1;
      if (y < top) top = y;
      bottom = y + 1;
    }
  }
  if (!count) return null;
  const step = Math.max(1, Math.floor(count / SAMPLES));
  const ink: Ink[] = [];
  let seen = 0;
  for (let i = 0; i < data.length; i += 4) {
    if (data[i + 3] < INK || seen++ % step) continue;
    ink.push([data[i], data[i + 1], data[i + 2], data[i + 3] / 255]);
  }
  const repair = count >= FILLED * width * height ? undefined : repairFor(ink);
  return {
    width: natural.width,
    height: natural.height,
    left: left / width,
    right: right / width,
    top: top / height,
    bottom: bottom / height,
    ...(repair === undefined ? {} : { repair }),
  };
}

export type LogoPlace = { scale: number; shift: number };

/** So little empty room at its side is no fault to be seen. */
const ON_THE_EDGE = 4.5;
/** A drawing lower than this share of its place looks lost in it. */
const LOW = 0.48;

/**
 * How to draw a logo so that its drawing, not its picture, begins at the edge of a place that is at most `width`
 * x `height`, and is not lost in it. `fit` is the size it is drawn in now, 1 being its own. `shift` is a share of the drawn picture's width, for a transform that
 * scales from that same edge. Null when it already sits right.
 */
export function placeLogo(
  look: LogoLook,
  place: { width: number; height: number },
  {
    from = "left",
    grow = true,
    fit = Math.min(place.width / look.width, place.height / look.height, 1),
  }: { from?: "left" | "right"; grow?: boolean; fit?: number } = {},
): LogoPlace | null {
  const wide = (look.right - look.left) * look.width * fit;
  const high = (look.bottom - look.top) * look.height * fit;
  const room = from === "left" ? look.left : 1 - look.right;
  const wanted = Math.min((LOW * place.height) / high, place.width / wide, 1 / fit);
  const scale = grow ? Math.max(1, wanted) : 1;
  if (scale === 1 && room * look.width * fit <= ON_THE_EDGE) return null;
  return { scale, shift: (from === "left" ? -room : room) * scale };
}
