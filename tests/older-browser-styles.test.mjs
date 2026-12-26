import test from "node:test";
import assert from "node:assert/strict";
import postcss from "postcss";
import {
  compactLayerPadding,
  compileClassTokens,
  deferGameRules,
  removeNativeStyles,
  combineTransforms,
  expandSelectors,
} from "../scripts/older-browser-styles.mjs";

test("webOS narrows token invalidation without changing theme matching", () => {
  const root = postcss.parse(
    '@media (min-width:1px){div[class~=inset-x-0] [class~="bg-white/[0.18]"], :not([class~="2xl:dark"]) > span { color:red }}' +
      '[class*="mt-6"], [class~="Foo" i], [class~=foo s], [class~="a b"], [class~=""], [x|class~=bar] { color:blue }',
  );
  const unchanged = root.last.selector;
  compileClassTokens(root);
  assert.equal(
    root.first.first.selector,
    "div.inset-x-0 .bg-white\\/\\[0\\.18\\], :not(.\\32xl\\:dark) > span",
  );
  assert.equal(root.last.selector, unchanged);
});

test("webOS drops native OS branches without changing shared or negated selectors", () => {
  const root = postcss.parse(`
    html[data-os=linux] [data-harbor-library] * { color: red }
    @media (min-width: 700px) {
      html[data-harbor-backdrop][data-os="macos"] body, html[data-os=web] body { color: green }
    }
    html:not([data-os=android]) button { color: blue }
    html[data-os=windows] .panel, :is([data-os=android], .shared) { color: pink }
  `);
  removeNativeStyles(root);
  const selectors = [];
  root.walkRules((rule) => {
    selectors.push(rule.selector);
  });
  assert.deepEqual(selectors, [
    "html[data-os=web] body",
    "html:not([data-os=android]) button",
    ":is([data-os=android], .shared)",
  ]);
});

test("legacy gradient directions preserve the theme stops and surrounding media query", () => {
  const root = postcss.parse(
    "@media (min-width:900px){.hero{--tw-gradient-position:to bottom right in oklab!important;--tw-gradient-from:var(--canvas);background-image:linear-gradient(var(--tw-gradient-stops))}.other{--tw-gradient-position:20deg}}",
  );
  combineTransforms(root);
  const [modern, fallback, other] = root.first.nodes;
  assert.equal(modern.first.value, "to bottom right in oklab");
  assert.match(fallback.params, /^not .*linear-gradient.*in oklab/);
  assert.equal(fallback.first.selector, ".hero");
  assert.equal(fallback.first.nodes.length, 1);
  assert.equal(fallback.first.first.value, "to bottom right");
  assert.equal(fallback.first.first.important, true);
  assert.equal(other.first.value, "20deg");
});

test("webOS retains backdrop blur and honors explicit filter overrides", () => {
  const root = postcss.parse(
    ".glass{-webkit-backdrop-filter:blur(20px)}.flat{-webkit-backdrop-filter:blur(1px);backdrop-filter:none}",
  );
  combineTransforms(root);
  assert.equal(root.first.last.prop, "backdrop-filter");
  assert.equal(root.first.last.value, "blur(20px)");
  assert.equal(root.nodes[1].nodes.length, 2);
  assert.equal(root.nodes[1].last.value, "none");
});

test("old webOS composes translation, rotation and focus zoom without changing modern CSS", () => {
  const css =
    ".panel{--tw-translate-y:100%;translate:var(--tw-translate-x) var(--tw-translate-y)}" +
    "@media (min-width: 800px){.panel:hover{--tw-scale-x:105%;scale:var(--tw-scale-x) 105%;rotate:90deg;transition-property:opacity,scale}}";
  const root = postcss.parse(css);
  combineTransforms(root);
  assert.equal(root.toString().slice(0, css.length), css);
  const fallback = root.last;
  assert.equal(fallback.params, "not (translate: 0)");
  const declarations = {};
  fallback.walkDecls((decl) => {
    declarations[decl.prop] = decl.value;
  });
  assert.equal(
    declarations["--harbor-translate"],
    "translate(var(--tw-translate-x),var(--tw-translate-y))",
  );
  assert.equal(declarations["--harbor-scale"], "scale(var(--tw-scale-x),1.05)");
  assert.equal(declarations["--tw-scale-x"], "1.05");
  assert.equal(declarations["--harbor-rotate"], "rotate(90deg)");
  assert.match(declarations.transform, /--harbor-translate.*--harbor-rotate.*--harbor-scale/);
  assert.equal(declarations["transition-property"], "opacity,scale,transform");
  assert.equal(fallback.last.name, "media");
  assert.equal(fallback.last.first.selector, ".panel:hover");
});

