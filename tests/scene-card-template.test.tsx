import { searchTemplate } from "../src/views/big-picture/search/bp-search-face";
import { curatedBadgeFace } from "../src/components/curated-card-badge";
import assert from "node:assert/strict";
import test from "node:test";
import { JSDOM } from "jsdom";
import { releaseTime } from "../src/components/episode-release-countdown";
import {
  cardShape,
  cardTemplates,
  detailTemplates,
  localCardBox,
  stripCardMatrix,
  measureSceneTracks,
  sceneShadow,
  outerBoxShadows,
  trackMeasure,
} from "../src/lib/scene/card-template";

test("curated poster ranks reuse measured widths only for the same digit count", () => {
  const shape = (label: string | null) =>
    cardShape(<button>{curatedBadgeFace(label, "portrait")}</button>);
  assert.equal(shape("1").key, shape("9").key);
  assert.notEqual(shape("9").key, shape("10").key);
  assert.notEqual(shape("99").key, shape("100").key);
  assert.deepEqual(shape("1994").values, ["1994"]);
  assert.deepEqual(shape(null).values, []);
});

test("episode countdown textures update their text without recompiling the card", () => {
  const shape = (label?: string) =>
    cardShape(<button>{releaseTime("2026-12-20", label, "text-xs")}</button>);
  assert.equal(shape("In 2 min").key, shape("In 1 min").key);
  assert.deepEqual(shape("In 1 min").values, ["In 1 min"]);
  assert.notEqual(shape().key, shape("In 1 min").key);
});

test("card templates retain static SVG geometry and reject external or interactive SVG content", () => {
  const badge = (label: string) =>
    cardShape(
      <div>
        <svg viewBox="0 0 64 32" className="h-3">
          <rect width="64" height="32" fill="#FA5" />
          <text textAnchor="middle">{label}</text>
        </svg>
      </div>,
    );
  assert.notEqual(badge("IMDb").key, badge("MAL").key);
  assert.equal(badge("IMDb").key, badge("IMDb").key);
  assert.throws(
    () =>
      cardShape(
        <div>
          <svg>
            <image href="external.png" />
          </svg>
        </div>,
      ),
    /Unsupported SVG/,
  );
  assert.throws(
    () =>
      cardShape(
        <div>
          <svg>
            <path fill="url(#unsupported)" />
          </svg>
        </div>,
      ),
    /Unsupported SVG/,
  );
  assert.throws(
    () =>
      cardShape(
        <div>
          <svg onClick={() => {}} />
        </div>,
      ),
    /Unsupported SVG/,
  );
});

function card(title: string, rank?: number) {
  return (
    <button data-bp-restore-key={title} className="tile">
      <img alt="" src={title + ".jpg"} />
      {rank != null && <span data-scene-intrinsic>{rank}</span>}
      <span className="name">{title}</span>
    </button>
  );
}

test("content changes reuse the layout while structural changes invalidate it", () => {
  const a = cardShape(card("First", 12));
  const b = cardShape(card("Second", 46));
  assert.equal(a.key, b.key);
  assert.deepEqual(b.values, ["46", "Second"]);
  assert.notEqual(a.key, cardShape(card("Other")).key);
  assert.notEqual(a.key, cardShape(card("Other", 155)).key);
  assert.notEqual(cardShape(<div className="a" />).key, cardShape(<div className="b" />).key);
  assert.notEqual(
    cardShape(<div style={{ padding: 4 }} />).key,
    cardShape(<div style={{ padding: 8 }} />).key,
  );
  assert.throws(() => cardShape(<iframe />), /Unsupported/);
});

