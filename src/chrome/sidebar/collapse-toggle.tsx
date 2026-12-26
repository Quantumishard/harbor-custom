import { PanelLeftClose, PanelLeftOpen } from "lucide-react";
import { useT } from "@/lib/i18n";
import { useSidebarRoom } from "@/chrome/sidebar/use-sidebar-room";

export function CollapseToggle({
  collapsed,
  retainLabels = false,
}: {
  collapsed: boolean;
  retainLabels?: boolean;
}) {
  const { toggle, harborMenu } = useSidebarRoom();
  const t = useT();
  // Harbor's menu is a menu that can be pinned: one name, and "pressed" says that it is.
  const label = harborMenu
    ? t("Keep menu open")
    : collapsed
      ? t("Expand sidebar")
      : t("Collapse sidebar");
  return (
    <button
      type="button"
      data-harbor-sidebar-toggle
      onClick={toggle}
      aria-label={label}
      aria-pressed={harborMenu ? !collapsed : collapsed}
      title={label}
      className={`flex h-9 items-center justify-center gap-2.5 rounded-lg text-ink-subtle transition-colors hover:bg-elevated/60 hover:text-ink-muted ${
        collapsed ? "w-9" : "w-full lg:justify-start lg:px-3"
      }`}
    >
      <span data-harbor-sidebar-icon className="inline-flex shrink-0">
        {collapsed ? (
          <PanelLeftOpen size={17} strokeWidth={1.8} className="dir-icon" />
        ) : (
          <PanelLeftClose size={17} strokeWidth={1.8} className="dir-icon" />
        )}
      </span>
      {(!collapsed || retainLabels) && (
        <span
          data-harbor-sidebar-label
          aria-hidden={collapsed || undefined}
          className="hidden text-[13px] font-medium lg:inline"
        >
          {t("Collapse")}
        </span>
      )}
    </button>
  );
}
