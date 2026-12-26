import assert from "node:assert/strict";
import test from "node:test";
import * as React from "react";
import * as ReactDOM from "react-dom";
import { cssRules } from "./helpers/css-rules.ts";
import { evaluateModule, withDomPage } from "./helpers/module-dom.ts";
import { kawaiiCss } from "../src/lib/theme-kawaii.ts";
import * as filters from "../src/lib/streams/custom-filters.ts";
import * as sharing from "../src/lib/social/watch-sharing.ts";

const h = React.createElement;
const t = (key) => key;
const nothing = new Proxy({}, { get: (_, key) => (key === "__esModule" ? true : () => null) });
/** The module's own code, with every import that is not listed drawing nothing. */
const load = (file, mocks = {}) =>
  evaluateModule(
    file,
    new Proxy(
      { "react-dom": ReactDOM, "@/lib/i18n": { useT: () => t }, ...mocks },
      { has: () => true, get: (own, key) => own[key] ?? nothing },
    ),
  );
const settings = (values) => ({
  "@/lib/settings": { useSettings: () => ({ settings: values, update: () => {} }) },
});
const clickText = (text) => async (page) => {
  const button = [...page.document.querySelectorAll("button")].find((b) =>
    (b.getAttribute("aria-label") ?? b.textContent).includes(text),
  );
  await page.act(() => button.click());
};

const LIVE = "Share live watching status";
const NO_TITLES = [];
const PLAIN = { id: "1", name: "Mine", items: [{ id: "tt1", type: "movie", name: "Dune" }] };
const NUMBERED = { ...PLAIN, numbered: true };

