import { CommunityAddonsRail } from "@/components/community-addons-rail";
import { CategoryGrid } from "./category-grid";
import { AddonSpotlight } from "./addon-spotlight";
import { LazyReveal } from "./lazy-reveal";
import { SyncNudge } from "./sync-nudge";

export function DiscoverPane({
  active,
  onOpen,
  onCategorySelect,
  installedIds,
  authKey,
  onRefetch,
}: {
  active: boolean;
  onOpen: (id: string) => void;
  onCategorySelect: (cat: string) => void;
  installedIds: Set<string>;
  authKey: string | null;
  onRefetch?: () => void;
}) {
  return (
    <div className="flex flex-col gap-12">
      {/* It draws into the body, so it would stay on screen when this kept page is hidden. */}
      {active && <SyncNudge authKey={authKey} />}
      <AddonSpotlight installedIds={installedIds} onOpen={onOpen} onChange={onRefetch} />
      <CommunityAddonsRail installedIds={installedIds} onChange={onRefetch} onOpen={onOpen} />
      <LazyReveal minHeight={220}>
        <CategoryGrid onCategorySelect={onCategorySelect} />
      </LazyReveal>
    </div>
  );
}
