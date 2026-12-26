import { useEffect, useRef, type RefObject } from "react";
import { shouldHandleGlobalKeyboardEvent } from "@/lib/hotkeys";
import { isTvBuild } from "@/lib/platform";
import { SFX } from "@/lib/sfx";
import { isModalOverlayOpen, modalOverlayClose } from "@/lib/modal-overlay";
import { stableCardNavigationRect } from "@/lib/poster-backdrop-expansion";
import { closeTopBackLayer, isRelayedEscape, topBackLayer } from "./back-layer";
import { modalSelector, navigationSurfaces } from "./keyboard-navigation/surfaces";
import { adjacentPoster } from "./keyboard-navigation/poster-grid";
import { centerWebOsShelf, revealWebOsCard } from "./keyboard-navigation/webos-scroll";
import { navOwnsFocus } from "./keyboard-navigation/geometry";

export type Dir = "up" | "down" | "left" | "right";

const SELECTOR = [
  "a[href]",
  "details > summary",
  "button:not([disabled])",
  'input:not([disabled]):not([type="hidden"])',
  "select:not([disabled])",
  "textarea:not([disabled])",
  '[tabindex]:not([tabindex="-1"])',
  '[contenteditable="true"]',
  '[data-focusable="true"]',
].join(", ");

const KEY_TO_DIR: Record<string, Dir> = {
  ArrowUp: "up",
  ArrowDown: "down",
  ArrowLeft: "left",
  ArrowRight: "right",
  Up: "up",
  Down: "down",
  Left: "left",
  Right: "right",
  w: "up",
  W: "up",
  s: "down",
  S: "down",
  a: "left",
  A: "left",
  d: "right",
  D: "right",
};

const CODE_TO_DIR: Record<string, Dir> = {
  ArrowUp: "up",
  ArrowDown: "down",
  ArrowLeft: "left",
  ArrowRight: "right",
  KeyW: "up",
  KeyS: "down",
  KeyA: "left",
  KeyD: "right",
};

const KEYCODE_TO_DIR: Record<number, Dir> = {
  38: "up",
  40: "down",
  37: "left",
  39: "right",
  19: "up",
  20: "down",
  21: "left",
  22: "right",
  87: "up",
  83: "down",
  65: "left",
  68: "right",
};

const CENTER_KEYCODES = new Set([13, 23, 32]);
const BACK_KEYCODES = new Set([27, 4, 461, 10009, 166]);
const BACK_KEYS = new Set(["Escape", "Esc", "BrowserBack", "GoBack", "Back"]);

const LOCAL_KEYBOARD_SELECTOR = [
  // Embedded surfaces handle their own keys; shadow DOM retargets events to their host.
  "[data-local-keyboard]",
  '[role="listbox"]',
  '[role="menu"]',
  '[role="grid"]',
  '[role="tree"]',
  '[role="tablist"]',
].join(", ");

/** Fields without text, whose value the browser changes with the arrow keys. */
const ARROW_FIELD_SELECTOR = ["range", "radio", "checkbox", "number", "color", "date", "time"]
  .map((type) => `input[type="${type}"]:not([disabled])`)
  .join(", ");
/** Left and right set the value, or move inside the field. */
const SIDEWAYS_FIELD_SELECTOR = 'input[type="range"], input[type="date"], input[type="time"]';

/** Focusable only so that they can be scrolled or carry a menu; Enter does nothing on them. */
const BOX_SELECTOR = '[role="tabpanel"], [role="region"], [role="group"]';

const AXIS_TOLERANCE = 24;

let activeSearchEditEl: HTMLElement | null = null;
let navEnabled = false;
let focusStylesInjected = false;
let hasTvNavigationIntent = false;

let lastFocusedEl: HTMLElement | null = null;
let hoveredEl: HTMLElement | null = null;
let suppressFocusScroll = false;
function reflectCardFocus() {
  if (typeof document === "undefined") return;
  const active = document.activeElement;
  const ring =
    lastFocusedEl?.isConnected && lastFocusedEl.getAttribute("data-tv-focused") === "true"
      ? lastFocusedEl
      : null;
  const onCard =
    (active instanceof HTMLElement && active.hasAttribute("data-focused-card")) ||
    (ring?.hasAttribute("data-focused-card") ?? false);
  document.documentElement.toggleAttribute("data-card-focused", onCard);
}

export function tvFocus(el: HTMLElement) {
  focusElement(el);
}

export function tvHover(el: HTMLElement | null) {
  clearTvFocusRing();
  hoveredEl = el;
}

function borrowRadius(el: HTMLElement) {
  // Focus restore can target top-level containers (e.g. <body> when search
  // closes). Never reshape the page itself; drop any stale inline radius.
  if (el === document.body || el === document.documentElement) {
    el.style.borderRadius = "";
    return;
  }
  const existing = el.style.borderRadius || getComputedStyle(el).borderRadius;
  if (existing && existing !== "0px") return;

  // Media cards and focused movie cards
  if (
    el.matches("[data-media-card], [data-movie-card], [data-focused-card], .media-card") ||
    el.closest("[data-media-card], [data-focused-card]")
  ) {
    const rootRadius = getComputedStyle(document.documentElement)
      .getPropertyValue("--poster-radius")
      .trim();
    el.style.borderRadius = rootRadius || "12px";
    return;
  }

  // Check child elements (e.g. poster container, thumbnail, preview anchor)
  const child = el.querySelector<HTMLElement>(
    ".harbor-poster, [data-preview-anchor], img, [class*='rounded']",
  );
  if (child) {
    const childRadius = getComputedStyle(child).borderRadius;
    if (childRadius && childRadius !== "0px") {
      el.style.borderRadius = childRadius;
      return;
    }
  }

  // Check parent
  const parent = el.parentElement;
  if (parent) {
    const radius = getComputedStyle(parent).borderRadius;
    if (radius && radius !== "0px") {
      el.style.borderRadius = radius;
      return;
    }
  }

  // Fallback for interactive buttons/links so focus ring is never sharp square
  if (el.matches("button, a, [role='button']")) {
    el.style.borderRadius = "8px";
  }
}

type InputModality = "pointer" | "keys";

/**
 * null until the first user input: TV/HTPC boots keep the focus ring visible,
 * while mouse/scroll activity switches to pointer modality and hides TV visuals.
 */
let inputModality: InputModality | null = null;
let lastPointerMoveX: number | null = null;
let lastPointerMoveY: number | null = null;

/** Mirror modality on <html> so injected TV ring styles can be scoped to it. */
function reflectModalityAttr() {
  if (typeof document === "undefined" || !inputModality) return;
  document.documentElement.setAttribute("data-input-modality", inputModality);
}

function setKeysModality() {
  if (inputModality === "keys") return;
  inputModality = "keys";
  reflectModalityAttr();
  window.dispatchEvent(new Event("harbor:input-modality"));
}

function setPointerModality() {
  if (inputModality === "pointer") return;
  inputModality = "pointer";
  reflectModalityAttr();

  // Mouse users get native focus behavior: drop TV rings and un-arm any
  // read-only nav-mode text fields so they type like normal inputs.
  clearTvFocusRing();
  document.querySelectorAll<HTMLElement>('[data-search-nav-mode="true"]').forEach((field) => {
    clearSearchNavMode(field);
  });

  // A control focused by TV navigation can still match :focus-visible after its
  // TV marker is removed. Drop that stale focus so pointer movement does not
  // replace the inset TV ring with the regular outer keyboard outline.
  const active = document.activeElement instanceof HTMLElement ? document.activeElement : null;
  if (active && !isEditable(active) && !isLocallyManaged(active)) active.blur();
  window.dispatchEvent(new Event("harbor:input-modality"));
}

export function advanceFocus(el: HTMLElement, dir?: Dir) {
  const active = document.activeElement;
  if (!(active instanceof HTMLElement) || !navOwnsFocus(active)) {
    el.focus({ preventScroll: true });
    return;
  }
  if (dir) SFX.navigate(dir, getSoundType(el));
  focusElement(el);
}

export function captureFocusReturn(): () => void {
  const el = document.activeElement instanceof HTMLElement ? document.activeElement : null;
  const ring = !!el && navOwnsFocus(el);
  return () => {
    if (!el || !el.isConnected) return;
    if (ring) focusElement(el);
    else el.focus({ preventScroll: true });
  };
}

/** Scroll/layout can synthesize pointermove without motion — require real movement. */
function notePointerMove(x: number, y: number) {
  const moved = lastPointerMoveX !== null && (x !== lastPointerMoveX || y !== lastPointerMoveY);
  lastPointerMoveX = x;
  lastPointerMoveY = y;
  if (moved) setPointerModality();
}

function isEditable(el: HTMLElement | null) {
  if (!el) return false;
  const tag = el.tagName;
  return tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT" || el.isContentEditable;
}

/**
 * Fields that use HTPC search-edit mode (Enter arms caret typing).
 * Prefer type/role/inputmode — not translated label text.
 */
export function isSearchLikeField(el: HTMLElement | null) {
  if (!el) return false;

  if (el instanceof HTMLTextAreaElement) return true;
  if (!(el instanceof HTMLInputElement)) return false;

  const type = (el.getAttribute("type") || "text").toLowerCase();
  const role = (el.getAttribute("role") || "").toLowerCase();
  const inputMode = (el.getAttribute("inputmode") || "").toLowerCase();

  // Home search commonly uses type="search", while Settings search may use
  // type="text". Treat text-entry fields as TV edit fields so navigation only
  // focuses them; typing starts after Enter, Space, or remote Select.
  const textEntryTypes = new Set(["text", "search", "email", "url", "tel", "password"]);

  return (
    textEntryTypes.has(type) ||
    role === "searchbox" ||
    inputMode === "search" ||
    inputMode === "text"
  );
}

/** Unseen until the mouse is near; index.css shows it while the focus is on it. */
const WAITS_FOR_MOUSE = '.opacity-0[class*="group-hover"][class*=":opacity-100"]';

/** Whether a button that waits for the mouse lies on another stop, as "Remove" does on a card. */
function liesOnAnother(el: HTMLElement): boolean {
  if (!el.matches(WAITS_FOR_MOUSE)) return false;
  const { left, top, width, height } = measure(el);
  const x = left + width / 2;
  const y = top + height / 2;
  const group = el.closest(".group, [class*='group/']");
  return Array.from(group?.querySelectorAll<HTMLElement>(SELECTOR) ?? []).some((other) => {
    if (other === el) return false;
    const box = measure(other);
    return x > box.left && x < box.right && y > box.top && y < box.bottom;
  });
}

/** What fades in is there from its first picture on, which is when a window gives out the keys. */
function isFading(el: HTMLElement) {
  return !!el.getAnimations?.().some((animation) => animation.playState === "running");
}

// One navigation decision may compare the same control in multiple
// zones. Measurements expire before focus events can change the layout.
type Zone = "chrome" | "nav" | "hero" | "content";
let measurements:
  | {
      rects: Map<HTMLElement, DOMRect>;
      zones: Map<HTMLElement, Zone>;
      navRects: Map<HTMLElement, ReturnType<typeof stableCardNavigationRect>>;
    }
  | undefined;
function measure(el: HTMLElement) {
  const cached = measurements?.rects.get(el);
  if (cached) return cached;
  const rect = el.getBoundingClientRect();
  measurements?.rects.set(el, rect);
  return rect;
}

export function isVisible(el: HTMLElement) {
  if (!el.isConnected) return false;
  if (
    el.closest(
      "[hidden], [inert], [aria-hidden='true'], [data-layer-inactive], [data-tv-skip='true'], [data-tv-skip], [class*='content-visibility']",
    )
  ) {
    return false;
  }

  // What a closed fold-out hides still has a size, but cannot take the focus.
  for (
    let fold = el.closest("details");
    fold;
    fold = fold.parentElement?.closest("details") ?? null
  )
    if (!fold.open && !fold.querySelector(":scope > summary")?.contains(el)) return false;

  // Skip brand/logo buttons in TV navigation
  if (el.matches("button, a")) {
    const label = el.getAttribute("aria-label") ?? "";
    if (
      label.toLowerCase().includes("harbor home") ||
      (label.includes("Harbor") && label.includes("الرئيسية")) ||
      el.hasAttribute("data-brand-logo") ||
      !!el.querySelector("svg.harbor-logo, img.harbor-logo")
    ) {
      return false;
    }
  }

  const style = window.getComputedStyle(el);
  if (
    style.display === "none" ||
    style.visibility === "hidden" ||
    (parseFloat(style.opacity) === 0 && !el.matches(WAITS_FOR_MOUSE) && !isFading(el))
  ) {
    return false;
  }

  const rect = measure(el);
  if (rect.width <= 0 || rect.height <= 0) return false;
  if (el.getClientRects().length === 0) return false;

  return true;
}

