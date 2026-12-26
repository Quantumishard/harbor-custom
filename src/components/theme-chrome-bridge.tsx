import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { AccountMenuFloating } from "@/chrome/account-menu/account-menu-floating";
import { StatusPicker } from "@/chrome/sidebar/status-control";
import { AnchoredMenu, type MenuAnchor } from "@/components/anchored-menu";
import { NotificationCenter } from "@/components/notification-center/notification-center";
import { useAuth } from "@/lib/auth";
import { useActiveKid, useProfiles } from "@/lib/profiles";
import { useSettings } from "@/lib/settings";
import { isNuvioProviderActive } from "@/lib/nuvio/nuvio-client";
import { anchorFromElement, openAccountMenu } from "@/lib/social/account-menu-open";
import { openNotificationCenter } from "@/lib/social/notification-open";
import {
  currentStatus,
  setStatus,
  subscribeStatus,
  type PresenceStatus,
} from "@/lib/social/presence";
import { getUnreadCount, subscribeUnread } from "@/lib/social/unread-bridge";
import { isTvBuild } from "@/lib/platform";
import { activeLayout, getThemeById } from "@/lib/theme";
import { subscribeCustomThemes, type CustomTheme } from "@/lib/custom-themes";
import { runBlockedHarborCall } from "@/lib/theme-markup-calls";
import { useBigPictureEntry } from "@/chrome/use-big-picture-entry";
import { useThemePreview } from "@/lib/theme-preview";

const SCAN_MS = 1200;
const STATUS_EVENT = "harbor:open-status-picker";
const BIG_PICTURE_SLOT = "[data-harbor-bigpicture]";
const BIG_PICTURE_SLOT_FLAG = "data-harbor-bigpicture-slot";
// The nodes theme markup lives in: the active theme's and the Theme Studio's draft.
const MARKUP_IDS = ["harbor-custom-overlay", "harbor-studio-preview-html"];

const STATUS_COLORS: Record<string, string> = {
  online: "var(--color-success, #22c55e)",
  away: "var(--color-accent)",
  dnd: "var(--color-danger)",
  offline: "var(--color-ink-subtle)",
};

function syncStatusSlots(): void {
  const status = currentStatus();
  const slots = document.querySelectorAll<HTMLElement>("[data-harbor-status]");
  for (const el of Array.from(slots)) {
    if (el.getAttribute("data-status") !== status) el.setAttribute("data-status", status);
    const color = STATUS_COLORS[status] ?? STATUS_COLORS.offline;
    if (el.style.background !== color) el.style.background = color;
    if (el.style.pointerEvents !== "auto") el.style.pointerEvents = "auto";
    const cursor = "var(--harbor-cursor-pointer, pointer)";
    if (el.style.cursor !== cursor) el.style.cursor = cursor;
  }
}

function syncAvatarSlots(url: string | null): void {
  const slots = document.querySelectorAll<HTMLElement>("[data-harbor-avatar]");
  for (const el of Array.from(slots)) {
    if (el instanceof HTMLImageElement) {
      if (url) {
        if (el.src !== url) el.src = url;
        el.hidden = false;
        el.removeAttribute("data-empty");
      } else {
        el.hidden = true;
        el.setAttribute("data-empty", "");
      }
      continue;
    }
    const bg = url ? `url("${url}")` : "";
    if (el.style.backgroundImage !== bg) {
      el.style.backgroundImage = bg;
      el.style.backgroundSize = "cover";
      el.style.backgroundPosition = "center";
    }
    if (url) el.removeAttribute("data-empty");
    else el.setAttribute("data-empty", "");
  }
}

function syncUnreadSlots(count: number): void {
  const label = count > 9 ? "9+" : String(count);
  const slots = document.querySelectorAll<HTMLElement>("[data-harbor-unread]");
  for (const el of Array.from(slots)) {
    if (el.textContent !== label) el.textContent = label;
    el.setAttribute("data-count", String(count));
    if (count === 0) el.setAttribute("data-empty", "");
    else el.removeAttribute("data-empty");
  }
}

