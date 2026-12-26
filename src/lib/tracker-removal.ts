import { confirmDialog } from "./dialog";
import type { useT } from "./i18n";

type Translate = ReturnType<typeof useT>;

export function trackerRemovalMessage(t: Translate, title: string, tracker: string) {
  const name = title || t("Untitled");
  // Simkl's only removal is from the whole library, watched history and rating included.
  if (tracker === "Simkl")
    return `${t("Remove {title} from {tracker}? This clears your saved progress.", { title: name, tracker })} ${t("Simkl has no way to take a title only off your list. This also deletes its watched history and your rating on Simkl.")}`;
  const question =
    tracker === "AniList"
      ? t(
          "Remove {title} from AniList? This clears saved progress and removes it from your custom lists.",
          { title: name },
        )
      : t("Remove {title} from {tracker}? This clears your saved progress.", {
          title: name,
          tracker,
        });
  // The list entry itself holds them.
  const lost = t(
    "{service} keeps your progress, score and notes in the list entry. Removing it deletes them too.",
    { service: tracker },
  );
  return `${question} ${lost}`;
}

export function confirmTrackerRemoval(t: Translate, title: string, tracker: string) {
  return confirmDialog(trackerRemovalMessage(t, title, tracker), {
    confirmLabel: t("Remove from {service}", { service: tracker }),
    destructive: true,
  });
}

export function trackerRemovalError(t: Translate, tracker: string) {
  return t("Could not remove this title from {tracker}. Try again.", { tracker });
}