function isInSidebar(el: HTMLElement): boolean {
  if (el.closest("[data-tv-top-chrome]")) return false;
  return !!sideMenuOf(el);
}

/** An aside is Harbor's menu, or a theme's own, only when it holds the ways to the pages. */
const SIDE_MENU_SELECTOR = "[data-harbor-sidebar], [data-tv-nav-zone]";

function sideMenuOf(el: HTMLElement): HTMLElement | null {
  let box = el.closest<HTMLElement>(`${SIDE_MENU_SELECTOR}, aside`);
  // Not aside:has(…): the browsers of older TVs throw at it.
  while (box && !box.matches(SIDE_MENU_SELECTOR) && !box.querySelector("[data-harbor-nav]"))
    box = box.parentElement?.closest<HTMLElement>(`${SIDE_MENU_SELECTOR}, aside`) ?? null;
  return box;
}

/** A box beside the rest of a page or window. Left and Right reach it from any line. */
function sideBoxOf(el: HTMLElement): HTMLElement | null {
  return isInNav(el) ? null : el.closest("aside");
}

function standsBeside(box: HTMLElement, el: HTMLElement): boolean {
  return shareLine(getRect(box), getRect(el));
}

/** Horizontal top chrome (TopDock / Royal / etc.) — not the left sidebar. */
function isInTopChrome(el: HTMLElement): boolean {
  return !!el.closest("[data-tv-top-chrome]");
}

function isInNav(el: HTMLElement): boolean {
  if (isInTopChrome(el)) return false;
  return !!el.closest("[data-harbor-nav]") || !!sideMenuOf(el);
}

function isInHero(el: HTMLElement): boolean {
  return !!el.closest("[data-tv-hero-zone]");
}

function zoneOf(el: HTMLElement): Zone {
  const cached = measurements?.zones.get(el);
  if (cached) return cached;
  const zone = isInTopChrome(el)
    ? "chrome"
    : isInNav(el)
      ? "nav"
      : isInHero(el)
        ? "hero"
        : "content";
  measurements?.zones.set(el, zone);
  return zone;
}

function getSoundType(el: HTMLElement): "light" | "movie" {
  if (isInNav(el)) return "light";
  if (
    el.closest(
      '[role="dialog"], [role="menu"], [role="tablist"], [role="switch"], form, .settings-panel',
    )
  )
    return "light";

  const isMovieContainer = el.closest(
    "[data-media-card], [data-movie-card], .media-card, [data-tv-hero-zone]",
  );
  if (
    isMovieContainer &&
    (el.querySelector("img") ||
      el.hasAttribute("data-media-card") ||
      el.classList.contains("media-card"))
  ) {
    return "movie";
  }
  return "light";
}

function getTopFocusScope(): HTMLElement | null {
  const scopes = Array.from(navigationSurfaces("scope")).filter(isVisible);
  return scopes.length ? scopes[scopes.length - 1]! : null;
}

/** The dark ground behind an open window closes it on a click; Back does that for the keys. */
function fillsWindow(el: HTMLElement): boolean {
  const { left, top, right, bottom } = measure(el);
  return left <= 0 && top <= 0 && right >= window.innerWidth && bottom >= window.innerHeight;
}

/** What scrolls around `el` in an open window. The page behind it stays where it is. */
function scrollerIn(root: HTMLElement, el: HTMLElement): HTMLElement | null {
  for (let box: HTMLElement | null = el; box && root.contains(box); box = box.parentElement) {
    const style = window.getComputedStyle(box);
    if (/auto|scroll/.test(style.overflowY || style.overflow)) return box;
  }
  return null;
}

export function getFocusable(root: ParentNode = getTopFocusScope() ?? document): HTMLElement[] {
  const all = Array.from(root.querySelectorAll<HTMLElement>(SELECTOR)).filter(isVisible);
  const set = new Set(all);
  // As the only stop such a box would hide every button in it. An empty one stays a stop.
  for (const el of all) {
    if (el.matches(BOX_SELECTOR) && all.some((other) => other !== el && el.contains(other)))
      set.delete(el);
  }
  return [...set].filter((el) => {
    if (el.tagName === "BUTTON" && fillsWindow(el)) return false;
    if (liesOnAnother(el)) return false;
    for (let p = el.parentElement; p; p = p.parentElement) {
      // A line that is a button itself hides what lies in it, unless it says that it does not.
      if (set.has(p) && !p.hasAttribute("data-tv-holds-stops")) return false;
    }
    return true;
  });
}

/** The rule of getFocusable for one control that can be seen. */
function isOutermostControl(el: HTMLElement, root: ParentNode): boolean {
  if (el.tagName === "BUTTON" && fillsWindow(el)) return false;
  if (el.matches(BOX_SELECTOR) && [...el.querySelectorAll<HTMLElement>(SELECTOR)].some(isVisible))
    return false;
  if (liesOnAnother(el)) return false;
  for (let p = el.parentElement; p && p !== root; p = p.parentElement) {
    if (p.matches(BOX_SELECTOR) || p.hasAttribute("data-tv-holds-stops")) continue;
    if (p.matches(SELECTOR) && isVisible(p)) return false;
  }
  return true;
}

// Bars and theme buttons that float over the page, which can be there before the page is.
const OVER_PAGE =
  "[data-harbor-topbar-content], [data-over-page], .harbor-chrome-proxy, .harbor-bp-proxy";

// A page needs just one control on entry. Check explicit defaults first
// and keep the same outermost-control rule as getFocusable without asking
// Blink to lay out every offscreen shelf.
function initialPageTarget(root: ParentNode, contentOnly = false) {
  const eligible = (el: HTMLElement) => {
    if (contentOnly && (zoneOf(el) !== "content" || el.closest(OVER_PAGE))) return false;
    if (!isVisible(el)) return false;
    return isOutermostControl(el, root);
  };
  for (const el of root.querySelectorAll<HTMLElement>("[data-tv-initial-focus]")) {
    if (el.matches(SELECTOR) && eligible(el)) return el;
  }
  for (const el of root.querySelectorAll<HTMLElement>(SELECTOR)) {
    if (eligible(el)) return chosenOf(el, null);
  }
  return null;
}

function isInPageTopbar(el: HTMLElement): boolean {
  return !!el.closest("[data-harbor-topbar-content]");
}

/** The page's main control. Pages kept mounted behind this one mark theirs too. */
function pagePrimary(root: ParentNode, onScreen = false): HTMLElement | null {
  for (const el of root.querySelectorAll<HTMLElement>("[data-tv-initial-focus]")) {
    if (!el.matches(SELECTOR) || isInNav(el) || !isVisible(el) || !isOutermostControl(el, root))
      continue;
    if (!onScreen) return el;
    const r = measure(el);
    if (r.bottom > 0 && r.top < window.innerHeight) return el;
  }
  return null;
}

function getRect(el: HTMLElement) {
  const cached = measurements?.navRects.get(el);
  if (cached) return cached;
  const cell = el.closest<HTMLElement>(
    "[data-tv-nav-cell], [data-tv-nav-base-width], [data-tv-text-field]",
  );
  const r = measure(cell ?? el);
  const baseWidth = cell?.dataset.tvNavBaseWidth ? Number(cell.dataset.tvNavBaseWidth) : undefined;
  const rtl = cell && baseWidth ? window.getComputedStyle(cell).direction === "rtl" : false;
  const result = stableCardNavigationRect(r, baseWidth, rtl);
  measurements?.navRects.set(el, result);
  return result;
}

function overlap(aStart: number, aEnd: number, bStart: number, bEnd: number) {
  return Math.max(0, Math.min(aEnd, bEnd) - Math.max(aStart, bStart));
}

/** Whether two things stand on one line, whichever of them is the taller one. */
function shareLine(a: ReturnType<typeof getRect>, b: ReturnType<typeof getRect>): boolean {
  return (
    Math.abs(b.cy - a.cy) < Math.max(24, (a.bottom - a.top) * 0.6) ||
    overlap(a.top, a.bottom, b.top, b.bottom) > 0
  );
}

function findClosestByY(from: HTMLElement, candidates: HTMLElement[]): HTMLElement | null {
  const src = getRect(from);
  let best: HTMLElement | null = null;
  let bestScore = Number.POSITIVE_INFINITY;

  for (const el of candidates) {
    if (el === from) continue;
    const dst = getRect(el);
    const dy = Math.abs(dst.cy - src.cy);
    const dx = Math.abs(dst.cx - src.cx);
    const score = dy * 10 + dx;

    if (score < bestScore) {
      bestScore = score;
      best = el;
    }
  }
  return best;
}

function findClosestByX(from: HTMLElement, candidates: HTMLElement[]): HTMLElement | null {
  const src = getRect(from);
  let best: HTMLElement | null = null;
  let bestScore = Number.POSITIVE_INFINITY;

  for (const el of candidates) {
    if (el === from) continue;
    const dst = getRect(el);
    const dx = Math.abs(dst.cx - src.cx);
    const dy = Math.abs(dst.cy - src.cy);
    const score = dx * 10 + dy;

    if (score < bestScore) {
      bestScore = score;
      best = el;
    }
  }
  return best;
}

// Row wraps each card in a cell. Keep ordinary arrow presses independent of
// the number of shelves, but use spatial navigation for ambiguous cells.
function adjacentRowCard(active: HTMLElement, dir: "left" | "right", root: ParentNode) {
  const cell = active.closest<HTMLElement>(".harbor-row-track > *");
  const track = cell?.parentElement;
  if (!cell || !track || !root.contains(track) || zoneOf(active) !== "content") return null;
  const rtl = window.getComputedStyle(track).direction === "rtl";
  const next = (dir === "right") !== rtl ? cell.nextElementSibling : cell.previousElementSibling;
  if (!(next instanceof HTMLElement)) return null;
  const current = getFocusable(cell);
  if (current.length !== 1 || current[0] !== active) return null;
  const targets = getFocusable(next);
  if (targets.length !== 1 || zoneOf(targets[0]!) !== "content") return null;
  return findBest(active, targets, dir);
}

// Home wraps each shelf in a scroll anchor. Include both headers so their
// actions remain reachable. At gaps or section boundaries use the full search.
// The Games page mixes shelves, multi-line sections and single actions.
// Only compare the current section and its nearest populated sibling.
function adjacentPageSection(active: HTMLElement, dir: "up" | "down", root: ParentNode) {
  const section = active.closest<HTMLElement>("[data-page-row]");
  if (!section || !root.contains(section) || zoneOf(active) !== "content") return null;
  const current = getFocusable(section);
  if (!current.includes(active)) return null;
  let sibling: Element | null = section;
  while (sibling) {
    sibling = dir === "up" ? sibling.previousElementSibling : sibling.nextElementSibling;
    if (!sibling?.hasAttribute("data-page-row")) break;
    const cells = getFocusable(sibling);
    if (cells.length)
      return findBest(
        active,
        [...current, ...cells].filter((c) => zoneOf(c) === "content"),
        dir,
      );
  }
  return findBest(active, current, dir);
}

function adjacentShelf(active: HTMLElement, dir: "up" | "down", root: ParentNode) {
  const shell = active.closest<HTMLElement>(".harbor-row-shell");
  if (!shell || zoneOf(active) !== "content") return null;
  const anchors =
    '[data-scroll-anchor^="row:"], [data-scroll-anchor^="detail-rail:"], [data-scroll-anchor^="discover:"]';
  const anchor = shell.closest<HTMLElement>(anchors);
  const row = anchor ?? shell;
  const next = dir === "down" ? row.nextElementSibling : row.previousElementSibling;
  if (
    !root.contains(row) ||
    !(next instanceof HTMLElement) ||
    !next.matches(anchor ? anchors : ".harbor-row-shell")
  )
    return null;
  const current = getFocusable(row);
  if (!current.includes(active)) return null;
  const candidates = getFocusable(next);
  if (!candidates.length) return null;
  return findBest(
    active,
    [...current, ...candidates].filter((el) => zoneOf(el) === "content"),
    dir,
  );
}