/** Each switch that is drawn by hand: how many there are, and the page that shows them. */
const SWITCHES = {
  "options of the home page": [
    4,
    (on) =>
      h(load("src/views/home/customize-bar.tsx").CustomizeBar, {
        editMode: true,
        customization: {
          order: [],
          hidden: [],
          renamed: {},
          playButtonSquare: on,
          secondaryMoreInfo: on,
          cwTop: on,
          addonNames: on,
        },
        onTogglePlaySquare() {},
        onToggleMoreInfo() {},
        onToggleCwTop() {},
        onToggleAddonNames() {},
      }),
    clickText("Options"),
  ],
  "stream filter": [
    2,
    (on) =>
      h(
        load("src/views/play-picker/filter-builder.tsx", {
          "@/lib/streams/custom-filters": filters,
          "../settings/kit": {
            ...nothing,
            ModalButton: () => null,
            SettingsModal: ({ children }) => children,
          },
        }).FilterBuilder,
        {
          open: true,
          initial: { ...filters.newCustomFilter("mine"), requireHdr: on, cachedOnly: on },
          onSave() {},
          onClose() {},
        },
      ),
  ],
  "cursors in a room": [
    1,
    (on) =>
      h(
        load("src/components/together-modal.tsx", {
          ...settings({ togetherShareCursors: on }),
          "@/lib/knob-anim": { useKnobAnim: () => "" },
          "@/lib/profiles": { useProfiles: () => ({}) },
          "@/lib/together/provider": {
            useTogether: () => ({
              enabled: true,
              snapshot: { state: "joined", room: "ABCD", participants: [], hostClientId: "me" },
              chat: [],
              displayName: "",
              clientId: "me",
            }),
          },
          "@/lib/together/use-self-identity": { useSelfIdentity: () => ({}) },
          "@/lib/view": { useView: () => ({}) },
          "@/lib/listen-together/provider": { useListenTogether: () => ({ suggestions: [] }) },
        }).TogetherPopover,
      ),
  ],
  "chat history in a room": [
    1,
    (on) =>
      h(
        load("src/components/together-modal/chat-history-toggle.tsx", {
          ...settings({ togetherChatHistoryOpen: on }),
          "@/lib/knob-anim": { useKnobAnim: () => "" },
        }).ChatHistoryToggle,
      ),
  ],
  "rules of a room": [
    3,
    (on) => {
      const { GuestPickToggle, AutoStartToggle, HostOnlyToggle } = load(
        "src/components/together-modal/guest-pick-toggle.tsx",
        {
          ...settings({
            togetherGuestsPick: on,
            togetherAutoStart: on,
            togetherHostOnlyControls: on,
          }),
          "@/lib/knob-anim": { useKnobAnim: () => "" },
        },
      );
      return h("div", null, h(GuestPickToggle), h(AutoStartToggle), h(HostOnlyToggle));
    },
  ],
  "embedded subtitle styles": [
    1,
    (on) =>
      h(
        load("src/components/player/sub-style-bar/advanced-menu.tsx", {
          ...settings({ subAssOverride: on ? "force" : "no" }),
          "@/lib/player/sub-style": { isAssLookMode: (mode) => mode === "no" },
        }).AdvancedMenu,
      ),
    clickText("More subtitle options"),
  ],
  "filters of the stream list": [
    3,
    (on) =>
      h(
        load("src/components/player/stream-switcher/filters-menu.tsx", {
          "@/lib/streams/source-sort": { SOURCE_SORTS: [] },
          "@/views/play-picker/source-sort-menu": { useSourceSortLabel: () => t },
          "./lang-utils": { abbreviateLanguages: (langs) => langs.join() },
        }).FiltersMenu,
        {
          filters: {
            mode: "both",
            quality: "all",
            source: "all",
            addon: "all",
            qualityOptions: [],
            sourceOptions: [],
            addonOptions: [],
            tech: [],
            customFilters: [],
            hasDebrid: true,
            uncachedHidden: 1,
            preferredLangs: ["en"],
            langHidden: 1,
            rejectedCount: 1,
            cachedOnly: on,
            filterToPreferred: on,
            showFlagged: on,
          },
        },
      ),
    clickText("Filters"),
  ],
  shaders: [
    1,
    (on) =>
      h(
        load("src/components/player/transport/shader-menu.tsx", {
          ...settings({ playerShaders: { one: { dir: "one", enabled: on } } }),
          "@/lib/player/anime4k-modes": { ANIME4K_MODES: [] },
          "@/lib/player/shader-catalog": { SHADER_CATALOG: [{ id: "one", name: "One" }] },
          "../menu-side": { useMenuSide: () => ({ measure() {} }) },
          "@/lib/player/overlay-dismiss": {
            watchOutsideMouseDown: () => () => {},
            watchMenuDismiss: () => () => {},
          },
          "./tooltip": { Tooltip: ({ children }) => children },
        }).ShaderMenu,
        { mode: "off", onMode() {}, anime4kAvailable: false },
      ),
    clickText("Shaders"),
  ],
  "auto-skip": [
    5,
    (on) =>
      h(
        load("src/components/player/transport/skip-toggle-btn.tsx", {
          ...settings({
            adSkipEnabled: true,
            autoSkipIntro: on,
            autoSkipRecap: on,
            autoSkipOutro: on,
            autoSkipAd: on,
          }),
          "../menu-side": { useMenuSide: () => ({ measure() {} }) },
          "@/lib/player/overlay-dismiss": {
            watchOutsideMouseDown: () => () => {},
            watchMenuDismiss: () => () => {},
          },
          "./tooltip": { Tooltip: ({ children }) => children },
        }).AutoSkipMenu,
      ),
    clickText("Auto-skip"),
  ],
  "customization of a group": [
    1,
    (on) =>
      h(
        load("src/views/group/group-customizer.tsx", {
          "@/views/profile/customization/customization-types": { SUGGESTED_FONTS: [] },
        }).GroupCustomizer,
        { detail: { id: "1", customEnabled: on }, onApply() {} },
      ),
  ],
  "watched movies in Surprise me": [
    1,
    (on) => {
      const storage = { getItem: () => String(on), setItem() {} };
      Object.defineProperty(globalThis, "localStorage", { value: storage, configurable: true });
      const ids = new Set();
      return h(
        load("src/views/discover/surprise-me.tsx", {
          ...settings({}),
          "@/lib/view": { useView: () => ({}) },
          "@/lib/auth": { useAuth: () => ({}) },
          "@/lib/feed/external-watched": {
            subscribeExternalWatched: () => () => {},
            externalWatchedIds: () => ids,
          },
          "./surprise-me-filter": {
            filterSurprisePool: (pool) => pool,
            reconcileSurpriseTiles: (tiles) => tiles,
          },
        }).SurpriseMe,
        { pool: NO_TITLES },
      );
    },
  ],
  "numbers in a collection": [
    1,
    (on) =>
      h(
        load("src/views/collections/community-editor.tsx", {
          ...settings({}),
          "@/lib/context-menu": { useContextMenu: () => ({}) },
          "@/lib/collections": {
            ...nothing,
            MAX_COLLECTION_ITEMS: 10,
            MAX_COLLECTION_TAGS: 10,
            useCollection: () => (on ? NUMBERED : PLAIN),
          },
        }).CommunityCollectionEditor,
        { id: "1", onBack() {}, onViewPage() {} },
      ),
  ],
  "a manga extension": [
    1,
    (on) =>
      h(load("src/views/manga/manga-sources-panel/extensions/plugin-row.tsx").PluginRow, {
        manifest: { id: "1", name: "MangaDex", version: "1", lang: "en" },
        repoUrl: "",
        installed: { id: "1", version: "1", enabled: on },
      }),
  ],
  "the profile": [
    5,
    (on, isPublic = !on) =>
      h(
        load("src/views/profile/profile-settings.tsx", {
          ...settings({ shareWatchPresence: on, showSimklCard: on, showLetterboxdCard: on }),
          "@/lib/together/provider": { useTogether: () => ({}) },
          "@/lib/profiles": { useProfiles: () => ({}) },
          "@/lib/social/dm-preferences": { useDmPrefs: () => ({}) },
          "@/lib/social/profile-audio": { audioTimes: () => ({}), parseProfileAudio: () => null },
          "@/lib/social/watch-sharing": { ...sharing, useSharesWatchActivity: () => true },
          "./shown-badges-picker": { pickableBadges: () => [] },
        }).ProfileSettings,
        {
          summary: { handle: "me", private: !isPublic, showJoinDate: on, shareActivity: on },
          onClose() {},
          onSaved() {},
        },
      ),
    clickText("Privacy"),
    (button) => button.getAttribute("aria-label") !== LIVE,
  ],
  // It needs a public profile, so it is never on together with the switch for a private one.
  "live watching in the profile": [
    1,
    (on) => SWITCHES["the profile"][1](on, true),
    clickText("Privacy"),
    (button) => button.getAttribute("aria-label") === LIVE,
  ],
  "the next episode's download": [
    1,
    (on) =>
      h(
        load("src/components/player/episode-panel/pre-download-next.tsx", {
          ...settings({ autoPreDownloadNextEpisode: on }),
          "@/lib/download/downloads-store": { downloadsSnapshot: () => [] },
          "./pre-download-retry": { isManuallyStoppedForAutoPreDownload: () => true },
        }).PreDownloadNextEpisode,
        {
          meta: { id: "tt1", type: "series", name: "Dark" },
          episode: { season: 1, episode: 2 },
          onToast() {},
        },
      ),
  ],
  "a kids profile": [
    1,
    (on) =>
      h(load("src/components/profile-picker/kid-toggle.tsx").KidToggle, {
        kid: on ? { age: 7 } : null,
        value: on ? { age: 7 } : null,
        onChange() {},
      }),
  ],
};

