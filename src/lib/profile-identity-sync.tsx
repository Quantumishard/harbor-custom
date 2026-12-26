import { useEffect } from "react";
import { useProfiles } from "./profiles";
import { useSettings, type ContentFilters } from "./settings";
import { useTogether } from "./together/provider";
import { isNuvioProviderActive } from "./nuvio/nuvio-client";

function sameHideContent(a: ContentFilters, b: ContentFilters): boolean {
  return a.anime === b.anime && a.sports === b.sports && a.adult === b.adult;
}

export function ProfileIdentitySync() {
  const { activeProfile } = useProfiles();
  const { settings, update } = useSettings();
  const { displayName, setDisplayName } = useTogether();
  const isNuvio = settings.accountProvider === "nuvio" || isNuvioProviderActive();

  useEffect(() => {
    if (isNuvio) return;
    if (!activeProfile || activeProfile.kid || !activeProfile.isPrimary) return;
    if (settings.harborColor !== activeProfile.color) {
      update({ harborColor: activeProfile.color });
    }
  }, [activeProfile?.id, activeProfile?.color]);

  useEffect(() => {
    if (isNuvio) return;
    if (!activeProfile || activeProfile.kid || !activeProfile.isPrimary) return;
    if (settings.harborAvatar !== activeProfile.avatar) {
      update({ harborAvatar: activeProfile.avatar });
    }
  }, [activeProfile?.id, activeProfile?.avatar]);

  useEffect(() => {
    if (isNuvio) return;
    if (!activeProfile || activeProfile.kid) return;
    if (activeProfile.name && displayName !== activeProfile.name) {
      setDisplayName(activeProfile.name);
    }
    // Not on displayName: another name typed for a watch party stays until the profile changes.
  }, [isNuvio, activeProfile?.id, activeProfile?.name, setDisplayName]);

  useEffect(() => {
    if (isNuvio) return;
    if (!activeProfile?.hideContent) return;
    const hideContent = {
      ...activeProfile.hideContent,
      unifiedAdult: true,
      adult:
        activeProfile.hideContent.adult !== false ||
        (!activeProfile.hideContent.unifiedAdult && settings.hideContent.adult),
    };
    if (!sameHideContent(settings.hideContent, hideContent)) {
      update({ hideContent });
    }
  }, [activeProfile?.id, activeProfile?.hideContent]);

  return null;
}