function hasHorizontalNeighborInRow(
  active: HTMLElement,
  dir: "left" | "right",
  candidates: HTMLElement[],
): boolean {
  const src = getRect(active);
  const all = candidates.filter((el) => el !== active && !isInNav(el));

  return all.some((el) => {
    const dst = getRect(el);
    if (!shareLine(src, dst)) return false;
    return dir === "left" ? dst.cx < src.cx - 8 : dst.cx > src.cx + 8;
  });
}

/** Whether a row has no card to go to that way yet, but is about to have one. */
function rowIsLoading(active: HTMLElement, dir: "left" | "right"): boolean {
  const track = active.closest<HTMLElement>(".harbor-row-track");
  const cell = track && [...track.children].find((child) => child.contains(active));
  if (!cell) return false;
  const onward = dir === (document.documentElement.dir === "rtl" ? "left" : "right");
  const next = onward ? cell.nextElementSibling : cell.previousElementSibling;
  const loading =
    next?.matches('[aria-busy="true"]') || (onward && track.hasAttribute("data-row-more-coming"));
  return (
    loading && !getFocusable(track).some((el) => isTargetInHorizontalDirection(active, el, dir))
  );
}

function isTargetInHorizontalDirection(
  from: HTMLElement,
  target: HTMLElement,
  dir: "left" | "right",
): boolean {
  const fromX = getRect(from).cx;
  const targetX = getRect(target).cx;
  return dir === "left" ? targetX < fromX - 8 : targetX > fromX + 8;
}

function getActiveModal(target: HTMLElement | null): HTMLElement | null {
  const owned = target?.closest<HTMLElement>(modalSelector);
  const visible = Array.from(navigationSurfaces("modal")).filter(isVisible);
  if (!owned || !isVisible(owned)) return visible[visible.length - 1] ?? null;
  // A window that came up over the one in use has the keys, wherever they still stand.
  // One that fills the screen says so with a scope alone.
  const over = visible.filter(
    (el) =>
      el.matches('[aria-modal="true"], [data-tv-focus-scope]') &&
      comesAfter(owned, el) &&
      el !== owned,
  );
  return over[over.length - 1] ?? owned;
}

/** Later in the page, which for windows means on top. What stands inside comes after, too. */
function comesAfter(first: HTMLElement, second: HTMLElement): boolean {
  return !!(first.compareDocumentPosition(second) & Node.DOCUMENT_POSITION_FOLLOWING);
}

/** A window over the whole page keeps the arrows, whether or not it is marked modal. */
function coveringLayer(): HTMLElement | null {
  const layer = topBackLayer();
  if (!layer || layer.matches("[data-search-overlay]")) return null;
  const r = layer.getBoundingClientRect();
  const covers =
    r.left <= 1 &&
    r.top <= 1 &&
    r.right >= window.innerWidth - 1 &&
    r.bottom >= window.innerHeight - 1;
  return covers && getFocusable(layer).length > 0 ? layer : null;
}

function movementRoot(active: HTMLElement | null): ParentNode {
  const modal = getActiveModal(active);
  if (modal) {
    if (active && !modal.contains(active)) enteredFrom.set(modal, active);
    return modal;
  }
  const scope = getTopFocusScope();
  // The player holds focus for itself, so a window it opened comes first.
  if (scope && !scope.hasAttribute("data-harbor-player")) return scope;
  return coveringLayer() ?? scope ?? document;
}

function isLocallyManaged(target: HTMLElement | null, dir: Dir | null = null): boolean {
  const owner = target?.closest(LOCAL_KEYBOARD_SELECTOR);
  if (!owner) return false;
  if (owner.matches('[role="menu"][data-tv-focus-scope]')) return false;
  if (!dir || !owner.matches('[role="tablist"]')) return true;
  // Tabs lie side by side: up and down leave them, and so does the way out at either end.
  // A row that moves between its tabs itself keeps the others out of the tab order.
  if (!target || dir === "up" || dir === "down") return false;
  const tabs = [...owner.querySelectorAll<HTMLElement>('[role="tab"]')];
  return (
    tabs.some((tab) => tab.tabIndex < 0) &&
    tabs.some((tab) => isTargetInHorizontalDirection(target, tab, dir))
  );
}

function getDirection(e: KeyboardEvent): Dir | null {
  if (KEY_TO_DIR[e.key]) return KEY_TO_DIR[e.key];
  if (CODE_TO_DIR[e.code]) return CODE_TO_DIR[e.code];
  return KEYCODE_TO_DIR[e.keyCode] ?? null;
}

export function isBackKey(e: KeyboardEvent): boolean {
  if (BACK_KEYS.has(e.key)) return true;
  if (BACK_KEYCODES.has(e.keyCode)) return true;
  return false;
}

function getInitialFocus(list: HTMLElement[]) {
  const marked = list.find((el) => el.hasAttribute("data-tv-initial-focus"));
  return marked ?? (list[0] ? chosenOf(list[0], null) : null);
}

const CHOICE_SELECTOR = '[data-chosen], [role="tab"]';
const CHOSEN_SELECTOR = '[data-chosen="true"], [role="tab"][aria-selected="true"]';

/** Who comes to a row of choices from outside begins at the chosen one, wherever it stands in it. */
function chosenOf(el: HTMLElement, from: HTMLElement | null): HTMLElement {
  if (!el.matches(CHOICE_SELECTOR)) return el;
  // A choice can have a box of its own in the row, for a hint that hangs on it.
  const row = [el.parentElement, el.parentElement?.parentElement].find(
    (box) => box && box.querySelectorAll(CHOICE_SELECTOR).length > 1,
  );
  if (!row || (from && row.contains(from))) return el;
  const chosen = row.querySelector<HTMLElement>(CHOSEN_SELECTOR);
  return chosen && isVisible(chosen) ? chosen : el;
}

const NAV_FOCUS_SELECTOR =
  "[data-harbor-nav], [data-tv-nav-zone] button, [data-harbor-sidebar] button, aside button, [data-tv-nav-zone] a[href], [data-harbor-sidebar] a[href], aside a[href], [data-tv-nav-zone] [data-focusable='true'], [data-harbor-sidebar] [data-focusable='true'], aside [data-focusable='true']";

export function getNavCandidates(root: ParentNode = document): HTMLElement[] {
  return Array.from(root.querySelectorAll<HTMLElement>(NAV_FOCUS_SELECTOR)).filter(
    (el) => isVisible(el) && isInNav(el),
  );
}

export function getNavFocusTarget(root: ParentNode = document): HTMLElement | null {
  const navItems = getNavCandidates(root);

  const activeNav =
    navItems.find(
      (el) =>
        el.matches('[data-active], [aria-current="page"]') ||
        !!el.closest('[data-active], [aria-current="page"]'),
    ) ??
    navItems[0] ??
    null;

  if (activeNav) return activeNav;

  const topChrome = Array.from(
    document.querySelectorAll<HTMLElement>(
      "[data-tv-top-chrome] button, [data-tv-top-chrome] a[href]",
    ),
  ).find(isVisible);
  if (topChrome) return topChrome;
  return null;
}

export function focusNavChrome() {
  const target = getNavFocusTarget();
  if (target) {
    focusElement(target, isInTopChrome(target) ? "none" : "center");
  }
}

const LAYER_SELECTOR = ".harbor-layer-active";

type Left = { el: HTMLElement; name: string; cx: number; cy: number };

/** The button each open page was left from, by how deep the page lies. A page that waits under
 *  another one is thrown away after a while and drawn anew, so the button's name and its place
 *  on the page are kept as well. */
const leftFrom = new Map<number, Left>();
let pageDepth = 0;

/** Tells which page the keys are on. One that opens anew has nothing to come back to yet. */
export function turnTvPage(depth: number, resume: boolean): void {
  pageDepth = depth;
  if (!resume) leftFrom.delete(depth);
  // The menu this page was picked from only had the highlight until the page came.
  if (menuReturn && document.activeElement === menuReturn) menuReturn.blur();
  menuReturn = null;
}

function leftOf(el: HTMLElement): Left {
  const { cx, cy } = getRect(el);
  const name = (el.getAttribute("aria-label") ?? el.textContent ?? "").trim();
  return { el, name, cx, cy: cy + (el.closest("main")?.scrollTop ?? 0) };
}

/** The button one left from, or the same one drawn anew. */
function findReturn(layer: Element, left: Left): HTMLElement | null {
  if (layer.contains(left.el) && isVisible(left.el)) return left.el;
  if (!left.name) return null;
  let best: HTMLElement | null = null;
  let bestOff = window.innerHeight;
  for (const el of getFocusable(layer)) {
    const now = leftOf(el);
    const off = Math.abs(now.cy - left.cy);
    if (now.name !== left.name || off >= bestOff) continue;
    best = el;
    bestOff = off;
  }
  return best;
}

/** What stands nearest to the middle of the window, where the keys had their button. */
function nearestOnScreen(layer: Element, left: Left): HTMLElement | null {
  const off = (el: HTMLElement) => {
    const { cx, cy } = getRect(el);
    return Math.abs(cy - window.innerHeight / 2) * 10 + Math.abs(cx - left.cx);
  };
  return getFocusable(layer)
    .filter((el) => {
      const { cy } = getRect(el);
      return cy > 0 && cy < window.innerHeight;
    })
    .reduce<HTMLElement | null>((best, el) => (best && off(best) <= off(el) ? best : el), null);
}

/** A page opens at its top, and stays there unless its first place lies out of sight. */
function focusFirstPlace(el: HTMLElement) {
  const { top, bottom } = getRect(el);
  focusElement(el, top >= 0 && bottom <= window.innerHeight ? "none" : "center");
}

/**
 * Focus the button the page was left from, else its primary control (Play, etc.) or first content
 * focusable. With `wait` nothing happens while a page that is being drawn anew lacks that button.
 * While the page is still empty, `navFallback` puts the highlight on the navigation instead.
 */
export function focusTvPageDefault({
  wait = false,
  navFallback = true,
}: { wait?: boolean; navFallback?: boolean } = {}): void {
  if (!hasTvNavigationIntent) return;
  ensureFocusStyles();
  const scope = getTopFocusScope();
  if (scope) {
    const first = initialPageTarget(scope);
    if (first) focusElement(first);
    return;
  }
  const layer = document.querySelector(LAYER_SELECTOR);
  const left = leftFrom.get(pageDepth);
  if (layer && left) {
    const same = findReturn(layer, left);
    if (!same && wait) return;
    const back = same ?? nearestOnScreen(layer, left);
    if (back) {
      focusElement(back, "nearest");
      return;
    }
  }
  const marked = pagePrimary(document);
  if (marked) {
    focusFirstPlace(marked);
    return;
  }
  const first = initialPageTarget(document, true);
  if (first) {
    // An asynchronous hero can leave the first action near the bottom.
    // Centering it on entry races scroll restoration and moves a visible page.
    if (isTvBuild()) focusElement(first, "nearest");
    else focusFirstPlace(first);
    return;
  }
  const nav = navFallback ? getNavFocusTarget() : null;
  if (nav && isVisible(nav)) {
    focusElement(nav, isInTopChrome(nav) ? "none" : "center");
  }
}

/** Gives the keys their place on a page that has just been filled. A mouse needs none. */
export function takeUpTvFocus(): void {
  if (!navEnabled || inputModality !== "keys") return;
  const active = document.activeElement;
  const lost = !(active instanceof HTMLElement) || active === document.body || !isVisible(active);
  if (!lost && !active.matches(":disabled")) return;
  hasTvNavigationIntent = true;
  focusTvPageDefault();
}

// How long a press gets to open or close something before the highlight is checked again.
const SETTLE_MS = [60, 250, 700];
const layerOpeners: { layer: HTMLElement; opener: HTMLElement | null }[] = [];
let settleTimers: number[] = [];
let menuReturn: HTMLElement | null = null;

/**
 * Keeps the highlight somewhere useful after OK or Back. A dialog or menu that
 * just opened gets it, closing one gives it back to the control that opened it,
 * and a page that dropped it gets it on its main control. A menu item leads to
 * another page, which gets the highlight once it is there.
 */
