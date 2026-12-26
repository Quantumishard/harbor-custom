import { usePhonePages } from "@/hooks/use-phone-shell";
import { useActiveKid } from "@/lib/profiles";
import { useSettings } from "@/lib/settings";
import { useThemePreview } from "@/lib/theme-preview";
import { useMediaQuery } from "@/lib/use-media-query";
import { harborMenuActive, sidebarRoom, type SidebarRoom } from "@/themes/harbor/menu-state";

/** The one answer to "how much room does the side menu take?", and the button that changes it. */
export function useSidebarRoom(): {
  room: SidebarRoom;
  harborMenu: boolean;
  toggle: () => void;
} {
  const { settings, update } = useSettings();
  const kid = useActiveKid();
  const wide = useMediaQuery("(min-width: 1024px)");
  // The Theme Studio puts a draft's card style on the page; the saved theme says nothing about it.
  const drafting = useThemePreview() !== null;
  // As in useHarborRows: a turned tablet changes its shell, and with it whose menu this is.
  usePhonePages();
  const harborMenu = !drafting && harborMenuActive({ theme: settings.theme, kid: !!kid });
  return {
    room: sidebarRoom({
      harborMenu,
      pinned: settings.harborMenuPinned,
      wide,
      sidebarCollapsed: settings.sidebarCollapsed,
    }),
    harborMenu,
    toggle: () =>
      update(
        harborMenu
          ? { harborMenuPinned: !settings.harborMenuPinned }
          : { sidebarCollapsed: !settings.sidebarCollapsed },
      ),
  };
}
