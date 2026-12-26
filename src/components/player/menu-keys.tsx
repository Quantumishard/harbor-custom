import { useEffect, useRef, type RefObject } from "react";
import { getLeaveConfirm } from "@/lib/player/leave-confirm";

type OpenMenu = {
  box: HTMLElement;
  opener: HTMLElement | null;
  close: () => void;
};

const FOCUSABLE = ["button", "input", "select", "textarea", "a[href]", "[tabindex]"]
  .map((what) => `${what}:not(:disabled):not([tabindex="-1"])`)
  .join(", ");
const TEXT_FIELD =
  "input:not([type='range']):not([type='checkbox']), textarea, [contenteditable='true']";

/** The open menus over the film, the newest last. */
const menus: OpenMenu[] = [];

let keysCameLast = false;
if (typeof window !== "undefined") {
  window.addEventListener("keydown", () => (keysCameLast = true), true);
  window.addEventListener("pointerdown", () => (keysCameLast = false), true);
}
/** A gamepad or remote sends no key, but the navigation notes it. */
const withKeys = () =>
  keysCameLast || document.documentElement.getAttribute("data-input-modality") === "keys";

const isTextField = (el: Element | null) => !!el?.matches(TEXT_FIELD);

/** Whether Escape means something that lies over the menu, or a field beside it. */
function belongsElsewhere(e: KeyboardEvent, box: HTMLElement): boolean {
  const target = e.target instanceof Element ? e.target : null;
  if (getLeaveConfirm().open || target?.closest("[data-dropdown-menu]")) return true;
  if (isTextField(target) && !box.contains(target)) return true;
  const windows = document.querySelectorAll('[aria-modal="true"], [data-harbor-stream-switcher]');
  const top = windows[windows.length - 1];
  return !!top && !top.contains(box);
}

/**
 * Goes into the box of a menu over the film (it carries `data-tv-focus-scope`) while that is open.
 * Escape closes the menu and never reaches the player's close key. Opened with keys, the menu has
 * the focus, and its button has it again afterwards. Another menu that is open closes, unless
 * this one is `nested` in it. `returnTo` is for a button that is gone while the menu is open.
 */
export function PlayerMenuKeys({
  onClose,
  onBack = onClose,
  nested = false,
  returnTo,
}: {
  onClose: () => void;
  /** What Escape and Back do instead, in a menu that leaves one level at a time. */
  onBack?: () => void;
  nested?: boolean;
  returnTo?: RefObject<HTMLElement | null>;
}) {
  const ref = useRef<HTMLButtonElement>(null);
  const closeRef = useRef(onClose);
  closeRef.current = onClose;
  const backRef = useRef(onBack);
  backRef.current = onBack;

  useEffect(() => {
    const box = ref.current?.closest<HTMLElement>("[data-tv-focus-scope]");
    if (!box) return;
    const active = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const others = nested ? [] : [...menus];
    const from = others.find((menu) => menu.box.contains(active));
    const opener = from ? from.opener : active;
    const entry: OpenMenu = { box, opener, close: () => closeRef.current() };
    menus.push(entry);
    for (const other of others) other.close();

    const opened = withKeys();
    if (opened && !box.contains(active)) {
      const first = [...box.querySelectorAll<HTMLElement>(FOCUSABLE)].filter(
        (el) => el.checkVisibility?.() ?? true,
      );
      (first.find((el) => el.hasAttribute("data-tv-initial-focus")) ?? first[0])?.focus();
    }

    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || e.defaultPrevented || menus[menus.length - 1] !== entry) return;
      if (belongsElsewhere(e, box)) return;
      e.preventDefault();
      e.stopImmediatePropagation();
      if (!e.repeat) backRef.current();
    };
    window.addEventListener("keydown", onKey, true);
    return () => {
      window.removeEventListener("keydown", onKey, true);
      menus.splice(menus.indexOf(entry), 1);
      const now = document.activeElement;
      const lost = !now || now === document.body || box.contains(now);
      if (!lost || !(opened || withKeys())) return;
      (returnTo?.current ?? opener)?.focus();
    };
  }, [nested, returnTo]);

  // The remote's and the gamepad's Back press it.
  return (
    <button
      ref={ref}
      type="button"
      data-tv-modal-close
      tabIndex={-1}
      className="hidden"
      aria-hidden
      onClick={() => backRef.current()}
    />
  );
}