export function settleFocusAfterPress(pressed?: EventTarget | null): void {
  if (!navEnabled || !hasTvNavigationIntent || inputModality !== "keys") return;
  const opener = document.activeElement instanceof HTMLElement ? document.activeElement : null;
  const before = topBackLayer();
  const leads = pressed instanceof Element && isInNav(pressed as HTMLElement);
  menuReturn = null;
  for (const id of settleTimers) window.clearTimeout(id);
  settleTimers = SETTLE_MS.map((ms, i) =>
    window.setTimeout(() => {
      if (!navEnabled || inputModality !== "keys") return;
      const last = i === SETTLE_MS.length - 1;
      const active = document.activeElement instanceof HTMLElement ? document.activeElement : null;
      const lost = !active || active === document.body || !isVisible(active);
      const layer = topBackLayer();
      if (layer && layer !== before && !layer.matches("[data-search-overlay]")) {
        if (!layerOpeners.some((entry) => entry.layer === layer))
          layerOpeners.push({ layer, opener });
        if (layer.contains(active) && !lost) return;
        const target = initialPageTarget(layer);
        if (target) focusElement(target, "nearest");
        return;
      }
      if (!lost) {
        // The dialog gave the highlight back itself.
        for (let n = layerOpeners.length - 1; n >= 0; n--)
          if (!isVisible(layerOpeners[n]!.layer)) layerOpeners.splice(n, 1);
        return;
      }
      if (leads && !last) return;
      let back: HTMLElement | null = null;
      while (layerOpeners.length) {
        const top = layerOpeners[layerOpeners.length - 1]!;
        if (top.layer.isConnected && isVisible(top.layer)) break;
        back = top.opener ?? back;
        layerOpeners.pop();
      }
      // A window that came without a press, such as after a wait, was entered with an arrow key.
      if (!back && before && (!before.isConnected || !isVisible(before)))
        back = enteredFrom.get(before) ?? null;
      if (back?.isConnected && isVisible(back)) {
        if (leads) menuReturn = back;
        focusElement(back, "nearest");
      } else if (layer && !layer.matches("[data-search-overlay]")) {
        const target = initialPageTarget(layer);
        if (target) focusElement(target, "nearest");
      } else if (last) focusTvPageDefault({ wait: true });
    }, ms),
  );
}

const MODAL_CLOSE_SELECTOR = "[data-tv-modal-close]";

/** The button each open window was entered from. */
const enteredFrom = new WeakMap<HTMLElement, HTMLElement>();

/** Close the top TV focus-scoped modal via its close control, if any. */
function closeTopFocusScope(): boolean {
  if (isModalOverlayOpen()) {
    void modalOverlayClose();
    return true;
  }
  // Player root traps focus but is not dismissible — skip it.
  const scopes = Array.from(navigationSurfaces("scope")).filter(
    (el) => isVisible(el) && !el.hasAttribute("data-harbor-player"),
  );
  const scope = scopes[scopes.length - 1] ?? null;
  if (!scope) return false;
  // A window opened from this one, without a scope of its own, closes first.
  const active = document.activeElement instanceof HTMLElement ? document.activeElement : null;
  for (const over of [topBackLayer(), getActiveModal(active)])
    if (over && !scope.contains(over) && comesAfter(scope, over)) return false;
  const closer = scope.querySelector<HTMLElement>(MODAL_CLOSE_SELECTOR);
  if (!closer) return false;
  closer.click();
  return true;
}

function ensureFocusStyles() {
  if (focusStylesInjected || typeof document === "undefined") return;
  focusStylesInjected = true;

  const style = document.createElement("style");
  style.setAttribute("data-tv-focus-styles", "true");
  // TV rings are keyboard/remote affordances. Pointer modality (mouse/touch)
  // keeps native focus visuals, so every ring rule is scoped to non-pointer.
  style.textContent = `
    /*
     * Lifts what has no place of its own. In a layer below the utilities, because
     * outside the layers it would beat an absolute or fixed place: the button would
     * leave its corner, push its neighbours, or shrink to nothing and get lost.
     */
    @layer base {
      html:not([data-input-modality="pointer"])
        :is(
          [data-tv-focused="true"],
          [data-tv-search-nav-focused="true"],
          [data-tv-search-editing-focused="true"],
          [data-search-editing="true"]
        ) {
        z-index: 20;
        position: relative;
      }
    }

    html:not([data-input-modality="pointer"]) [data-tv-focused="true"] {
      outline: none !important;
      box-shadow: inset 0 0 0 2px var(--color-accent) !important;
      transition: box-shadow 120ms ease;
    }

    /*
     * Text fields are often nested inside a label/card. Put the TV focus ring
     * on that visible container so Settings search looks like every other item.
     */
    html:not([data-input-modality="pointer"]) [data-tv-search-nav-focused="true"] {
      outline: none !important;
      box-shadow: inset 0 0 0 2px var(--color-accent) !important;
      transition: box-shadow 120ms ease;
    }

    html:not([data-input-modality="pointer"]) [data-tv-search-nav-focused="true"] [data-tv-focused="true"] {
      box-shadow: none !important;
    }

    /* Editing keeps the same theme-aware cue without the navigation marker. */
    html:not([data-input-modality="pointer"]) [data-tv-search-editing-focused="true"],
    html:not([data-input-modality="pointer"]) [data-search-editing="true"]:not([data-tv-focused="true"]) {
      outline: none !important;
      box-shadow: inset 0 0 0 2px var(--color-accent) !important;
      transition: box-shadow 120ms ease;
    }

    /*
     * Search overlay is a direct typing surface with its own panel styling.
     * Never ring its header container or input while editing.
     */
    html:not([data-input-modality="pointer"]) [data-search-overlay] [data-tv-search-editing-focused="true"],
    html:not([data-input-modality="pointer"]) [data-search-overlay] [data-search-editing="true"] {
      outline: none !important;
      box-shadow: none !important;
    }

    html:not([data-input-modality="pointer"]) [data-tv-search-editing-focused="true"] [data-search-editing="true"] {
      box-shadow: none !important;
    }

    /*
     * A typed field never carries the navigation ring. The markers are set from
     * several paths (nav engine, exported tvFocus, programmatic focus from a
     * dialog), so gating the writers is not enough; this removes the ring at the
     * only place that draws it.
     *
     * The repeated attribute is deliberate. The ring rules above carry both
     * !important and a :not() prefix, so a plainer selector here loses on
     * specificity and the ring survives. Repeating the marker outranks them.
     */
    html input[data-tv-focused="true"][data-tv-focused][data-tv-focused][data-tv-focused],
    html textarea[data-tv-focused="true"][data-tv-focused][data-tv-focused][data-tv-focused],
    html [contenteditable="true"][data-tv-focused="true"][data-tv-focused][data-tv-focused][data-tv-focused],
    html label[data-tv-focused="true"][data-tv-focused][data-tv-focused][data-tv-focused]:has(input, textarea),
    html [data-tv-text-field][data-tv-focused="true"][data-tv-focused][data-tv-focused][data-tv-focused],
    html [data-tv-focus-container][data-tv-focused="true"][data-tv-focused][data-tv-focused][data-tv-focused]:has(input, textarea),
    html [data-tv-search-nav-focused="true"][data-tv-search-nav-focused][data-tv-search-nav-focused][data-tv-search-nav-focused],
    html [data-tv-search-editing-focused="true"][data-tv-search-editing-focused][data-tv-search-editing-focused][data-tv-search-editing-focused],
    html [data-search-editing="true"][data-search-editing][data-search-editing][data-search-editing],
    html [data-search-nav-mode="true"][data-search-nav-mode][data-search-nav-mode][data-search-nav-mode] {
      outline: none !important;
      box-shadow: none !important;
    }
  `;
  document.head.appendChild(style);
}

function scrollNavItemIntoView(el: HTMLElement, mode: "center" | "nearest" = "center") {
  const sidebarRoot =
    el.closest<HTMLElement>("[data-harbor-sidebar]") ??
    el.closest<HTMLElement>("[data-tv-nav-zone]");
  if (!sidebarRoot) return;

  let scroller: HTMLElement | null = el.parentElement;

  while (scroller) {
    const canScroll = scroller.scrollHeight > scroller.clientHeight + 1;
    if (canScroll) break;

    if (scroller === sidebarRoot) {
      scroller = null;
      break;
    }

    scroller = scroller.parentElement;
  }

  if (!scroller && sidebarRoot.scrollHeight > sidebarRoot.clientHeight + 1) {
    scroller = sidebarRoot;
  }

  if (!scroller) return;

  const itemRect = el.getBoundingClientRect();
  const scrollerRect = scroller.getBoundingClientRect();

  if (mode === "center") {
    const itemCenter = itemRect.top + itemRect.height / 2;
    const scrollerCenter = scrollerRect.top + scrollerRect.height / 2;

    scroller.scrollTo({
      top: scroller.scrollTop + itemCenter - scrollerCenter,
      behavior: "smooth",
    });
    return;
  }

  const edgePadding = 12;

  if (itemRect.top < scrollerRect.top + edgePadding) {
    scroller.scrollBy({
      top: itemRect.top - scrollerRect.top - edgePadding,
      behavior: "smooth",
    });
  } else if (itemRect.bottom > scrollerRect.bottom - edgePadding) {
    scroller.scrollBy({
      top: itemRect.bottom - scrollerRect.bottom + edgePadding,
      behavior: "smooth",
    });
  }
}

function getSearchFocusVisual(el: HTMLElement): HTMLElement | null {
  if (!isSearchLikeField(el)) return null;

  return el.closest<HTMLElement>("label, [data-tv-text-field], [data-tv-focus-container]") ?? el;
}

let searchVisual: HTMLElement | null = null;

function clearSearchVisualFocus() {
  searchVisual?.removeAttribute("data-tv-search-nav-focused");
  searchVisual?.removeAttribute("data-tv-search-editing-focused");
  searchVisual = null;
}

/** Ring explicit field wrappers only; a bare input may live in a whole section. */
function markSearchEditingVisual(el: HTMLElement) {
  const visual = getSearchFocusVisual(el);
  if (visual && visual !== el) {
    clearSearchVisualFocus();
    searchVisual = visual;
    visual.setAttribute("data-tv-search-editing-focused", "true");
  }
}

function focusElement(el: HTMLElement, scroll: "center" | "nearest" | "none" = "center") {
  measurements = undefined;
  ensureFocusStyles();

  // Remove stale TV focus markers while keeping the marker on the new item.
  clearTvFocusRing(el);

  // With navigation off there is no remote to show a ring for, and no modality is
  // ever recorded, so the ring rules would match on every pointer focus.
  if (navEnabled) {
    // Read the unfocused radius before invalidating styles with the marker.
    if (!el.hasAttribute("data-media-card")) borrowRadius(el);
    el.setAttribute("data-tv-focused", "true");
  }
  lastFocusedEl = el;
  // A menu or window goes again; the keys come back to the page, and where they were on it.
  if (el.closest(LAYER_SELECTOR) && !el.closest("[data-tv-focus-scope]"))
    leftFrom.set(pageDepth, leftOf(el));

  if (el.hasAttribute("data-focused-card")) {
    document.getElementById("root")?.setAttribute("data-card-focus-active", "");
  }

  if (
    navEnabled &&
    inputModality !== "pointer" &&
    isSearchLikeField(el) &&
    activeSearchEditEl !== el
  ) {
    // Navigation focus is not editing mode.
    el.removeAttribute("data-search-editing");
    setSearchNavMode(el);

    // Settings text fields are commonly inside a label/card. Mark that visible
    // wrapper so it receives the same orange + white focus as other nav items.
    searchVisual = getSearchFocusVisual(el);
    searchVisual?.setAttribute("data-tv-search-nav-focused", "true");
  }

  el.focus({ preventScroll: true });
  reflectCardFocus();
  if (suppressFocusScroll) return;

  if (isInHero(el)) {
    // The page scrolls in its own box, not in the window.
    const page = el.closest("main");
    if (!page || getRect(el).bottom + page.scrollTop <= page.clientHeight) {
      (page ?? window).scrollTo({ top: 0, left: 0, behavior: "smooth" });
      return;
    }
  }
  // Fixed top chrome must not scroll the page.
  if (isInTopChrome(el)) return;

  // Sidebar/nav focus scrolls only its own vertical container, never the page.
  // This still runs for "none" because that option blocks page scroll, not nav scrolling.
  if (isInSidebar(el) || isInNav(el)) {
    scrollNavItemIntoView(el, scroll === "nearest" ? "nearest" : "center");
    return;
  }

  if (scroll === "none") return;

  if (isTvBuild() && (scroll === "center" ? centerWebOsShelf(el) : revealWebOsCard(el))) return;

  // Vertical moves center the focused row/card; horizontal stays nearest so
  // Left/Right in a shelf doesn't yank the page up/down.
  el.scrollIntoView({
    block: scroll === "center" ? "center" : "nearest",
    inline: "nearest",
    behavior: "smooth",
  });
}

