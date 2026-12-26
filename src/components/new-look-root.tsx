import { lazy, Suspense } from "react";
import { useOnboarding } from "@/lib/onboarding";
import { newLookCard } from "@/lib/pick-a-look";
import { drawsPhonePages, isTvBuild } from "@/lib/platform";
import { useActiveKid } from "@/lib/profiles";
import { useSettings } from "@/lib/settings";
import { updateAvailable, useUpdate } from "@/lib/updater/use-update";
import { useView } from "@/lib/view";

const NewLookCard = lazy(() => import("./new-look-card").then((m) => ({ default: m.NewLookCard })));

/** Loads the card about the new look, and only for whom it is due. */
export function NewLookRoot() {
  const { settings } = useSettings();
  const { onboarded } = useOnboarding();
  const { topKind, player, chromeHidden } = useView();
  const kid = useActiveKid() !== null;
  const u = useUpdate();

  // The chrome is hidden in the TV view, too.
  if (!onboarded || player || chromeHidden) return null;
  const card = newLookCard(settings, {
    home: topKind === "home",
    kid,
    television: isTvBuild(),
    phone: drawsPhonePages(),
    update: u.panelOpen || (updateAvailable(u) && u.version !== u.dismissed),
  });
  return (
    card && (
      <Suspense fallback={null}>
        <NewLookCard trying={card === "trying"} />
      </Suspense>
    )
  );
}
