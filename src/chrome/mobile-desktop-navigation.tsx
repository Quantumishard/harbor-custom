import { useSettings } from "@/lib/settings";
import { enterBigPicture } from "@/lib/big-picture";
import { flushSync } from "react-dom";
import {
  ArrowLeft,
  ArrowUpDown,
  ChevronDown,
  ChevronUp,
  Menu,
  Play,
  Search,
  Tv,
  X,
} from "lucide-react";
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useId,
  useRef,
  useState,
  useSyncExternalStore,
  type ReactNode,
} from "react";
import { ProfileAvatar } from "@/chrome/account-menu/account-menu-parts";
import { useSidebarNavigation } from "@/chrome/context-page-navigation";
import { AvatarImage } from "@/components/avatar-image";
import { DmUnreadBadge } from "@/components/dm/dm-unread-badge";
import { HarborMark } from "@/components/icons/harbor-mark";
import { MobileTabBarSurface } from "@/components/mobile-tab-bar-surface";
import { ParentalPinModal } from "@/components/parental-pin-modal";
import { useAuth } from "@/lib/auth";
import { pushBackHandler } from "@/lib/back-intercept";
import { useT } from "@/lib/i18n";
import { useParental } from "@/lib/parental";
import { useProfiles } from "@/lib/profiles";
import { useSearchActions } from "@/lib/search-context";
import { useDmUnreadBadgeCount } from "@/lib/social/dm-store";
import { currentAuthor, subscribeAuthor } from "@/lib/theme-auth";
import { useView, type View } from "@/lib/view";
import { movePhoneSection, splitPhoneNavigation } from "./navigation-policy";
import "./mobile-desktop-navigation.css";

const tabClass = "mobile-desktop-tab";
const tileClass = "mobile-desktop-menu-item";
// The menu unfolds by clipping, which leaves its layout alone. Open reaches past the edges, so the
// shadow grows in as well.
const MENU_OPEN = "inset(-60px -60px -60px -60px round var(--radius-xl))";
function menuFolded(panel: HTMLElement, button: HTMLElement | null): string {
  const hidden = Math.max(0, panel.offsetHeight - (button?.offsetHeight ?? 60));
  const [top, bottom] = panel.hasAttribute("data-below") ? [0, hidden] : [hidden, 0];
  return `inset(${top}px 0px ${bottom}px 0px round var(--radius-xl))`;
}

/** One place in the bar. The open one also shows its name, so the bar says where you are. */
function TabChip({
  active,
  label,
  trailing,
  children,
}: {
  active: boolean;
  label: string;
  trailing?: ReactNode;
  children: ReactNode;
}) {
  return (
    <span className="mobile-desktop-tab-chip" data-active={active ? "" : undefined}>
      <span className="mobile-desktop-tab-icon">{children}</span>
      <span className="mobile-desktop-tab-label" aria-hidden>
        <span>{label}</span>
        {trailing}
      </span>
    </span>
  );
}