function clearTvFocusRing(except?: HTMLElement) {
  // A picker may transfer the ring from a newly disabled control before
  // the browser blurs it. Its marker can outlive our focus reference.
  const active = document.activeElement;
  if (
    active instanceof HTMLElement &&
    active !== except &&
    active !== lastFocusedEl &&
    navOwnsFocus(active)
  ) {
    active.removeAttribute("data-tv-focused");
    active.style.removeProperty("border-radius");
  }
  if (lastFocusedEl && lastFocusedEl !== except) {
    lastFocusedEl.removeAttribute("data-tv-focused");
    lastFocusedEl.style.removeProperty("border-radius");
    lastFocusedEl = null;
  }

  clearSearchVisualFocus();
  reflectCardFocus();

  if (!except?.hasAttribute("data-focused-card")) {
    document.getElementById("root")?.removeAttribute("data-card-focus-active");
  }
}

function setSearchNavMode(el: HTMLElement) {
  if (!isSearchLikeField(el)) return;

  el.setAttribute("data-search-nav-mode", "true");

  if (el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement) {
    el.readOnly = true;
  }
}

function clearSearchNavMode(el: HTMLElement) {
  if (!isSearchLikeField(el)) return;

  el.removeAttribute("data-search-nav-mode");

  if (el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement) {
    el.readOnly = false;
  }
}

function enterSearchEditMode(el: HTMLElement) {
  activeSearchEditEl = el;
  clearSearchNavMode(el);

  // Editing mode is separate from TV navigation focus.
  clearTvFocusRing();
  el.removeAttribute("data-tv-focused");
  el.setAttribute("data-search-editing", "true");

  markSearchEditingVisual(el);

  el.focus({ preventScroll: true });

  if (el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement) {
    const len = el.value.length;
    try {
      el.setSelectionRange(len, len);
    } catch {}
  }
}

function exitSearchEditMode() {
  if (!activeSearchEditEl) return;
  const el = activeSearchEditEl;
  activeSearchEditEl = null;
  el.removeAttribute("data-search-editing");
  setSearchNavMode(el);
  if (el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement) {
    el.blur();
  }
  focusElement(el);
}

/**
 * Something wide shares so much width with everything above and below it that it wins from any
 * distance. What lies on the way there comes first, or a short row of choices is skipped. The
 * other way round, something wide that lies between two small ones is not skipped either.
 */
function notPast(
  from: HTMLElement,
  best: HTMLElement,
  candidates: HTMLElement[],
  dir: Dir,
): HTMLElement {
  const src = getRect(from);
  const dst = getRect(best);
  const wide = window.innerWidth / 4;
  const [upper, lower] = dir === "down" ? [src, dst] : [dst, src];
  const between = candidates.filter((el) => {
    if (el === from || el === best) return false;
    const mid = getRect(el);
    if (mid.top < upper.bottom - 1 || mid.bottom > lower.top + 1) return false;
    // Choices that go on in a second line: that line comes before what stands below them.
    const alike = Math.abs(mid.bottom - mid.top - (src.bottom - src.top)) < 2;
    if (alike && el.parentElement === from.parentElement) return true;
    if (dst.right - dst.left >= wide) return true;
    return mid.right - mid.left >= wide && overlap(src.left, src.right, mid.left, mid.right) > 0;
  });
  return findBest(from, between, dir) ?? best;
}

/**
 * Where a button of the side menu stands for one that does not scroll with it: a line that is
 * scrolled out of sight waits at the edge of its list, in its order.
 */
function menuRect(el: HTMLElement, other: HTMLElement): ReturnType<typeof getRect> {
  const rect = getRect(el);
  const menu = sideMenuOf(el);
  const list = menu && scrollerIn(menu, el);
  if (!list || list.contains(other)) return rect;
  const box = list.getBoundingClientRect();
  const past = Math.max(0, rect.bottom - box.bottom) || Math.min(0, rect.top - box.top);
  const up = past * 0.999;
  return { ...rect, top: rect.top - up, bottom: rect.bottom - up, cy: rect.cy - up };
}

function findBest(focused: HTMLElement, candidates: HTMLElement[], dir: Dir): HTMLElement | null {
  let best: HTMLElement | null = null;
  let bestScore = Number.POSITIVE_INFINITY;
  const horizontal = dir === "left" || dir === "right";
  const still = isInSidebar(focused) ? null : getRect(focused);

  for (const el of candidates) {
    if (el === focused) continue;
    const src = still ?? menuRect(focused, el);
    const dst = still ? getRect(el) : menuRect(el, focused);

    if (dir === "right" && dst.cx <= src.cx + AXIS_TOLERANCE) continue;
    if (dir === "left" && dst.cx >= src.cx - AXIS_TOLERANCE) continue;
    if (dir === "down" && dst.cy <= src.cy + AXIS_TOLERANCE) continue;
    if (dir === "up" && dst.cy >= src.cy - AXIS_TOLERANCE) continue;

    // Shelves: Left/Right stay on the current row — never hop to the next shelf.
    if (horizontal && !shareLine(src, dst)) continue;
    if (!horizontal && (el.contains(focused) || focused.contains(el))) continue;

    const primary =
      dir === "right"
        ? Math.max(0, dst.left - src.right)
        : dir === "left"
          ? Math.max(0, src.left - dst.right)
          : dir === "down"
            ? Math.max(0, dst.top - src.bottom)
            : Math.max(0, src.top - dst.bottom);

    const secondary = horizontal ? Math.abs(dst.cy - src.cy) : Math.abs(dst.cx - src.cx);
    const axisOverlap = horizontal
      ? overlap(src.top, src.bottom, dst.top, dst.bottom)
      : overlap(src.left, src.right, dst.left, dst.right);
    const overlapBonus = axisOverlap > 0 ? axisOverlap * 10 : 0;
    const score = primary * 10 + secondary * 3 - overlapBonus;

    if (score < bestScore) {
      bestScore = score;
      best = el;
    }
  }
  return best && !horizontal && still ? notPast(focused, best, candidates, dir) : best;
}

/** Who comes to a list from outside wants what a line is for, not the small link beside it. */
function mainOfLine(el: HTMLElement, from: HTMLElement): HTMLElement {
  const line = el.closest("[data-tv-nav-line]");
  if (!line || from.closest("[data-tv-nav-line]")) return el;
  return line.querySelector<HTMLElement>("[data-tv-line-main]:not(:disabled)") ?? el;
}

/** The last step up or down on a page that wants the way back to end where it began. */
let lastStep: { from: HTMLElement; to: HTMLElement; dir: Dir } | null = null;

function wayBack(active: HTMLElement, candidates: HTMLElement[], dir: Dir): HTMLElement | null {
  if (lastStep?.to !== active || lastStep.dir !== (dir === "up" ? "down" : "up")) return null;
  return candidates.includes(lastStep.from) ? lastStep.from : null;
}

/** Whether `el` hangs in the window, over a page that scrolls away under it with `active`. */
function floatsOver(el: HTMLElement, active: HTMLElement): boolean {
  for (let p: HTMLElement | null = el; p; p = p.parentElement)
    if (window.getComputedStyle(p).position === "fixed") return !p.contains(active);
  return false;
}

/** What stands in for a row until it has something to go to. */
const WAITING_SELECTOR = '.harbor-skel, [aria-busy="true"], .harbor-lazy-cull[aria-hidden="true"]';
/** From here a row that is drawn late starts to be drawn; see LazyMount. */
const DRAWN_FROM_PX = 1200;
/** The bar at the top lies over the page. */
const TOP_BAR_PX = 96;

/** Whether the page is about to have something below `y`, so that the keys can wait for it. */
function waitsBelow(page: HTMLElement, y: number): boolean {
  return [...page.querySelectorAll<HTMLElement>(WAITING_SELECTOR)].some((el) => {
    const { top } = el.getBoundingClientRect();
    if (top < y || !el.getClientRects().length) return false;
    return !el.matches(".harbor-lazy-cull") || top < window.innerHeight + DRAWN_FROM_PX;
  });
}

function getSpatialOrder(list: HTMLElement[]) {
  return [...list].sort((a, b) => {
    const ra = getRect(a);
    const rb = getRect(b);
    if (Math.abs(ra.top - rb.top) > 8) return ra.top - rb.top;
    return ra.left - rb.left;
  });
}

// Keep routine moves local to a known layout. At section boundaries, or
// when a theme rearranges the items, fall back to full spatial navigation.
function adjacentControl(active: HTMLElement, dir: Dir, root: ParentNode) {
  if (
    (active.parentElement?.hasAttribute("data-mobile-grid-posters") ||
      active.parentElement?.hasAttribute("data-manga-browse-grid") ||
      active.parentElement?.parentElement?.hasAttribute("data-virtual-grid-row")) &&
    root.contains(active)
  ) {
    const next = adjacentPoster(active, dir, false);
    if (next && next.matches(SELECTOR) && isVisible(next)) return next;
  }
  if (!root.contains(active)) return null;
  if (dir === "left" || dir === "right") {
    const bar = active.closest<HTMLElement>("[data-tv-control-bar]");
    if (!bar || !root.contains(bar)) return null;
    const controls = bar.querySelectorAll<HTMLElement>(SELECTOR);
    const index = Array.prototype.indexOf.call(controls, active);
    if (index < 0) return null;
    const step = (dir === "right") !== (window.getComputedStyle(bar).direction === "rtl") ? 1 : -1;
    for (let i = index + step; i >= 0 && i < controls.length; i += step) {
      const next = controls[i]!;
      if (!isVisible(next)) continue;
      const outer = next.parentElement?.closest(SELECTOR);
      if (outer && bar.contains(outer)) break;
      return findBest(active, [next], dir);
    }
    return null;
  }
  const sidebar = active.closest<HTMLElement>("[data-harbor-sidebar], [data-tv-nav-zone]");
  if (sidebar && root.contains(sidebar) && isInSidebar(active)) {
    return findBest(active, getFocusable(sidebar).filter(isInSidebar), dir);
  }
  if (active.parentElement?.hasAttribute("data-tv-list")) {
    const next = dir === "up" ? active.previousElementSibling : active.nextElementSibling;
    return next instanceof HTMLElement && next.matches(SELECTOR) && isVisible(next)
      ? findBest(active, [next], dir)
      : null;
  }
  const row =
    active.closest<HTMLElement>("[data-episode-slot]") ??
    active.closest<HTMLElement>("[data-episode-list-row]");
  const next = dir === "up" ? row?.previousElementSibling : row?.nextElementSibling;
  if (
    !row ||
    !(next instanceof HTMLElement) ||
    !next.matches("[data-episode-slot],[data-episode-list-row]") ||
    !root.contains(next)
  )
    return null;
  return findBest(active, [...getFocusable(row), ...getFocusable(next)], dir);
}