/** The page's switches in one state, read before the page is gone. */
async function read(name, on, look) {
  const [count, element, open, wanted = () => true] = SWITCHES[name];
  let seen;
  await withDomPage(async (page) => {
    page.window.HTMLElement.prototype.scrollTo = () => {};
    await page.render(element(on));
    await open?.(page);
    const tracks = [...page.document.querySelectorAll("button, button *")].filter(
      (el) =>
        el.classList.contains("rounded-full") &&
        [...el.classList].some((c) => c.startsWith("transition-colors")) &&
        el.children.length === 1 &&
        el.firstElementChild.classList.contains("rounded-full"),
    );
    seen = tracks
      .filter((track) => wanted(track.closest("button")))
      .map((track) => look(track, page));
  });
  assert.equal(seen.length, count, `${name}: switches found`);
  return seen;
}

const nameOf = (button, { document }) =>
  button.getAttribute("aria-label") ??
  (document.getElementById(button.getAttribute("aria-labelledby")) ?? button).textContent;

test("every switch drawn by hand says that it is one, what it switches and whether it is on", async (t) => {
  for (const name of Object.keys(SWITCHES)) {
    await t.test(name, async () => {
      for (const on of [false, true]) {
        const buttons = await read(name, on, (track, page) => {
          const button = track.closest("button");
          return {
            role: button.getAttribute("role"),
            checked: button.getAttribute("aria-checked"),
            pressed: button.getAttribute("aria-pressed"),
            named: !!nameOf(button, page)?.trim(),
          };
        });
        for (const button of buttons) {
          assert.deepEqual(button, {
            role: "switch",
            checked: String(on),
            pressed: null,
            named: true,
          });
        }
      }
    });
  }
});