export function MobileDesktopNavigation({
  preloadView,
}: {
  preloadView: (view: View) => Promise<unknown> | undefined;
}) {
  const t = useT();
  const { view, setView, canGoBack, goBack, openSettings } = useView();
  const { entries, kid, locked } = useSidebarNavigation();
  const { unlock } = useParental();
  const { setOpen: setSearchOpen } = useSearchActions();
  const { user } = useAuth();
  const { activeProfile } = useProfiles();
  const { settings, update } = useSettings();
  const author = useSyncExternalStore(subscribeAuthor, currentAuthor);
  const dmUnread = useDmUnreadBadgeCount();
  const dialog = useRef<HTMLDialogElement>(null);
  const menuButton = useRef<HTMLButtonElement>(null);
  const menuAnimation = useRef<Animation | null>(null);
  const menuClosing = useRef(false);
  const navigationRequest = useRef(0);
  const dialogId = useId();

  const [menuOpen, setMenuOpen] = useState(false);
  const [menuSelection, setMenuSelection] = useState<View | null>(null);
  const [pendingPin, setPendingPin] = useState<View | null>(null);
  const [reordering, setReordering] = useState(false);
  const sections = splitPhoneNavigation(
    entries.filter(({ item }) => item.id !== "games" && item.id !== "settings"),
    settings.phoneNavOrder,
  );
  const settingsEntry = locked ? entries.filter(({ item }) => item.id === "settings") : [];
  const contentTabs = kid ? entries.filter(({ item }) => item.id === "kids") : sections.bar;
  const menuEntries = (kid ? [] : sections.more).concat(settingsEntry);
  const current = menuEntries.find(({ item }) => item.view === view);
  const canReorder = !kid && !locked;
  const shownIds = sections.bar.concat(sections.more).map(({ item }) => item.id);

  const closeMenu = useCallback((afterClose?: () => void) => {
    const panel = dialog.current;
    if (!panel?.open) {
      afterClose?.();
      return;
    }
    if (menuClosing.current) return;
    menuClosing.current = true;
    const shown = getComputedStyle(panel).clipPath;
    menuAnimation.current?.cancel();
    panel.dataset.phase = "closing";
    const finish = () => {
      panel.close();
      afterClose?.();
    };
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      finish();
      return;
    }
    const animation = panel.animate(
      [
        { clipPath: shown === "none" ? MENU_OPEN : shown },
        { clipPath: menuFolded(panel, menuButton.current) },
      ],
      { duration: 140, easing: "cubic-bezier(0.4, 0, 0.2, 1)", fill: "forwards" },
    );
    menuAnimation.current = animation;
    animation.finished.then(finish, () => {});
  }, []);

  useLayoutEffect(() => {
    if (!menuOpen) return;
    const panel = dialog.current;
    const trigger = menuButton.current;
    if (!panel || !trigger) return;
    const position = () => {
      const rect = trigger.getBoundingClientRect();
      const width = Math.min(260, window.innerWidth - 32);
      const height = trigger.offsetHeight;
      // Sideways the bar sits at the top, so the menu opens downward from it.
      const below = rect.top < window.innerHeight / 2;
      const top = rect.top + (rect.height - height) / 2;
      const bottom = top + height;
      panel.toggleAttribute("data-below", below);
      panel.style.left = `${Math.max(16, rect.right - width)}px`;
      panel.style.top = below ? `${top}px` : "auto";
      panel.style.bottom = below ? "auto" : `${window.innerHeight - bottom}px`;
      panel.style.width = `${width}px`;
      panel.style.maxHeight = `${Math.max(height, (below ? window.innerHeight - top : bottom) - 12)}px`;
    };
    position();
    menuClosing.current = false;
    panel.dataset.phase = "opening";
    if (!panel.open) panel.showModal();
    if (!window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      const animation = panel.animate(
        [{ clipPath: menuFolded(panel, trigger) }, { clipPath: MENU_OPEN }],
        { duration: 180, easing: "cubic-bezier(0.22, 0.8, 0.25, 1)", fill: "both" },
      );
      menuAnimation.current = animation;
      void animation.finished.then(
        () => animation.cancel(),
        () => {},
      );
    }
    window.addEventListener("resize", position);
    const removeBackHandler = pushBackHandler(() => {
      closeMenu();
      return true;
    });
    return () => {
      window.removeEventListener("resize", position);
      removeBackHandler();
      menuAnimation.current?.cancel();
      menuAnimation.current = null;
    };
  }, [menuOpen, closeMenu]);

  useLayoutEffect(() => {
    return () => {
      navigationRequest.current++;
    };
  }, [view]);

  // The on-screen keyboard takes half the page, and the floating bars would cover the rest.
  useEffect(() => {
    const viewport = window.visualViewport;
    if (!viewport) return;
    const root = document.documentElement;
    const tallest = new Map<number, number>();
    const measure = () => {
      const width = Math.round(viewport.width * viewport.scale);
      const height = viewport.height * viewport.scale;
      const full = Math.max(tallest.get(width) ?? 0, height);
      tallest.set(width, full);
      root.toggleAttribute("data-harbor-typing", full - height > 150);
    };
    measure();
    viewport.addEventListener("resize", measure);
    return () => {
      viewport.removeEventListener("resize", measure);
      root.removeAttribute("data-harbor-typing");
    };
  }, []);

  const navigate = (destination: View, gated = false, afterNavigate?: () => void) => {
    if (menuClosing.current) return;
    const request = ++navigationRequest.current;
    // Keep the current page visible while the destination module loads.
    const ready = gated ? undefined : preloadView(destination)?.catch(() => {});
    if (dialog.current?.open && !menuClosing.current && !gated) {
      setMenuSelection(destination);
    }
    closeMenu(() => {
      const commit = () => {
        if (request !== navigationRequest.current) return;
        if (gated) setPendingPin(destination);
        else if (destination === "settings") openSettings();
        else setView(destination);
        afterNavigate?.();
      };
      if (ready) void ready.then(commit);
      else commit();
    });
  };

  return (
    <>
      <header className="mobile-desktop-header" data-harbor-topbar-content>
        {canGoBack && (
          <button
            type="button"
            aria-label={t("common.back")}
            onClick={() => {
              navigationRequest.current++;
              goBack();
            }}
            className="grid size-11 shrink-0 place-items-center rounded-full active:bg-ink/10"
          >
            <ArrowLeft size={20} className="dir-icon" />
          </button>
        )}
        <HarborMark className="size-7 shrink-0 text-accent" />
        <span className="truncate font-display text-[24px] font-medium tracking-tight">Harbor</span>
        {!kid && (
          <button
            type="button"
            className="mobile-desktop-header-search grid size-11 shrink-0 place-items-center rounded-full active:bg-ink/10"
            aria-label={t("Search")}
            title={t("Search")}
            onClick={() => flushSync(() => setSearchOpen(true))}
          >
            <Search size={24} strokeWidth={1.9} aria-hidden />
          </button>
        )}
      </header>
      <nav className="mobile-desktop-tabs" aria-label={t("Navigation")}>
        <MobileTabBarSurface className="mobile-desktop-dock">
          {contentTabs.map(({ item, gated }) => (
            <button
              key={item.id}
              type="button"
              className={tabClass}
              aria-label={t(item.label)}
              title={t(item.label)}
              aria-current={view === item.view ? "page" : undefined}
              onClick={() => navigate(item.view, gated)}
            >
              <TabChip active={view === item.view} label={t(item.label)}>
                {item.render(view === item.view)}
              </TabChip>
            </button>
          ))}
          <button
            type="button"
            ref={menuButton}
            className={tabClass}
            aria-label={current ? `${t("More")}, ${t(current.item.label)}` : t("More")}
            title={t("More")}
            aria-controls={dialogId}
            aria-expanded={menuOpen}
            aria-haspopup="dialog"
            onClick={() => setMenuOpen(true)}
          >
            <TabChip
              active={!!current}
              label={current ? t(current.item.label) : t("More")}
              trailing={<ChevronUp size={14} strokeWidth={2.4} />}
            >
              {current ? current.item.render(true) : <Menu size={26} strokeWidth={2.1} />}
            </TabChip>
          </button>
          {!locked && (
            <button
              type="button"
              className={tabClass}
              aria-label={t("You")}
              title={t("nav.settings")}
              aria-current={view === "settings" ? "page" : undefined}
              onClick={() => navigate("settings")}
            >
              <TabChip active={view === "settings"} label={t("You")}>
                <span className="relative grid size-7 shrink-0 place-items-center">
                  {author && !kid ? (
                    <AvatarImage src={author.avatar} className="size-7 rounded-full object-cover" />
                  ) : (
                    <ProfileAvatar profile={activeProfile} user={user} size="sm" />
                  )}
                  {author && !kid && dmUnread > 0 && (
                    <DmUnreadBadge count={dmUnread} className="absolute -end-2 -top-1" />
                  )}
                </span>
              </TabChip>
            </button>
          )}
        </MobileTabBarSurface>
      </nav>
      <dialog
        id={dialogId}
        ref={dialog}
        aria-label={t("Explore Harbor")}
        className="mobile-desktop-menu"
        onClose={() => {
          menuClosing.current = false;
          setMenuSelection(null);
          setReordering(false);
          setMenuOpen(false);
        }}
        onCancel={(event) => {
          event.preventDefault();
          closeMenu();
        }}
        onClick={(event) => {
          if (event.target === event.currentTarget) closeMenu();
        }}
      >
        {menuOpen && (
          <div className="mobile-desktop-menu-strip">
            <div className="mobile-desktop-menu-content">
              {reordering && (
                <PhoneNavOrder
                  bar={sections.bar}
                  more={sections.more}
                  onMove={(id, by) =>
                    update({
                      phoneNavOrder: movePhoneSection(shownIds, settings.phoneNavOrder, id, by),
                    })
                  }
                  onReset={
                    settings.phoneNavOrder.length ? () => update({ phoneNavOrder: [] }) : undefined
                  }
                />
              )}
              {(reordering ? [] : menuEntries).map(({ item, gated }) => (
                <button
                  key={item.id}
                  type="button"
                  className={tileClass}
                  aria-label={t(item.label)}
                  title={t(item.label)}
                  aria-current={view === item.view ? "page" : undefined}
                  data-selected={(menuSelection ?? view) === item.view ? "" : undefined}
                  onClick={() => navigate(item.view, gated)}
                >
                  <span className="grid size-7 shrink-0 place-items-center" aria-hidden>
                    {item.render((menuSelection ?? view) === item.view)}
                  </span>
                  <span>{t(item.label)}</span>
                </button>
              ))}
              {!reordering && !kid && !locked && settings.bigPictureButton && (
                <button
                  type="button"
                  className={tileClass}
                  onClick={() => closeMenu(enterBigPicture)}
                >
                  <Tv size={26} aria-hidden />
                  <span>{t("Big Picture")}</span>
                </button>
              )}
              {!reordering && canReorder && (
                <button type="button" className={tileClass} onClick={() => setReordering(true)}>
                  <ArrowUpDown size={24} aria-hidden />
                  <span>{t("Reorder")}</span>
                </button>
              )}
              {kid && (
                <button
                  type="button"
                  className={tileClass}
                  aria-label={t("Play")}
                  title={t("Play")}
                  onClick={() => {
                    navigate("kids", false, () => {
                      window.dispatchEvent(new CustomEvent("harbor:kids-play"));
                    });
                  }}
                >
                  <Play size={24} aria-hidden />
                  {t("Play")}
                </button>
              )}
            </div>
            <button
              type="button"
              aria-label={t("Close")}
              title={t("Close")}
              autoFocus
              className="mobile-desktop-menu-close"
              onClick={() => closeMenu()}
            >
              <Menu
                className="mobile-desktop-menu-open-icon"
                size={28}
                strokeWidth={2.1}
                aria-hidden
              />
              <X
                className="mobile-desktop-menu-close-icon"
                size={28}
                strokeWidth={2.1}
                aria-hidden
              />
            </button>
          </div>
        )}
      </dialog>
      {pendingPin && (
        <ParentalPinModal
          mode={{
            kind: "unlock",
            onUnlock: () => {
              setPendingPin(null);
              if (pendingPin === "settings") openSettings();
              else setView(pendingPin);
            },
            onCancel: () => setPendingPin(null),
          }}
          verify={unlock}
        />
      )}
    </>
  );
}

