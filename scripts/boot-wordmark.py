#!/usr/bin/env python3
"""Draw the sidebar wordmark "Harb(o)r" as SVG outlines for the launch animation.

The splash runs before any web font loads, so index.html carries the word as outlines
(#hb-word-template). They mirror the label in src/chrome/sidebar.tsx: Fraunces, 44px, weight 500,
opsz 44 (Chromium's font-optical-sizing: auto), letter-spacing -0.025em (-1.1px) after every
character, line-height 1, "o" in an inline-block rotated 7deg about 50% 65% of its box. "Harb",
"o" and "r" are shaped separately, as the browser does across an inline-block. Ligatures are off,
as Blink turns them off when letter-spacing is not 0. The viewBox is the label's own box.

When that label changes, draw the outlines again and paste the SVG over #hb-word-template.
The font is the Fraunces latin woff2 that the Google Fonts stylesheet in index.html serves.

Usage: pip install uharfbuzz fonttools brotli
       python scripts/boot-wordmark.py <fraunces-latin.woff2> <out.svg>
"""
import io
import sys

import uharfbuzz as hb
from fontTools.pens.svgPathPen import SVGPathPen
from fontTools.pens.transformPen import TransformPen
from fontTools.ttLib import TTFont

SIZE = 44.0
SPACING = -0.025 * SIZE
AXES = {"wght": 500, "opsz": 44}
FEATURES = {"liga": False, "clig": False, "dlig": False, "hlig": False}


def num(v):
    r = round(v, 2)
    if r == 0:
        r = 0.0
    s = f"{r:.2f}".rstrip("0").rstrip(".")
    return s.replace("0.", ".", 1) if s.startswith("0.") else s.replace("-0.", "-.", 1)


def main(src, out):
    font_file = TTFont(src)
    version = font_file["name"].getDebugName(5)
    upem = font_file["head"].unitsPerEm
    os2 = font_file["OS/2"]
    assert os2.fsSelection & (1 << 7), "expects USE_TYPO_METRICS"
    raw = io.BytesIO()
    font_file.flavor = None
    font_file.save(raw)
    face = hb.Face(raw.getvalue())
    font = hb.Font(face)
    font.scale = (upem, upem)
    font.set_variations(AXES)
    px = SIZE / upem
    # Blink rounds ascent and descent to whole pixels; line-height 1 splits the rest evenly.
    ascent = round(os2.sTypoAscender * px)
    descent = round(-os2.sTypoDescender * px)
    baseline = (SIZE - (ascent + descent)) / 2 + ascent

    def shape(text):
        buf = hb.Buffer()
        buf.add_str(text)
        buf.guess_segment_properties()
        hb.shape(font, buf, FEATURES)
        return list(zip(buf.glyph_infos, buf.glyph_positions))

    def draw(run, x0):
        pen = SVGPathPen(None, ntos=num)
        x = x0
        for info, pos in run:
            gx = x + pos.x_offset * px
            gy = baseline - pos.y_offset * px
            font.draw_glyph_with_pen(info.codepoint, TransformPen(pen, (px, 0, 0, -px, gx, gy)))
            x += pos.x_advance * px + SPACING
        return pen.getCommands(), x

    harb, x = draw(shape("Harb"), 0.0)
    o_start = x
    o_path, x = draw(shape("o"), x)
    o_box = x - o_start
    r_path, width = draw(shape("r"), x)
    cx, cy = o_start + o_box / 2, 0.65 * SIZE
    svg = (
        f'<svg id="hb-word-template" viewBox="0 0 {num(width)} 44" fill="currentColor">'
        f"<!-- Fraunces {version}, wght 500, opsz 44, 44px; scripts/boot-wordmark.py "
        f"(uharfbuzz {hb.__version__}) -->"
        f'<g id="hb-word-glyphs"><path d="{harb}{r_path}"/>'
        f'<path transform="rotate(7 {num(cx)} {num(cy)})" d="{o_path}"/></g></svg>'
    )
    open(out, "w").write(svg)
    print(f"width {width:.3f}px baseline {baseline}px o-box {o_box:.3f}px bytes {len(svg)}")


if __name__ == "__main__":
    main(sys.argv[1], sys.argv[2])