test("Kawaii paints the switch and its knob, not the row around it", async (t) => {
  // Four rules: the track and its knob, and each of them once more for on.
  const paints = cssRules(kawaiiCss)
    .map((rule) => rule.selectors)
    .filter((all) => all.some((s) => /\.hset-switch( > span)?$/.test(s) && !s.includes(":focus")));
  assert.equal(paints.length, 4);
  for (const name of Object.keys(SWITCHES)) {
    await t.test(name, async () => {
      for (const selectors of paints) {
        const onKnob = selectors.every((s) => s.endsWith(" > span"));
        const painted = selectors.filter((s) => s.includes('[role="switch"]')).join(", ");
        const seen = await read(name, true, (track) => {
          const button = track.closest("button");
          const drawn = [button, ...button.querySelectorAll("*")].filter((el) =>
            el.matches(painted),
          );
          return drawn.length === 1 && drawn[0] === (onKnob ? track.firstElementChild : track);
        });
        assert.ok(seen.length > 0 && seen.every(Boolean), painted);
      }
    });
  }
});

const PX = /^-?\[?([\d.]+)(px)?\]?$/;
const px = (value) => {
  const [, number, unit] = PX.exec(value);
  return Number(number) * (unit ? 1 : 4);
};
/** Where the knob stands, in px to the right of the side where a line of text begins. */
function place(track, rtl) {
  const knob = track.firstElementChild;
  // A button centres what has no place of its own, so there the knob needs a side to start from.
  if (track.tagName === "BUTTON" && !track.classList.contains("inline-flex"))
    assert.match(knob.className, /(^| )(start|left)-/);
  const toEnd = rtl ? -1 : 1;
  let x = track.classList.contains("justify-end") ? 16 * toEnd : 0;
  const move = {};
  for (const name of knob.classList) {
    const [, variant, minus, side, value] =
      /^(rtl:)?(-?)(translate-x|start|left)-(.+)$/.exec(name) ?? [];
    if (!side || (variant && !rtl)) continue;
    const by = px(value) * (minus ? -1 : 1);
    if (side === "start") x += by * toEnd;
    else if (side === "left") x += by;
    else if (variant || !("rtl" in move)) move[variant ? "rtl" : "all"] = by;
  }
  return x + (move.rtl ?? move.all ?? 0);
}

test("the knob of a switch goes to the end of the line when it is on, in Arabic to the left", async (t) => {
  for (const name of Object.keys(SWITCHES)) {
    await t.test(name, async () => {
      const at = (track) => [place(track, false), place(track, true)];
      const off = await read(name, false, at);
      const on = await read(name, true, at);
      off.forEach(([ltr, rtl], i) => {
        const right = on[i][0] - ltr;
        assert.ok(right > 0, `${name} ${i}: ${right}`);
        assert.equal(on[i][1] - rtl, -right, `${name} ${i} in Arabic`);
      });
    });
  }
});
