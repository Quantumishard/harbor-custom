import { Segmented } from "../../../shared";
import { BadgesRosetteIcon, DiscoverCompassIcon, ThemesDropIcon } from "./store-tab-icons";

export type StoreTab = "discover" | "themes" | "badges" | "awards";

const TABS = [
  {
    value: "discover",
    label: "Discover",
    icon: <DiscoverCompassIcon size={16} strokeWidth={2.2} />,
  },
  { value: "themes", label: "Themes", icon: <ThemesDropIcon size={16} strokeWidth={2.2} /> },
  {
    value: "badges",
    label: "Badge bundles",
    icon: <BadgesRosetteIcon size={16} strokeWidth={2.2} />,
  },
] as const;

export function StoreTabs({
  active,
  onSelect,
}: {
  active: StoreTab;
  onSelect: (t: StoreTab) => void;
}) {
  return <Segmented<StoreTab> elevated options={TABS} value={active} onChange={onSelect} />;
}