test("a compatibility setter cannot substitute for native aspect-ratio layout", () => {
  const { window } = new JSDOM();
  const saved = Object.getOwnPropertyDescriptors(globalThis);
  const mocks = {
    document: window.document,
    CSS: { supports: () => false },
    getComputedStyle: window.getComputedStyle,
  };
  try {
    Object.assign(globalThis, mocks);
    Object.defineProperty(window.CSSStyleDeclaration.prototype, "aspectRatio", {
      set() {
        assert.fail("the compatibility stylesheet must not also size a probe");
      },
    });
    Object.defineProperties(window.HTMLElement.prototype, {
      offsetWidth: {
        get() {
          return 160;
        },
      },
      offsetHeight: {
        get() {
          return parseFloat(this.firstElementChild.style.height);
        },
      },
    });
    const size = trackMeasure(window.document.body)(
      "poster",
      "flex",
      <button style={{ width: 160 }}>
        <span style={{ aspectRatio: "2 / 3" }} />
      </button>,
    );
    assert.equal(size.h, 240);
    const measure = (scope: string, width: number) =>
      detailTemplates(window.document.body, scope).measure(
        "poster",
        "flex",
        <button style={{ width }}>
          <span style={{ aspectRatio: "2 / 3" }} />
        </button>,
      );
    const cast = measure("cast", 160);
    assert.equal(measure("episode", 200).h, 300);
    assert.equal(measure("cast", 160), cast);
  } finally {
    for (const key of Object.keys(mocks)) {
      if (saved[key]) Object.defineProperty(globalThis, key, saved[key]);
      else Reflect.deleteProperty(globalThis, key);
    }
    window.close();
  }
});

test("gallery samples share one layout and are removed on delivery or cancellation", () => {
  const { window } = new JSDOM();
  const host = window.document.body;
  const saved = Object.getOwnPropertyDescriptors(globalThis);
  let deliver: (() => void) | undefined;
  let reads = 0;
  const mocks = {
    document: window.document,
    getComputedStyle: window.getComputedStyle,
    ResizeObserver: class {
      constructor(callback: () => void) {
        deliver = callback;
      }
      observe() {}
      disconnect() {
        deliver = undefined;
      }
    },
  };
  try {
    Object.assign(globalThis, mocks);
    Object.defineProperties(window.HTMLElement.prototype, {
      offsetWidth: {
        get() {
          assert.equal(host.childElementCount, 2);
          reads++;
          return parseFloat(this.style.width);
        },
      },
      offsetHeight: { get: () => 120 },
    });
    const samples = [140, 240].map((width) => ({
      className: "flex",
      sample: <button style={{ width }} />,
    }));
    const cancel = measureSceneTracks(host, samples, () => assert.fail("cancelled"));
    assert.equal(host.querySelectorAll("[inert]").length, 2);
    cancel();
    assert.equal(host.childElementCount, 0);
    assert.equal(deliver, undefined);
    let widths: number[] | undefined;
    measureSceneTracks(host, samples, (sizes) => {
      widths = sizes?.map((size) => size.w);
    });
    assert.equal(reads, 0);
    (deliver as (() => void) | undefined)?.();
    assert.deepEqual(widths, [140, 240]);
    assert.equal(host.childElementCount, 0);
    assert.equal(reads, 2);
  } finally {
    for (const key of Object.keys(mocks)) {
      if (saved[key]) Object.defineProperty(globalThis, key, saved[key]);
      else Reflect.deleteProperty(globalThis, key);
    }
    window.close();
  }
});