export function moveFocus(dir: Dir, wrap: boolean = true): void {
  if (!isTvBuild()) return moveFocusInPage(dir, wrap);
  try {
    moveFocusInPage(dir, wrap, true);
  } finally {
    measurements = undefined;
  }
}
function moveFocusInPage(dir: Dir, wrap: boolean, cacheGeometry = false): void {
  hasTvNavigationIntent = true;
  setKeysModality();
  const rawActive = document.activeElement;
  const active =
    rawActive instanceof HTMLElement &&
    rawActive !== document.body &&
    rawActive !== document.documentElement &&
    isVisible(rawActive)
      ? rawActive
      : null;
  const root = movementRoot(active);
  if (
    active?.dataset?.sceneHome &&
    root.contains(active) &&
    !active.dispatchEvent(new CustomEvent("harbor:scene-move", { detail: dir, cancelable: true }))
  )
    return;
  if (cacheGeometry) measurements = { rects: new Map(), zones: new Map(), navRects: new Map() };
  if (active?.dataset?.sceneCatalog && dir === "up" && root.contains(active)) {
    // The full-height surface shares its center with the search pill.
    // Prefer the preceding row or hero, even when it has scrolled offscreen.
    const page = active.closest<HTMLElement>("[data-catalog-page]");
    if (page && root.contains(page)) {
      const top = active.getBoundingClientRect().top;
      const previous = getFocusable(page).filter(
        (el) => el !== active && el.getBoundingClientRect().bottom <= top + 1,
      );
      const target = findBest(active, previous, dir) ?? previous[previous.length - 1];
      if (target) {
        SFX.navigate(dir, getSoundType(target));
        focusElement(target, "center");
        return;
      }
    }
  }
  if (active && isTvBuild()) {
    const target = adjacentControl(active, dir, root);
    if (target) {
      SFX.navigate(dir, getSoundType(target));
      focusElement(target, dir === "up" || dir === "down" ? "center" : "none");
      return;
    }
  }
  let pool: HTMLElement[] | undefined;
  const visible = () => (pool ??= getFocusable(root));
  const inZone = (zone: ReturnType<typeof zoneOf>) => visible().filter((el) => zoneOf(el) === zone);
  const scroll = dir === "left" || dir === "right" ? "nearest" : "center";
  const horizontalDir = dir === "left" || dir === "right" ? dir : null;

  // The bar is the top of the page, so Up has nowhere left to go.
  if (active && dir === "up" && isTvBuild() && isInPageTopbar(active)) return;

  // The search pill sits far from a page's Play button, so distance alone sends the
  // remote to search on the way in and past the hero on the way down.
  if (
    active &&
    isTvBuild() &&
    ((horizontalDir && isInSidebar(active)) || (dir === "down" && isInPageTopbar(active)))
  ) {
    const primary = pagePrimary(root, true);
    if (
      primary &&
      (!horizontalDir || isTargetInHorizontalDirection(active, primary, horizontalDir))
    ) {
      SFX.navigate(dir, getSoundType(primary));
      focusElement(primary, "nearest");
      return;
    }
  }

  if (active && (dir === "up" || dir === "down")) {
    const adjacent =
      adjacentShelf(active, dir, root) ??
      (isTvBuild() ? adjacentPageSection(active, dir, root) : null);
    if (adjacent) {
      const target = chosenOf(adjacent, active);
      SFX.navigate(dir, getSoundType(target));
      focusElement(target, scroll);
      return;
    }
  }

  if (active && horizontalDir && !isInSidebar(active) && !isInTopChrome(active)) {
    const adjacent = adjacentRowCard(active, horizontalDir, root);
    if (adjacent) {
      SFX.navigate(horizontalDir, getSoundType(adjacent));
      focusElement(adjacent, scroll);
      return;
    }
    if (rowIsLoading(active, horizontalDir)) return;
    // Below, a neighbour is only looked for in the same zone: a card beside the hero is none.
    if (!hasHorizontalNeighborInRow(active, horizontalDir, inZone(zoneOf(active)))) {
      const box = sideBoxOf(active);
      const that = visible().filter((el) =>
        isTargetInHorizontalDirection(active, el, horizontalDir),
      );
      const besideBox = box
        ? that.filter(
            (el) =>
              !isInNav(el) && !isInTopChrome(el) && !box.contains(el) && standsBeside(box, el),
          )
        : that.filter((el) => {
            const other = sideBoxOf(el);
            return !!other && standsBeside(other, active);
          });
      const menu = that.filter(isInSidebar);
      const targetNav = box
        ? (findClosestByY(active, besideBox) ?? findClosestByY(active, menu))
        : findClosestByY(active, [...menu, ...besideBox]);
      if (targetNav && isTargetInHorizontalDirection(active, targetNav, horizontalDir)) {
        SFX.navigate(horizontalDir, getSoundType(targetNav));
        focusElement(targetNav, "none");
        return;
      }
      // The row ended away from the sidebar (or this layout has none) — stay put.
      return;
    }
  }

  if (active && horizontalDir && isInSidebar(active)) {
    // Harbor's hidden menu slides in over the page: what it covers still lies further in.
    const inward = document.documentElement.dir === "rtl" ? "left" : "right";
    const inHiddenMenu = active.closest('aside[data-harbor-menu="hidden"]') !== null;
    // Nothing lies further out, and leaving would shut the menu and lose the place in the page.
    if (inHiddenMenu && horizontalDir !== inward) return;
    const overPage = inHiddenMenu;
    const contentItems = visible().filter(
      (el) =>
        !isInSidebar(el) &&
        !isInTopChrome(el) &&
        (overPage || isTargetInHorizontalDirection(active, el, horizontalDir)),
    );
    const targetContent = findClosestByY(active, contentItems);
    if (
      (overPage && targetContent) ||
      (targetContent && isTargetInHorizontalDirection(active, targetContent, horizontalDir))
    ) {
      SFX.navigate(horizontalDir, getSoundType(targetContent));
      focusElement(targetContent, "center");
      return;
    }
    // Spatial match failed — force exit to first content, hero, or chrome item.
    const heroItems = inZone("hero");
    const firstHero = getInitialFocus(heroItems);
    if (firstHero) {
      SFX.navigate(horizontalDir, getSoundType(firstHero));
      focusElement(firstHero, "center");
      return;
    }
    const allContent = inZone("content");
    const firstContent = getInitialFocus(allContent);
    if (firstContent) {
      SFX.navigate(horizontalDir, getSoundType(firstContent));
      focusElement(firstContent, "center");
      return;
    }
    // No content or hero — stay in sidebar.
  }

  // Sidebar Up → jump to top chrome if present.
  if (active && dir === "up" && isInSidebar(active)) {
    const navAll = inZone("nav");
    const above = findBest(active, navAll, "up");
    if (!above) {
      const topItems = visible().filter(isInTopChrome);
      const target = findClosestByX(active, topItems) ?? topItems[0];
      if (target) {
        SFX.navigate(dir, getSoundType(target));
        focusElement(target, "none");
        return;
      }
    }
  }

  // Top chrome is its own nav strip — Down leaves to hero (if present) or page content.
  if (active && dir === "down" && isInTopChrome(active)) {
    const heroItems = inZone("hero");
    if (heroItems.length > 0) {
      const target = findClosestByX(active, heroItems) ?? getInitialFocus(heroItems);
      if (target) {
        SFX.navigate(dir, getSoundType(target));
        focusElement(target, "center");
        return;
      }
    }
    const contentItems = inZone("content");
    const nearest = findClosestByX(active, contentItems);
    const target = nearest ? chosenOf(nearest, active) : getInitialFocus(contentItems);
    if (target) {
      SFX.navigate(dir, getSoundType(target));
      focusElement(target, "center");
      return;
    }
  }

  const zone = active ? zoneOf(active) : "content";
  const all = inZone(zone);
  if (!all.length) {
    const nav = getNavFocusTarget();
    if (nav && isVisible(nav)) {
      SFX.navigate(dir, getSoundType(nav));
      focusElement(nav, isInTopChrome(nav) ? "none" : "center");
    }
    return;
  }

  if (!active || !all.includes(active)) {
    // The button in use is gone, or its page is still being drawn: carry on where one was.
    const left = leftFrom.get(pageDepth);
    const layer = left && root === document ? document.querySelector(LAYER_SELECTOR) : null;
    const near = left && layer ? nearestOnScreen(layer, left) : null;
    if (near) {
      SFX.navigate(dir, getSoundType(near));
      focusElement(near, "nearest");
      return;
    }
    // Prefer page primary CTA over DOM-order (avoids sidebar collapse).
    if (zone === "content") {
      const marked = pagePrimary(root);
      if (marked) {
        focusElement(marked, "center");
        return;
      }
    }
    const first = getInitialFocus(all);
    if (first) {
      SFX.navigate(dir, getSoundType(first));
      focusElement(first, "center");
      return;
    }
    const nav = getNavFocusTarget();
    if (nav && isVisible(nav)) {
      SFX.navigate(dir, getSoundType(nav));
      focusElement(nav, isInTopChrome(nav) ? "none" : "center");
      return;
    }
    return;
  }

  if (zone === "hero" && (dir === "up" || dir === "down")) {
    const inside = findBest(active, all, dir);
    if (inside) {
      SFX.navigate(dir, getSoundType(inside));
      focusElement(inside, scroll);
      return;
    }
    const src = getRect(active);
    if (dir === "down") {
      const contentItems = inZone("content").filter((el) => getRect(el).cy > src.cy);
      const nearest = findClosestByX(active, contentItems);
      const target = nearest ? chosenOf(nearest, active) : getInitialFocus(contentItems);
      if (target) {
        SFX.navigate(dir, getSoundType(target));
        focusElement(target, "center");
        return;
      }
    }
    if (dir === "up") {
      const chrome = visible().filter(isInTopChrome);
      const topItems = chrome.length
        ? chrome
        : inZone("content").filter((el) => getRect(el).cy < src.cy);
      if (topItems.length > 0) {
        const target = findClosestByX(active, topItems) ?? topItems[0];
        if (target) {
          SFX.navigate(dir, getSoundType(target));
          focusElement(target, "none");
          return;
        }
      }
    }
    return;
  }

  if (zone === "chrome" && (dir === "left" || dir === "right")) {
    const sorted = [...all].sort((a, b) => getRect(a).cx - getRect(b).cx);
    if (sorted.length > 0) {
      const activeRect = getRect(active);
      let next: HTMLElement | null = null;
      if (dir === "right") {
        next = sorted.find((el) => getRect(el).cx > activeRect.cx + 4) ?? (wrap ? sorted[0] : null);
      } else {
        const leftItems = sorted.filter((el) => getRect(el).cx < activeRect.cx - 4);
        next = leftItems[leftItems.length - 1] ?? (wrap ? sorted[sorted.length - 1] : null);
      }
      if (next && next !== active) {
        SFX.navigate(dir, getSoundType(next));
        focusElement(next, "none");
        return;
      }
    }
  }

  // The bar floats over a scrolled page and would always be the nearest thing above.
  const pastTopbar = dir === "up" && zone === "content" && isTvBuild();
  // A floating button ("Back to top") lies between two rows wherever the page stands. Only
  // the end of the page leads to it, or it would catch the keys on their way down.
  let onPage = pastTopbar ? all.filter((el) => !isInPageTopbar(el)) : all;
  let floating: HTMLElement | null = null;
  let best = findBest(active, onPage, dir);
  while (best && zone === "content" && !horizontalDir && floatsOver(best, active)) {
    const over = best;
    floating ??= over;
    onPage = onPage.filter((el) => el !== over);
    best = findBest(active, onPage, dir);
  }
  if (best) {
    if (!horizontalDir) {
      best = wayBack(active, onPage, dir) ?? chosenOf(mainOfLine(best, active), active);
      lastStep = active.closest("[data-tv-way-back]") ? { from: active, to: best, dir } : null;
    }
    SFX.navigate(dir, getSoundType(best));
    focusElement(best, scroll);
    return;
  }

  // Don't wrap Left/Right onto another shelf when the current row is exhausted.
  if (dir === "left" || dir === "right") return;

  // Content with nowhere above → enter hero (if present) or the top chrome strip.
  if (dir === "up" && zone === "content") {
    const top = getRect(active).cy;
    const heroItems = inZone("hero").filter((el) => getRect(el).cy < top);
    if (heroItems.length > 0) {
      const target = findClosestByX(active, heroItems) ?? getInitialFocus(heroItems);
      if (target) {
        SFX.navigate(dir, getSoundType(target));
        focusElement(target, "center");
        return;
      }
    }
    const chrome = visible().filter(isInTopChrome);
    const topItems = chrome.length || !pastTopbar ? chrome : all.filter(isInPageTopbar);
    const target =
      findBest(active, topItems, "up") ?? findClosestByX(active, topItems) ?? topItems[0];
    if (target) {
      SFX.navigate(dir, getSoundType(target));
      focusElement(target, "none");
      return;
    }
  }

  // Content with nowhere below: try finding any focusable item below active, or scroll
  if (dir === "down" && zone === "content") {
    const src = getRect(active);
    const below = onPage.filter((el) => {
      const dst = getRect(el);
      return dst.cy > src.cy + 8 && dst.top >= src.bottom - AXIS_TOLERANCE;
    });
    if (below.length > 0) {
      const target = findClosestByX(active, below) ?? below[0];
      if (target) {
        SFX.navigate(dir, getSoundType(target));
        focusElement(target, "center");
        return;
      }
    }
    const scroller =
      root instanceof HTMLElement
        ? scrollerIn(root, active)
        : (document.querySelector<HTMLElement>("main") ?? document.documentElement);
    if (scroller && scroller.scrollHeight > scroller.scrollTop + scroller.clientHeight + 40) {
      const room = src.top - scroller.getBoundingClientRect().top - TOP_BAR_PX;
      const top = waitsBelow(scroller, src.bottom) ? Math.min(340, room) : 340;
      if (top > 0) scroller.scrollBy({ top, behavior: "smooth" });
      return;
    }
  }

  if (floating) {
    SFX.navigate(dir, getSoundType(floating));
    focusElement(floating, "none");
    return;
  }

  if (wrap) {
    const ordered = getSpatialOrder(all);
    const idx = ordered.indexOf(active);
    if (idx >= 0) {
      const next =
        dir === "down"
          ? (ordered[idx + 1] ?? ordered[0])
          : (ordered[idx - 1] ?? ordered[ordered.length - 1]);
      if (next) {
        SFX.navigate(dir, getSoundType(next));
        focusElement(next, scroll);
      }
    }
  }
}