type PhoneSection = ReturnType<typeof useSidebarNavigation>["entries"][number];

function PhoneNavOrder({
  bar,
  more,
  onMove,
  onReset,
}: {
  bar: PhoneSection[];
  more: PhoneSection[];
  onMove: (id: string, by: 1 | -1) => void;
  onReset?: () => void;
}) {
  const t = useT();
  const last = bar.length + more.length - 1;
  const row = ({ item }: PhoneSection, index: number) => {
    const name = t(item.label);
    return (
      <div key={item.id} className="mobile-desktop-order-row">
        <span className="grid size-7 shrink-0 place-items-center" aria-hidden>
          {item.render(false)}
        </span>
        <span className="min-w-0 truncate">{name}</span>
        <button
          type="button"
          aria-label={t("Move {name} up", { name })}
          disabled={index === 0}
          onClick={() => onMove(item.id, -1)}
        >
          <ChevronUp size={20} aria-hidden />
        </button>
        <button
          type="button"
          aria-label={t("Move {name} down", { name })}
          disabled={index === last}
          onClick={() => onMove(item.id, 1)}
        >
          <ChevronDown size={20} aria-hidden />
        </button>
      </div>
    );
  };
  return (
    <>
      <div className="mobile-desktop-order-heading">
        <span>{t("Bottom bar")}</span>
        {onReset && (
          <button type="button" onClick={onReset}>
            {t("Reset")}
          </button>
        )}
      </div>
      {bar.map(row)}
      <div className="mobile-desktop-order-heading">
        <span>{t("More")}</span>
      </div>
      {more.map((entry, index) => row(entry, bar.length + index))}
    </>
  );
}
