import {
  lazy,
  Suspense,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { useLocalDay } from "@/hooks/use-local-day";
import { christmasHomeRows } from "@/lib/christmas";
import { focusTvPageDefault } from "@/lib/keyboard-navigation";
import { useOnboarding } from "@/lib/onboarding";
import { useSettings } from "@/lib/settings";
import type { HomeRow } from "@/views/home/home-types";
import { ChristmasInvitation } from "./christmas-entry";

const NO_ROWS: HomeRow[] = [];

type ChristmasViewType = typeof import("./christmas-view").ChristmasView;

/** The page, once its code has loaded. */
let loadedView: ChristmasViewType | null = null;
const loadSection = () =>
  import("./christmas-view").then((module) => {
    loadedView = module.ChristmasView;
    return { default: module.ChristmasView };
  });
const Section = lazy(loadSection);
// Loading starts when the pointer or focus reaches the invitation. A page whose code is already
// here is drawn straight away: through lazy() it would suspend once more, and React keeps a
// Suspense fallback up for about 0.3 s, which showed as an empty canvas on the first open.
const prepareSection = () => void loadSection().catch(() => {});

export type ChristmasSection = {
  /** True while the Christmas page covers Home. */
  open: boolean;
  invitation: ReactNode | undefined;
  placement: "small" | "below-hero";
  /** The hand-picked row Home shows in season; empty when Christmas is switched off. */
  homeRows: HomeRow[];
  surface: ReactNode;
};

/** December's seasonal section: the Home invitation and the page it opens over Home. */
export function useChristmasSection(active: boolean): ChristmasSection {
  const { isDismissed, dismiss } = useOnboarding();
  const { settings, update } = useSettings();
  const banner = settings.christmasBanner ?? "small";
  const rows = christmasHomeRows(useLocalDay(true), banner);
  const enabled = rows.length > 0;
  const [open, setOpen] = useState(false);
  const [opened, setOpened] = useState(false);
  const [entryToken, setEntryToken] = useState(0);
  // Chosen once, at the first open, so the page is never swapped for another copy of itself.
  const [View, setView] = useState<ChristmasViewType | null>(null);
  const viewChosen = useRef(false);
  const close = useCallback(() => {
    setOpen(false);
    requestAnimationFrame(() => {
      const invitation = document.querySelector<HTMLElement>("[data-christmas-invitation]");
      if (invitation) invitation.focus({ preventScroll: true });
      else focusTvPageDefault();
    });
  }, []);
  const openSection = useCallback(() => {
    if (!viewChosen.current) {
      viewChosen.current = true;
      setView(() => loadedView);
    }
    setOpened(true);
    setEntryToken((n) => n + 1);
    setOpen(true);
  }, []);
  // Stable element identity, so the memoized Home does not re-render with this hook's owner.
  const invitation = useMemo(
    () =>
      enabled ? (
        <ChristmasInvitation
          collapsed={banner === "small" && isDismissed("christmas")}
          onDismiss={() => {
            dismiss("christmas");
            update({ christmasBanner: "small" });
          }}
          onOpen={openSection}
          onPrepare={prepareSection}
        />
      ) : undefined,
    [enabled, banner, isDismissed, dismiss, update, openSection],
  );
  // Switched off or out of season, the page closes too: Home stays mounted under Settings.
  // Focus moves only while the page is on screen; under Settings it stays where the user is.
  useEffect(() => {
    if (enabled || !open) return;
    if (active) close();
    else setOpen(false);
  }, [enabled, open, active, close]);
  // Read here as well, so the page is not drawn for one frame before the effect runs.
  const shown = open && enabled;
  return {
    open: shown,
    invitation,
    placement: banner === "below-hero" ? "below-hero" : "small",
    homeRows: settings.homeMode === "classic" ? NO_ROWS : rows,
    surface: opened ? (
      <div className="christmas-surface" data-christmas-surface hidden={!shown} inert={!shown}>
        {View ? (
          <View active={active && shown} onBack={close} entryToken={entryToken} />
        ) : (
          <Suspense fallback={null}>
            <Section active={active && shown} onBack={close} entryToken={entryToken} />
          </Suspense>
        )}
      </div>
    ) : null,
  };
}