/**
 * Back shuts Harbor's hidden side menu before it leaves the page, and what lies over the menu
 * before that. False when there is nothing to shut.
 */
function closeHiddenMenu(): boolean {
  // A menu that shows itself (themes/harbor/use-menu-hello.ts) ends with any key and takes none.
  const menu = document.querySelector<HTMLElement>(
    'aside[data-harbor-menu="hidden"]:not([data-harbor-menu-hello])',
  );
  // Only the stylesheet opens the menu (themes/harbor/menu.css), so only it knows that it is open.
  if (
    !menu ||
    menu.getAttribute("aria-hidden") === "true" ||
    getComputedStyle(menu).getPropertyValue("--harbor-menu-shut").trim() !== "0"
  )
    return false;
  const over = menu.querySelector<HTMLElement>(MODAL_CLOSE_SELECTOR);
  if (over) {
    over.click();
    return true;
  }
  // The Games page opened it with a button of its own and shuts it by itself.
  if (menu.closest("[data-games-navigation]")) return false;
  const byMouse = inputModality === "pointer";
  // A mouse that rests on the menu holds it only while the mouse is in use.
  setKeysModality();
  const inMenu = () => menu.contains(document.activeElement);
  if (inMenu() && !byMouse) moveFocus(document.documentElement.dir === "rtl" ? "left" : "right");
  if (inMenu()) (document.activeElement as HTMLElement).blur();
  return true;
}

type TVNavigationOptions = {
  enabled?: boolean;
  wrap?: boolean;
  arrows?: boolean;
  /** Return an initial focus target to spend this press revealing the controls. */
  revealControls?: (input: Dir | "select") => HTMLElement | null;
  onBack?: () => boolean;
  onBackToNav?: () => void;
};

type RemoteBackFns = {
  onBack?: () => boolean;
  onBackToNav?: () => void;
  wrap?: boolean;
};

let remoteBackFns: RemoteBackFns = {};
let remoteBackOwner: object | null = null;

/**
 * When a popover/menu opens, move TV focus into its data-tv-focus-scope so
 * arrows stay in the menu instead of jumping to page content underneath.
 */
export function useTvFocusScope(open: boolean, rootRef: RefObject<HTMLElement | null>) {
  useEffect(() => {
    if (!open) return;
    const id = window.requestAnimationFrame(() => {
      const root = rootRef.current;
      if (!root) return;
      const scope = root.matches("[data-tv-focus-scope]")
        ? root
        : root.querySelector<HTMLElement>("[data-tv-focus-scope]");
      if (!scope || !isVisible(scope)) return;
      const target =
        scope.querySelector<HTMLElement>("[data-tv-initial-focus]") ??
        getFocusable(scope)[0] ??
        null;
      if (target) focusElement(target);
    });
    return () => window.cancelAnimationFrame(id);
  }, [open, rootRef]);
}

/** Hands the keys to a menu that was opened with them, and back to its button afterwards. */
export function holdTvMenu(menu: HTMLElement): () => void {
  const active = document.activeElement;
  // A field that takes the keys by itself had them before this ran.
  // A button that is switched off while it waits has lost them, but was the last to have them.
  const outside = active === document.body && lastFocusedEl?.isConnected ? lastFocusedEl : active;
  const opener = menu.contains(active) ? enteredFrom.get(menu) : outside;
  if (!navEnabled || inputModality === "pointer") return () => {};
  // A list under a text field belongs to the typing.
  if (!(opener instanceof HTMLElement) || isEditable(opener)) return () => {};
  const id = window.requestAnimationFrame(() => {
    if (menu.contains(document.activeElement)) return;
    const first = getInitialFocus(getFocusable(menu));
    if (first) focusElement(first, "nearest");
  });
  // The press that opened it may still be held, and would answer what has the keys now.
  const held = (e: KeyboardEvent) => {
    if (!e.repeat || (e.key !== "Enter" && e.key !== " ")) return;
    e.preventDefault();
    e.stopPropagation();
  };
  const letGo = () => menu.removeEventListener("keydown", held, true);
  menu.addEventListener("keydown", held, true);
  window.addEventListener("keyup", letGo, { capture: true, once: true });
  return () => {
    window.cancelAnimationFrame(id);
    window.removeEventListener("keyup", letGo, true);
    const active = document.activeElement;
    const lost = !active || active === document.body || menu.contains(active);
    if (!opener.isConnected || opener === document.body) return;
    if (lost) focusElement(opener, "nearest");
    // Its line has opened a window with a field, which had the keys at once: they go on from there.
    const next = active?.closest<HTMLElement>("[data-tv-focus-scope]");
    if (next && !lost && !next.contains(opener)) enteredFrom.set(next, opener);
  };
}