test("nested CSS is measured once per surface and temporary nodes never fetch artwork", () => {
  const { window } = new JSDOM(
    "<style>.tile .name {color:rgb(4, 8, 16);font-size:14px;line-height:20px;text-transform:uppercase}</style>",
  );
  const host = window.document.body;
  let reads = 0;
  const saved = Object.getOwnPropertyDescriptors(globalThis);
  const mocks = {
    document: window.document,
    getComputedStyle(el: HTMLElement) {
      reads++;
      assert.equal(host.querySelector("img")?.hasAttribute("src"), false);
      const style = window.getComputedStyle(el);
      if (!style.opacity) style.opacity = "1";
      return style;
    },
    Path2D: class {
      rect(_x: number, _y: number, w: number) {
        widths.push(w);
      }
    },
  };
  const widths: number[] = [];
  try {
    Object.assign(globalThis, mocks);
    window.HTMLElement.prototype.getBoundingClientRect = function () {
      return {
        left: 0,
        top: 0,
        width: this.hasAttribute("data-scene-intrinsic") ? 42 : 160,
        height: this.hasAttribute("data-scene-intrinsic") ? 20 : 100,
      } as DOMRect;
    };
    const painted: string[] = [];
    const ctx = {
      canvas: { width: 160, height: 100 },
      save() {},
      restore() {},
      fill() {},
      clip() {},
      measureText: (text: string) => ({ width: text.length * 6 }),
      fillText(text: string) {
        painted.push(text);
      },
    } as unknown as CanvasRenderingContext2D;
    const draw = cardTemplates(host);
    draw(ctx, card("One"), null);
    const once = reads;
    assert.ok(once > 0);
    assert.equal(host.childElementCount, 0);
    draw(ctx, card("Two"), null);
    assert.equal(reads, once);
    assert.deepEqual(painted, ["ONE", "TWO"]);
    assert.equal(ctx.fillStyle, "rgb(4, 8, 16)");
    cardTemplates(host)(ctx, card("Three"), null);
    assert.equal(reads, once * 2);
    detailTemplates(host, "cast").templates(ctx, card("One"), null);
    detailTemplates(host, "episode").templates(ctx, card("Two"), null);
    assert.equal(reads, once * 4);
    detailTemplates(host, "cast").templates(ctx, card("Three"), null);
    assert.equal(reads, once * 4);
    assert.equal(painted.at(-1), "THREE");
    const award = (label: string) => (
      <button className="tile">
        <img alt="" />
        <span
          className="name"
          style={{ position: "absolute", textAlign: "start", left: 0, padding: "0px 4px" }}
          data-scene-intrinsic="badge"
        >
          {label}
        </span>
      </button>
    );
    draw(ctx, award("Dub"), null);
    const measured = reads;
    assert.equal(widths.at(-1), 26);
    draw(ctx, award("2025 Music"), null);
    assert.equal(widths.at(-1), 68);
    assert.equal(reads, measured);
    assert.equal(painted.at(-1), "2025 MUSIC");
    draw(ctx, award("An exceptionally long award that must wrap"), null);
    assert.ok(reads > measured);
    // Gallery logos are fitted to the content box, not the outer button.
    let crop: number[] = [];
    ctx.drawImage = (_img: CanvasImageSource, ...rect: number[]) => {
      crop = rect;
    };
    const logo = { naturalWidth: 200, naturalHeight: 100 } as HTMLImageElement;
    draw(ctx, <img alt="" style={{ objectFit: "contain", padding: 20 }} />, logo);
    assert.deepEqual(crop, [20, 20, 120, 60]);
    const portrait = { naturalWidth: 100, naturalHeight: 150 } as HTMLImageElement;
    draw(ctx, <img alt="" style={{ objectFit: "cover", objectPosition: "50% 0%" }} />, portrait);
    // The same 160 x 100 destination samples only the top 62.5 source
    // pixels. Bottom alignment takes the corresponding slice at y = 87.5.
    assert.deepEqual(crop, [0, 0, 100, 62.5, 0, 0, 160, 100]);
    draw(ctx, <img alt="" style={{ objectFit: "cover", objectPosition: "50% 100%" }} />, portrait);
    assert.deepEqual(crop, [0, 87.5, 100, 62.5, 0, 0, 160, 100]);
    const borders: number[][] = [];
    ctx.fillRect = (...rect: number[]) => {
      borders.push(rect);
    };
    draw(ctx, <img alt="" style={{ borderLeft: "1px solid red" }} />, portrait);
    assert.deepEqual(borders, [[0, 0, 1, 100]]);
  } finally {
    for (const key of Object.keys(mocks)) {
      if (saved[key]) Object.defineProperty(globalThis, key, saved[key]);
      else Reflect.deleteProperty(globalThis, key);
    }
    window.close();
  }
});