function syncBigPictureSlots(offer: boolean): void {
  const slots = document.querySelectorAll<HTMLElement>(BIG_PICTURE_SLOT);
  // index.css hides Harbor's own entry button while a theme supplies one.
  document.documentElement.toggleAttribute(BIG_PICTURE_SLOT_FLAG, slots.length > 0);
  for (const el of Array.from(slots)) {
    if (offer) el.removeAttribute("data-empty");
    else el.setAttribute("data-empty", "");
  }
}

function holdsBigPictureSlot(nodes: NodeList): boolean {
  return Array.from(nodes).some(
    (node) =>
      node instanceof Element &&
      (node.matches(BIG_PICTURE_SLOT) || node.querySelector(BIG_PICTURE_SLOT) !== null),
  );
}

function changesBigPictureSlots(record: MutationRecord): boolean {
  return (
    record.type === "attributes" ||
    holdsBigPictureSlot(record.addedNodes) ||
    holdsBigPictureSlot(record.removedNodes)
  );
}

type HarborApi = { search?: () => void; bigPicture?: () => void };

function harborApi(): HarborApi | undefined {
  return (window as unknown as { harbor?: HarborApi }).harbor;
}

function StatusPickerFloating() {
  const [anchor, setAnchor] = useState<MenuAnchor | null>(null);
  const anchorRef = useMemo(() => ({ current: anchor }), [anchor]);
  const [current, setCurrent] = useState<PresenceStatus>(currentStatus);
  const close = useCallback(() => setAnchor(null), []);

  useEffect(() => subscribeStatus(() => setCurrent(currentStatus())), []);

  useEffect(() => {
    const onOpen = (e: Event) => setAnchor(anchorFromElement((e as CustomEvent).detail));
    window.addEventListener(STATUS_EVENT, onOpen);
    return () => window.removeEventListener(STATUS_EVENT, onOpen);
  }, []);

  return (
    <AnchoredMenu
      anchorRef={anchorRef}
      open={anchor !== null}
      onClose={close}
      width={256}
      align="end"
      backdrop={false}
    >
      <StatusPicker
        current={current}
        placement="flow"
        onPick={(s) => {
          setStatus(s);
          close();
        }}
        onClose={close}
      />
    </AnchoredMenu>
  );
}

