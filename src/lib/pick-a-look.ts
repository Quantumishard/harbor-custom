import type { Settings } from "./settings/types";
import { isThemeOwnedBackground } from "./theme-background";
import {
  FEATURED_CUSTOM_THEMES,
  getThemeById,
  THEME_PRESETS,
  type ActiveThemeId,
  type ThemePreset,
  type ThemeSettings,
} from "./theme";

const NEW_LOOK = "harbor";

/** What setup offers. The first four differ most, since a small window shows no more of them. */
export const SETUP_LOOKS: ThemePreset[] = [
  "cool-grey",
  "harbor",
  "minui",
  "aurora",
  "stremio",
  "kawaii",
  "nord",
  "crunch",
  "forest",
  "tokyo-night",
  "dracula",
  "noir",
].flatMap(
  (id) =>
    THEME_PRESETS[id as keyof typeof THEME_PRESETS] ??
    FEATURED_CUSTOM_THEMES.find((look) => look.id === id) ??
    [],
);

/**
 * The same theme settings with another look. What somebody made themselves stays: colours,
 * background picture, fonts. A background that came with the old look is left to the new one.
 */
export function putOnLook(theme: ThemeSettings, id: ActiveThemeId): ThemeSettings {
  if (id === theme.preset) return theme;
  const came = isThemeOwnedBackground(theme.backgroundImage, getThemeById(theme.preset));
  const backgroundImage = came ? null : theme.backgroundImage;
  const dim = backgroundImage ? undefined : getThemeById(id)?.background?.dim;
  return { ...theme, preset: id, backgroundImage, backgroundDim: dim ?? theme.backgroundDim };
}

type Place = {
  /** Home is in front, not only below another page. */
  home: boolean;
  kid: boolean;
  television: boolean;
  phone: boolean;
  /** The update card has the same corner. */
  update: boolean;
};

/** Which card about the new look is due, if any. An update never changes a look by itself. */
export function newLookCard(
  settings: Pick<Settings, "theme" | "newLookAnswered" | "lookBeforeTrying" | "harborMenuKnown">,
  place: Place,
): "offer" | "trying" | null {
  if (place.kid || place.television || place.phone || place.update) return null;
  const wearsIt = settings.theme.preset === NEW_LOOK;
  if (settings.lookBeforeTrying) return wearsIt ? "trying" : null;
  // Whoever knows its menu had the look on before and took it off.
  if (settings.newLookAnswered || settings.harborMenuKnown || wearsIt) return null;
  return place.home ? "offer" : null;
}

export function answerNewLook(): Partial<Settings> {
  return { newLookAnswered: true, lookBeforeTrying: null };
}

/** Only the name of the old look is kept: `putOnLook` touches nothing else that is one's own. */
export function tryNewLook({ theme }: Pick<Settings, "theme">): Partial<Settings> {
  return { theme: putOnLook(theme, NEW_LOOK), lookBeforeTrying: theme.preset };
}

export function goBackToOldLook({
  theme,
  lookBeforeTrying,
}: Pick<Settings, "theme" | "lookBeforeTrying">): Partial<Settings> {
  return { ...answerNewLook(), theme: { ...theme, preset: lookBeforeTrying ?? theme.preset } };
}