test("templates pick up transforms supplied by a theme without rewriting the probe", () => {
  const { window } = new JSDOM(
    "<style>.art {transform:matrix(2,0,0,2,0,0); transform-origin:0px 0px}</style>",
  );
  const saved = Object.getOwnPropertyDescriptors(globalThis);
  const widths: number[] = [];
  const scales: number[] = [];
  const mocks = {
    document: window.document,
    getComputedStyle(el: HTMLElement) {
      const style = window.getComputedStyle(el);
      if (!style.opacity) style.opacity = "1";
      return style;
    },
    DOMMatrixReadOnly: class {
      a = 1;
      b = 0;
      c = 0;
      d = 1;
      e = 0;
      f = 0;
      is2D = true;
      constructor(matrix?: string) {
        if (matrix) this.a = this.d = 2;
      }
      translate() {
        return this;
      }
      multiply() {
        return this;
      }
    },
    Path2D: class {
      rect(_x: number, _y: number, w: number) {
        widths.push(w);
      }
    },
  };
  try {
    Object.assign(globalThis, mocks);
    window.HTMLElement.prototype.getBoundingClientRect = function () {
      const isArt = this.className === "art";
      if (isArt) assert.equal(this.style.transform, "");
      return { left: 0, top: 0, width: isArt ? 80 : 160, height: 100 } as DOMRect;
    };
    const ctx = {
      canvas: { width: 160, height: 100 },
      save() {},
      restore() {},
      translate() {},
      fill() {},
      clip() {},
      transform(a: number) {
        scales.push(a);
      },
    } as unknown as CanvasRenderingContext2D;
    cardTemplates(window.document.body)(
      ctx,
      <button>
        <span className="art" />
      </button>,
      null,
    );
    assert.deepEqual(widths, [160, 40]);
    assert.deepEqual(scales, [2]);
  } finally {
    for (const key of Object.keys(mocks)) {
      if (saved[key]) Object.defineProperty(globalThis, key, saved[key]);
      else Reflect.deleteProperty(globalThis, key);
    }
    window.close();
  }
});

test("a moving strip cancels page translation while retaining its skew and counter-skew", () => {
  const matrix = { a: 1, b: 0, c: -0.25, d: 1, e: -720, f: 360 };
  const [a, b, c, d, e, f] = stripCardMatrix(matrix, 236, 172);
  const local = { a, b, c, d, e, f };
  assert.deepEqual(localCardBox(0, 0, 279, 172, local), { x: 0, y: 0, w: 236, h: 172 });
  // The nested caption is counter-skewed around its centre, so its
  // bounding box on screen is rectangular despite the moving parent.
  const child = { a: 1, b: 0, c: 0.25, d: 1, e: 0, f: 0 };
  assert.deepEqual(localCardBox(27.5, 92, 204, 68, local, child, 102, 34), {
    x: 16,
    y: 92,
    w: 204,
    h: 68,
  });
  assert.deepEqual(stripCardMatrix({ ...matrix, e: 1520, f: 30 }, 236, 172), [a, b, c, d, e, f]);
});