export function ThemeChromeBridge() {
  const { settings } = useSettings();
  const kid = useActiveKid();
  const preview = useThemePreview();
  const { activeProfile } = useProfiles();
  const { user } = useAuth();
  const isNuvio = settings.accountProvider === "nuvio" || isNuvioProviderActive();
  const avatarUrl = activeProfile?.avatar ?? (isNuvio ? null : (user?.avatar ?? null));
  const avatarRef = useRef(avatarUrl);
  avatarRef.current = avatarUrl;
  const bpOffer = useBigPictureEntry().offer;
  const bpOfferRef = useRef(bpOffer);
  bpOfferRef.current = bpOffer;

  useEffect(() => syncAvatarSlots(avatarUrl), [avatarUrl]);

  // Also when the selected theme or the custom HTML changes, so the flag on <html> follows the new
  // slots at once.
  useEffect(
    () => syncBigPictureSlots(bpOffer),
    [bpOffer, settings.theme.preset, settings.customHtml],
  );

  // A slot can come or go without that: with a store update, by a theme script, in the draft of the
  // Theme Studio. One that is not in the theme's markup is picked up by the scan below.
  const previewing = preview !== null;
  useEffect(() => {
    const observer = new MutationObserver((records) => {
      if (records.some(changesBigPictureSlots)) syncBigPictureSlots(bpOfferRef.current);
    });
    for (const id of MARKUP_IDS) {
      const markup = document.getElementById(id);
      if (!markup) continue;
      observer.observe(markup, {
        subtree: true,
        childList: true,
        attributeFilter: ["data-harbor-bigpicture"],
      });
    }
    syncBigPictureSlots(bpOfferRef.current);
    return () => observer.disconnect();
  }, [previewing]);

  useEffect(() => {
    document.documentElement.setAttribute("data-harbor-bridge", "1");
    return () => {
      document.documentElement.removeAttribute("data-harbor-bridge");
      document.documentElement.removeAttribute(BIG_PICTURE_SLOT_FLAG);
    };
  }, []);

  useEffect(() => {
    const onClick = (e: MouseEvent) => {
      const t = e.target;
      if (!(t instanceof Element)) return;
      const statusDot = t.closest("[data-harbor-status]");
      if (statusDot) {
        e.preventDefault();
        e.stopPropagation();
        window.dispatchEvent(new CustomEvent(STATUS_EVENT, { detail: statusDot }));
        return;
      }
      const bell = t.closest("[data-harbor-notifications]");
      if (bell) {
        e.preventDefault();
        e.stopPropagation();
        openNotificationCenter();
        return;
      }
      const account = t.closest("[data-harbor-account]");
      if (account) {
        if (account.getAttribute("data-harbor-account") === "own") return;
        e.preventDefault();
        e.stopPropagation();
        openAccountMenu(anchorFromElement(account));
        return;
      }
      const search = t.closest("[data-harbor-search]");
      if (search && !search.closest(".harbor-search-pill")) {
        e.preventDefault();
        e.stopPropagation();
        harborApi()?.search?.();
        return;
      }
      const bigPicture = t.closest("[data-harbor-bigpicture]");
      if (bigPicture) {
        e.preventDefault();
        e.stopPropagation();
        harborApi()?.bigPicture?.();
      }
    };
    document.addEventListener("click", onClick, true);
    return () => document.removeEventListener("click", onClick, true);
  }, []);

  // An inline handler runs at its element, after capture handlers, and not at all once the click was
  // stopped on the way. A bubble listener on document keeps that order for the handlers the CSP blocks.
  useEffect(() => {
    // The node CustomCodeMount renders next to this component, not just any element with its id.
    const markup = document.getElementById("harbor-custom-overlay");
    if (!markup) return;
    const onClick = (e: MouseEvent) => {
      if (e.target instanceof Element) runBlockedHarborCall(e.target, markup);
    };
    document.addEventListener("click", onClick);
    return () => document.removeEventListener("click", onClick);
  }, []);

  // CSS alone cannot add slots. A store edit can add markup or a script
  // without changing the preset ID, so follow that change as well.
  const scanSlots = useSyncExternalStore(
    subscribeCustomThemes,
    () => {
      if (!isTvBuild() || previewing || settings.customHtml || settings.customJs) return true;
      const theme = getThemeById(settings.theme.preset) as CustomTheme | null;
      return !!(theme?.html || theme?.js);
    },
    () => false,
  );
  useEffect(() => {
    if (!scanSlots) return;
    const stop = subscribeUnread(syncUnreadSlots);
    const stopStatus = subscribeStatus(syncStatusSlots);
    syncStatusSlots();
    const iv = window.setInterval(() => {
      syncUnreadSlots(getUnreadCount());
      syncStatusSlots();
      syncAvatarSlots(avatarRef.current);
      syncBigPictureSlots(bpOfferRef.current);
    }, SCAN_MS);
    return () => {
      stop();
      stopStatus();
      window.clearInterval(iv);
    };
  }, [scanSlots]);

  const layout = kid ? "sidebar" : preview ? preview.layout : activeLayout(settings.theme);
  const custom = layout === "custom";

  return (
    <>
      {custom ? <NotificationCenter trigger={false} /> : null}
      <AccountMenuFloating />
      <StatusPickerFloating />
    </>
  );
}