test("legacy keyframes retain opacity and interpolate transform functions", () => {
  const root = postcss.parse(
    "@keyframes rise {from {opacity:0;translate:0 calc(var(--size) * .5);scale:.8}to{opacity:1;translate:none;scale:1}}",
  );
  combineTransforms(root);
  const frames = root.last.last;
  assert.equal(frames.name, "keyframes");
  assert.equal(frames.first.first.prop, "opacity");
  assert.equal(frames.first.last.value, "translate(0,calc(var(--size) * .5)) scale(.8)");
  assert.equal(frames.last.last.value, "translate(0) scale(1)");
});

test("legacy selectors follow group states without changing the real selector or its media scope", () => {
  const root = postcss.parse(
    "@media (hover:hover){.art:is(:where(.group):hover *):not(#pad){opacity:1}}" +
      ".panel :is(button,a):is(:hover,:focus-visible){color:red}" +
      '.tile:is(:where(.group)[data-bp-focus="true"] *){opacity:1}' +
      ".group:hover{opacity:0}",
  );
  const original = root.toString();
  const legacy = expandSelectors(root);
  assert.equal(root.toString(), original);
  assert.equal(legacy.params, "not selector(:is(*))");
  assert.equal(legacy.first.params, "(hover:hover)");
  assert.equal(legacy.first.first.selector, ".group:hover .art:not(#pad)");
  const selectors = [];
  legacy.walkRules((rule) => {
    selectors.push(...rule.selectors);
  });
  assert.deepEqual(
    selectors.sort(),
    [
      ".group:hover .art:not(#pad)",
      ".panel button:hover",
      ".panel button:focus-visible",
      ".panel a:hover",
      ".panel a:focus-visible",
      '.group[data-bp-focus="true"] .tile',
    ].sort(),
  );
});

test("legacy selector expansion skips relational shapes it cannot express", () => {
  const root = postcss.parse(
    ".tile:has(.x):is(:hover,:focus){opacity:1}.tile:is(.a + .b){color:red}",
  );
  assert.equal(expandSelectors(root).nodes.length, 0);
});

test("webOS trims empty layer ranks but preserves ties, ID overrides and selector groups", () => {
  const pad = ":not(#\\#)";
  const root = postcss.parse(
    "#abc{display:flex}.a" +
      pad.repeat(4) +
      "::before,#b" +
      pad.repeat(4) +
      "{display:none}.c" +
      pad.repeat(5) +
      "{display:grid!important}@media (hover:hover){.d" +
      pad.repeat(10) +
      ":hover{display:inline}}",
  );
  compactLayerPadding(root);
  assert.equal(root.nodes[1].selector, ".a" + pad.repeat(2) + "::before,#b" + pad.repeat(2));
  assert.equal(root.nodes[2].selector, ".c" + pad.repeat(3));
  assert.equal(root.last.first.selector, ".d" + pad.repeat(4) + ":hover");
});

test("the TV startup sheet defers only selectors confined to Games", () => {
  const root = postcss.parse(
    ".games-item span,.games-detail button{color:red}.games-library-back{display:flex}" +
      "@media (hover:hover){.games-sale:hover svg{opacity:1}.games-card,.card{color:white}}" +
      ".game-dock-row{display:grid}body:not(.games-view) button{color:blue}",
  );
  deferGameRules(root);
  assert.equal(
    root.toString(),
    ".games-library-back{display:flex}@media (hover:hover){.games-card,.card{color:white}}" +
      ".game-dock-row{display:grid}body:not(.games-view) button{color:blue}",
  );
});

test("game companions defer together while shared buttons and partial prefixes stay available", () => {
  const root = postcss.parse(
    ".mc-instance-card button,.pokemon-map img{display:none}" +
      ".league:hover span,.league-tier button{color:red}" +
      ".leaguewide,.pokemonball,.mc-avatar,.music-player button{color:white}" +
      ".pokemon:not(#\\#) *{margin:0}.league-table,.games-library-back{display:flex}",
  );
  deferGameRules(root);
  assert.equal(
    root.toString(),
    ".leaguewide,.pokemonball,.mc-avatar,.music-player button{color:white}" +
      ".league-table,.games-library-back{display:flex}",
  );
});