export function useKeyboardNavigation(options: TVNavigationOptions = {}) {
  const { enabled = true, wrap = true, arrows = true, onBack, onBackToNav } = options;
  const onBackRef = useRef(onBack);
  const onBackToNavRef = useRef(onBackToNav);
  const wrapRef = useRef(wrap);
  const arrowsRef = useRef(arrows);
  const revealRef = useRef(options.revealControls);
  revealRef.current = options.revealControls;
  onBackRef.current = onBack;
  onBackToNavRef.current = onBackToNav;
  wrapRef.current = wrap;
  arrowsRef.current = arrows;

  useEffect(() => {
    navEnabled = enabled;
    if (enabled) return;
    clearTvFocusRing();
    if (activeSearchEditEl) {
      activeSearchEditEl.removeAttribute("data-search-editing");
      activeSearchEditEl = null;
    }
    document.querySelectorAll<HTMLElement>('[data-search-nav-mode="true"]').forEach((field) => {
      clearSearchNavMode(field);
    });
  }, [enabled]);

  // Focus styling needs input modality even when TV navigation is disabled.
  useEffect(() => {
    const onPointerDown = () => setPointerModality();
    const onPointerMove = (e: PointerEvent) => notePointerMove(e.screenX, e.screenY);
    const onWheel = () => setPointerModality();
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Tab") setKeysModality();
      // Big Picture moves its own highlight. The page it opens still has to
      // know a remote is in use, or it waits for an arrow key to show one.
      if (!navEnabled && getDirection(e) && document.querySelector("[data-bp-root]")) {
        hasTvNavigationIntent = true;
        setKeysModality();
      }
    };
    window.addEventListener("pointerdown", onPointerDown, true);
    window.addEventListener("pointermove", onPointerMove, true);
    window.addEventListener("wheel", onWheel, { capture: true, passive: true });
    window.addEventListener("keydown", onKeyDown, true);
    return () => {
      window.removeEventListener("pointerdown", onPointerDown, true);
      window.removeEventListener("pointermove", onPointerMove, true);
      window.removeEventListener("wheel", onWheel, true);
      window.removeEventListener("keydown", onKeyDown, true);
    };
  }, []);

  // F6 is WebView2 pane-focus: on this frameless window it tears down the
  // renderer instead. Nothing binds F6, so swallow it before default handling.
  useEffect(() => {
    const swallowF6 = (e: KeyboardEvent) => {
      if (e.key !== "F6" || e.defaultPrevented) return;
      e.preventDefault();
    };
    window.addEventListener("keydown", swallowF6);
    return () => window.removeEventListener("keydown", swallowF6);
  }, []);

  useEffect(() => {
    if (!enabled) return;
    const owner = {};

    const runBack = (event?: KeyboardEvent) => {
      SFX.close();
      // Always swallow Back/Escape so WebView/OS never treat it as close-app.
      event?.preventDefault();
      event?.stopPropagation();
      // One press closes one window, also where that window listens for Escape itself.
      const closed = () => {
        event?.stopImmediatePropagation();
        return true;
      };
      settleFocusAfterPress();
      if (closeTopFocusScope()) return closed();
      const modal = getActiveModal(
        document.activeElement instanceof HTMLElement ? document.activeElement : null,
      );
      if (modal) {
        const closer = modal.querySelector<HTMLElement>(MODAL_CLOSE_SELECTOR);
        if (closer) {
          closer.click();
          return closed();
        }
      }
      if (closeTopBackLayer(leave)) return closed();
      return leave();
    };
    const leave = () => {
      const modal = getActiveModal(
        document.activeElement instanceof HTMLElement ? document.activeElement : null,
      );
      if (!modal && closeHiddenMenu()) return true;
      const handled = onBackRef.current ? onBackRef.current() : false;
      // The navigation lies behind a window that has no closer of its own.
      if (!handled && !modal?.matches('[aria-modal="true"]')) {
        if (onBackToNavRef.current) {
          onBackToNavRef.current();

          // Let React/App finish restoring the nav, then focus and center
          // the active orange item so the orange and white markers stay together.
          window.requestAnimationFrame(() => {
            window.requestAnimationFrame(focusNavChrome);
          });
        } else {
          focusNavChrome();
        }
      }
      return true;
    };

    remoteBackFns = {
      onBack: () => runBack(),
      onBackToNav: onBackToNav ? () => onBackToNavRef.current?.() : undefined,
      wrap,
    };
    remoteBackOwner = owner;

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.defaultPrevented || isRelayedEscape(e)) return;
      if (e.altKey || e.ctrlKey || e.metaKey) return;
      // Settings is listening for a new shortcut, and any key may be the one.
      if (document.documentElement.hasAttribute("data-capturing-keys")) return;
      // These portals own their nearest-layer Back behavior. App's capture
      // listener mounts first, so even Escape must reach the owning surface.
      if (navigationSurfaces("context")[0]) {
        if (isBackKey(e) && e.key !== "Escape") {
          e.preventDefault();
          e.stopImmediatePropagation();
          dispatchTvNav("back", e.repeat);
        }
        return;
      }

      // Tab is native keyboard navigation, but does not call moveFocus().
      // Restore keyboard modality so its focus cues are not hidden after mouse use.
      if (e.key === "Tab") setKeysModality();
      reflectCardFocus();

      const target = e.target instanceof HTMLElement ? e.target : null;
      const active = document.activeElement instanceof HTMLElement ? document.activeElement : null;

      const activeIsSearch = isSearchLikeField(active);
      const isEditingSearch = !!activeSearchEditEl && activeSearchEditEl === active;
      const isNavigatingSearch =
        activeIsSearch &&
        !!active?.hasAttribute("data-search-nav-mode") &&
        !e.isComposing &&
        e.key !== "Process" &&
        document.hasFocus();

      const isSearchOverlayAutoText =
        !!active &&
        active.matches("[data-tv-text-auto]") &&
        !!active.closest("[data-search-overlay]");

      /*
       * Search Overlay is a direct typing surface, not a TV navigation surface.
       * Keep the global Back/Escape behavior, but pass every other key directly
       * to the input, including text, Enter, Backspace, left and right. Up and down
       * do nothing in a field of one line: they lead to the results.
       */
      const typing = e.isComposing || e.key === "Process" || e.key.length === 1;
      const leaving = typing ? null : getDirection(e);
      if (isSearchOverlayAutoText && (leaving === "up" || leaving === "down")) {
        if (!arrowsRef.current) return;
        e.preventDefault();
        e.stopPropagation();
        active.removeAttribute("data-search-editing");
        activeSearchEditEl = null;
        clearSearchVisualFocus();
        moveFocus(leaving, wrapRef.current);
        return;
      }

      if (isSearchOverlayAutoText) {
        clearSearchNavMode(active);
        activeSearchEditEl = active;
        active.removeAttribute("data-tv-focused");
        active.setAttribute("data-search-editing", "true");
        // Drop stale rings elsewhere, then ring this field's own container.
        clearSearchVisualFocus();
        markSearchEditingVisual(active);

        if (isBackKey(e)) {
          e.preventDefault();
          e.stopPropagation();
          active.removeAttribute("data-search-editing");
          activeSearchEditEl = null;
          runBack();
        }
        return;
      }

      // A field that clears on Escape gets that press while it still holds text.
      if (
        e.key === "Escape" &&
        active instanceof HTMLInputElement &&
        active.value &&
        active.hasAttribute("data-escape-clears")
      )
        return;

      if (e.key === "Escape" && isEditingSearch) {
        e.preventDefault();
        e.stopPropagation();
        SFX.close();
        exitSearchEditMode();
        return;
      }

      if (isBackKey(e)) {
        // A held key repeats keydown. Once the first press closes the top layer
        // (e.g. player chat history), a repeat would fall through to leaving
        // the player. The player's own shortcut handler ignores repeats too.
        if (e.repeat) {
          e.preventDefault();
          e.stopPropagation();
          return;
        }
        runBack(e);
        return;
      }

      const targetIsArrowField =
        !!target?.matches(ARROW_FIELD_SELECTOR) && document.activeElement === target;

      const targetIsSelect =
        target instanceof HTMLSelectElement &&
        !target.disabled &&
        document.activeElement === target;

      const dir = getDirection(e);

      const select =
        e.key === "Enter" || e.code === "Enter" || e.keyCode === 13 || e.keyCode === 23;
      if (
        revealRef.current &&
        (dir || select) &&
        !e.shiftKey &&
        !isEditable(target) &&
        !isLocallyManaged(target) &&
        !getActiveModal(active) &&
        !getTopFocusScope()?.matches(":not([data-harbor-player])")
      ) {
        const control = revealRef.current(dir ?? "select");
        if (control) {
          e.preventDefault();
          e.stopPropagation();
          hasTvNavigationIntent = true;
          setKeysModality();
          focusElement(control, "none");
          return;
        }
      }

      // The open manga reader owns its directional shortcuts. Do not steal
      // them for global spatial focus navigation, even if focus is on body.
      if (
        dir &&
        !e.shiftKey &&
        navigationSurfaces("reader")[0] &&
        !document.querySelector(
          '[data-reader-panel],[data-reader-keyboard-overlay],[data-dropdown-menu],dialog[open],[aria-modal="true"]',
        ) &&
        !targetIsArrowField &&
        !targetIsSelect &&
        !isEditable(target) &&
        !isLocallyManaged(target)
      )
        return;

      if (dir && (targetIsArrowField || targetIsSelect)) {
        if (!arrowsRef.current) return;
        if ((dir === "left" || dir === "right") && target?.matches(SIDEWAYS_FIELD_SELECTOR)) return;
        e.preventDefault();
        e.stopPropagation();
        moveFocus(dir, wrapRef.current);
        return;
      }

      if (dir && activeIsSearch && !isEditingSearch) {
        if (!arrowsRef.current) return;
        e.preventDefault();
        e.stopPropagation();
        moveFocus(dir, wrapRef.current);
        return;
      }

      if (e.key === "Enter" && target?.matches('input[type="radio"], input[type="checkbox"]')) {
        e.preventDefault();
        e.stopPropagation();
        target.click();
        return;
      }

      if (!isNavigatingSearch && !shouldHandleGlobalKeyboardEvent(e)) return;
      if (isLocallyManaged(target, dir)) return;
      if (activeIsSearch && isEditingSearch) return;
      if (isEditable(target) && !isSearchLikeField(target)) return;

      if (dir) {
        if (!arrowsRef.current) return;
        e.preventDefault();
        e.stopPropagation();
        moveFocus(dir, wrapRef.current);
        return;
      }

      const isCenter =
        CENTER_KEYCODES.has(e.keyCode) ||
        e.key === "Enter" ||
        e.code === "Enter" ||
        e.key === " " ||
        e.code === "Space";

      if (activeIsSearch && !isEditingSearch && !isCenter) {
        const wouldEditText =
          e.key.length === 1 ||
          e.key === "Backspace" ||
          e.key === "Delete" ||
          e.key === "Home" ||
          e.key === "End";

        if (wouldEditText) {
          e.preventDefault();
          e.stopPropagation();
        }
        return;
      }

      if (!isCenter) return;
      if (isLocallyManaged(target)) return;

      const currentActive =
        document.activeElement instanceof HTMLElement ? document.activeElement : null;
      // There is no control to activate when focus is on the document.
      // A synthetic body click would swallow the player's Space shortcut.
      if (
        !currentActive ||
        currentActive === document.body ||
        currentActive === document.documentElement
      )
        return;

      // OK can open a new page before the first directional press on a TV.
      // Native buttons handle Enter themselves, so record navigation intent here.
      hasTvNavigationIntent = true;

      if (isSearchLikeField(currentActive)) {
        e.preventDefault();
        e.stopPropagation();
        SFX.open();
        enterSearchEditMode(currentActive);
        return;
      }

      if (isEditable(currentActive) && !isSearchLikeField(currentActive)) return;

      const nativeClickable = currentActive.matches(
        'button, a[href], input[type="button"], input[type="submit"], input[type="checkbox"], input[type="radio"]',
      );
      // Inside a card that is a button too, the card would take the same press for itself.
      const inCard = !!currentActive.parentElement?.closest('[role="button"]');
      if (nativeClickable && !inCard) return;

      e.preventDefault();
      e.stopPropagation();
      currentActive.click();
    };

    const onBeforeInput = (e: InputEvent) => {
      const active = document.activeElement instanceof HTMLElement ? document.activeElement : null;
      if (!active || !isSearchLikeField(active)) return;
      if (!active.hasAttribute("data-search-nav-mode")) return;

      e.preventDefault();
      e.stopPropagation();
    };

    const onFocusIn = (e: FocusEvent) => {
      const field = e.target instanceof HTMLElement ? e.target : null;
      if (inputModality !== "keys" || !field) return;
      const entered = field.closest<HTMLElement>("[data-tv-focus-scope]");
      const from = e.relatedTarget;
      if (entered && from instanceof HTMLElement && !entered.contains(from))
        enteredFrom.set(entered, from);
      if (field.matches("[data-tv-text-auto]") || activeSearchEditEl === field) return;

      if (!isSearchLikeField(field) || !field.closest("[data-tv-text-field]")) {
        clearTvFocusRing(field);
        return;
      }

      const visual = getSearchFocusVisual(field);
      const alreadyMarked =
        field.hasAttribute("data-search-nav-mode") &&
        field.hasAttribute("data-tv-focused") &&
        visual?.hasAttribute("data-tv-search-nav-focused");
      if (!alreadyMarked) focusElement(field, "nearest");
    };

    const onPointerDown = (e: PointerEvent) => {
      setPointerModality();
      const pointerTarget = e.target instanceof HTMLElement ? e.target : null;
      const clickedTextField = pointerTarget?.closest<HTMLElement>("input, textarea");
      const clickedSearch =
        clickedTextField && isSearchLikeField(clickedTextField) ? clickedTextField : null;

      if (activeSearchEditEl && activeSearchEditEl !== clickedSearch) {
        activeSearchEditEl.removeAttribute("data-search-editing");
        setSearchNavMode(activeSearchEditEl);
        activeSearchEditEl = null;
      }

      clearTvFocusRing();

      // Mouse/touch on any supported search/text field enters editing mode
      // immediately without requiring Enter or Space.
      if (clickedSearch) {
        clearSearchNavMode(clickedSearch);

        window.requestAnimationFrame(() => {
          enterSearchEditMode(clickedSearch);
        });
        return;
      }

      // Clicking anywhere else exits TV navigation focus.
      window.requestAnimationFrame(() => {
        clearTvFocusRing();

        const focused =
          document.activeElement instanceof HTMLElement ? document.activeElement : null;

        // Menus and embedded surfaces own focus; blurring their host can close
        // a menu before the pointer's click reaches the selected item.
        if (focused && !isEditable(focused) && !isLocallyManaged(focused)) focused.blur();
      });
    };

    const onOpen = (e: MouseEvent) => {
      settleFocusAfterPress(e.target);
    };
    window.addEventListener("keydown", onKeyDown, true);
    window.addEventListener("beforeinput", onBeforeInput, true);
    window.addEventListener("focusin", onFocusIn, true);
    window.addEventListener("focusin", reflectCardFocus, true);
    window.addEventListener("focusout", reflectCardFocus, true);
    window.addEventListener("click", onOpen, true);
    window.addEventListener("pointerdown", onPointerDown, true);

    return () => {
      window.removeEventListener("keydown", onKeyDown, true);
      window.removeEventListener("beforeinput", onBeforeInput, true);
      window.removeEventListener("focusin", onFocusIn, true);
      window.removeEventListener("focusin", reflectCardFocus, true);
      window.removeEventListener("focusout", reflectCardFocus, true);
      window.removeEventListener("click", onOpen, true);
      window.removeEventListener("pointerdown", onPointerDown, true);
      if (remoteBackOwner === owner) {
        remoteBackFns = {};
        remoteBackOwner = null;
      }
      if (activeSearchEditEl) {
        activeSearchEditEl.removeAttribute("data-search-editing");
        activeSearchEditEl = null;
      }

      document.querySelectorAll<HTMLElement>('[data-search-nav-mode="true"]').forEach((field) => {
        clearSearchNavMode(field);
      });
    };
    // onBack/onBackToNav are mirrored into refs — omit them so unstable inline
    // callbacks (for example, in the player) do not rebind the capture listener.
  }, [enabled, wrap, arrows]);
}

const TV_NAV_KEY: Record<Dir | "back" | "prevTab" | "nextTab" | "options", string> = {
  up: "ArrowUp",
  down: "ArrowDown",
  left: "ArrowLeft",
  right: "ArrowRight",
  back: "Escape",
  prevTab: "PageUp",
  nextTab: "PageDown",
  options: "ContextMenu",
};

/**
 * Gamepad / remote entry point.
 * Direct movement keeps smooth HTPC behavior, while auxiliary buttons
 * dispatch synthetic key events.
 */
export function dispatchTvNav(
  action: Dir | "select" | "back" | "home" | "prevTab" | "nextTab" | "options",
  repeat = false,
): void {
  hasTvNavigationIntent = true;
  window.dispatchEvent(new Event("harbor:user-activity"));
  const contextLayer = navigationSurfaces("context")[0];
  if (contextLayer) {
    hoveredEl = null;
    const active = document.activeElement;
    const sink = active instanceof HTMLElement ? active : window;
    const key = action === "select" ? "Enter" : action === "home" ? "Home" : TV_NAV_KEY[action];
    if (key) {
      const event = new KeyboardEvent("keydown", {
        key,
        code: key,
        bubbles: true,
        cancelable: true,
        repeat,
      });
      sink.dispatchEvent(event);
      // Synthetic Enter has no native button activation. Give the owning layer
      // first refusal, then activate its still-focused command exactly once.
      if (
        action === "select" &&
        !repeat &&
        !event.defaultPrevented &&
        active instanceof HTMLElement &&
        active.isConnected &&
        document.activeElement === active &&
        active.closest("[data-harbor-context-layer],[data-harbor-image-viewer]") &&
        !isEditable(active)
      )
        active.click();
    }
    return;
  }
  if (action === "home") {
    const homeNav = document.querySelector('[data-harbor-nav="home"]');
    if (homeNav instanceof HTMLElement) homeNav.click();
    return;
  }

  if (action === "select") {
    const active = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const target = hoveredEl ?? active;

    if (target && isSearchLikeField(target)) {
      SFX.open();
      enterSearchEditMode(target);
      return;
    }

    if (target && !isEditable(target)) {
      if (target !== active) target.focus({ preventScroll: true });
      target.click();
    }
    return;
  }

  if (action === "back") {
    const handled = remoteBackFns.onBack?.() ?? false;
    if (handled) return;
    if (remoteBackFns.onBackToNav) remoteBackFns.onBackToNav();
    else focusNavChrome();
    return;
  }

  const anchor = hoveredEl;
  const fromHover = !!anchor;
  if (anchor) {
    anchor.focus({ preventScroll: true });
    hoveredEl = null;
  }

  if (action === "up" || action === "down" || action === "left" || action === "right") {
    suppressFocusScroll = fromHover;
    moveFocus(action, remoteBackFns.wrap ?? true);
    suppressFocusScroll = false;
    return;
  }

  const key = TV_NAV_KEY[action];
  if (key) {
    suppressFocusScroll = fromHover;
    window.dispatchEvent(
      new KeyboardEvent("keydown", { key, code: key, bubbles: true, cancelable: true, repeat }),
    );
    suppressFocusScroll = false;
  }
}