test("collage clips and counter-skewed images recover their layout without another DOM tree", () => {
  const identity = { a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 };
  const skew = { ...identity, c: -0.25, e: 6 };
  // Layout (20,10,80,100) skewed around its centre and shifted right six.
  assert.deepEqual(localCardBox(13.5, 10, 105, 100, identity, skew, 40, 50), {
    x: 20,
    y: 10,
    w: 80,
    h: 100,
  });
  // The child's opposite skew cancels the parent's, leaving a 1.5x image.
  const parent = { ...skew, e: 21 };
  const child = { ...identity, a: 1.5, c: 0.375, d: 1.5 };
  assert.deepEqual(localCardBox(6, -15, 120, 150, parent, child, 40, 50), {
    x: 20,
    y: 10,
    w: 80,
    h: 100,
  });
  assert.deepEqual(localCardBox(13.5, 10, 105, 100, parent), { x: 20, y: 10, w: 80, h: 100 });
  assert.deepEqual(
    localCardBox(5, 7, 12, 12, identity, { ...identity, b: 1, c: -1 }, 4, 2, {
      offsetWidth: 8,
      offsetHeight: 4,
    }),
    { x: 7, y: 11, w: 8, h: 4 },
  );
  assert.throws(
    () => localCardBox(0, 0, 100, 100, identity, { ...identity, b: 1, c: -1 }),
    /Ambiguous/,
  );
});

test("translated shadows retain CSS color and offset, skipping empty Tailwind rings", () => {
  assert.deepEqual(
    sceneShadow("rgba(0, 0, 0, 0) 0px 0px 0px 0px, rgba(0, 0, 0, 0.45) 0px 8px 28px 0px"),
    { color: "rgba(0, 0, 0, 0.45)", x: 0, y: 8, blur: 28 },
  );
  assert.deepEqual(sceneShadow("rgb(2, 8, 0) -2px 1.5px 4px"), {
    color: "rgb(2, 8, 0)",
    x: -2,
    y: 1.5,
    blur: 4,
  });
  assert.equal(sceneShadow("none"), undefined);
  assert.equal(sceneShadow("rgb(0, 0, 0) 0px 0px 4px 3px inset"), undefined);
});

test("poster outlines layer over the soft shadow with independent spread", () => {
  const layers = [
    "rgba(0, 0, 0, 0) 0px 0px 0px 0px",
    "rgba(60, 61, 63, 0.25) 0px 0px 0px 1px",
    "rgba(0, 0, 0, 0.5) 0px 4px 16px -6px",
    "rgb(1, 2, 3) 1px 3px 2px 0px inset",
  ].join(", ");
  assert.deepEqual(outerBoxShadows(layers), [
    { color: "rgba(0, 0, 0, 0.5)", x: 0, y: 4, blur: 16, spread: -6 },
    { color: "rgba(60, 61, 63, 0.25)", x: 0, y: 0, blur: 0, spread: 1 },
  ]);
  assert.equal(outerBoxShadows("none"), undefined);
});

test("inset lighting is distinct from the outer shadow on a poster", () => {
  const layers = "rgb(0, 0, 0) 0px 2px 8px 0px, rgba(0, 0, 0, 0.45) 0px 0px 100px 0px inset";
  assert.deepEqual(sceneShadow(layers, true), {
    color: "rgba(0, 0, 0, 0.45)",
    x: 0,
    y: 0,
    blur: 100,
  });
  assert.equal(sceneShadow(layers)?.blur, 8);
  assert.equal(sceneShadow("rgb(0, 0, 0) 0px 2px 8px 0px", true), undefined);
});

test("Big Picture search translates every card with artwork and with its missing-image fallback", () => {
  for (const kind of ["person", "collection", "manga", "channel", "addon"] as const) {
    for (const loaded of [false, true]) {
      const shape = (name: string, installed = false) =>
        cardShape(
          searchTemplate(kind, installed)(
            {
              meta: { type: "other", id: kind + ":" + name, name, description: "Description" },
              activate: () => {},
            },
            loaded,
          ),
        );
      const sample = shape("First");
      assert.equal(sample.key, shape("A much longer name").key, kind);
      assert.ok(sample.values.includes("First"));
      assert.equal(sample.key.includes('"img"'), loaded);
      if (kind === "addon") assert.notEqual(sample.key, shape("First", true).key);
      if (kind === "channel" && loaded) assert.match(sample.key, /object-contain/);
      if (kind === "person" && !loaded) assert.match(sample.key, /circle/);
    }
  }
});
