import {
  exportThemeJson,
  getCustomThemes,
  isCustomThemeId,
  parseThemeJson,
  saveCustomTheme,
  type CustomTheme,
} from "@/lib/custom-themes";
import { portableImage } from "./portable-image";

/**
 * A custom theme as it may travel: colours, layout and styles. Its own CSS, HTML and scripts stay
 * on the device that imported them, so that an account can never bring code to another device.
 */
function portable(theme: CustomTheme): CustomTheme | null {
  const parsed = parseThemeJson(exportThemeJson(theme));
  if (!parsed.ok) return null;
  const { css: _css, js: _js, html: _html, background, logo, ...rest } = parsed.theme;
  const image = portableImage(background?.image);
  const wordmark = portableImage(logo?.wordmark);
  const mark = portableImage(logo?.mark);
  return {
    ...rest,
    id: theme.id,
    name: rest.name.trim(),
    ...(image ? { background: { ...background, image } } : {}),
    ...(wordmark || mark
      ? { logo: { ...(wordmark ? { wordmark } : {}), ...(mark ? { mark } : {}) } }
      : {}),
  };
}

export function readPortableTheme(preset: string): CustomTheme | null {
  const theme = getCustomThemes().find((entry) => entry.id === preset);
  return theme ? portable(theme) : null;
}

/** Adds or updates a theme the account sent. What only this device has of it is kept. */
export function applyPortableTheme(raw: unknown): void {
  if (!raw || typeof raw !== "object") return;
  const id = (raw as { id?: unknown }).id;
  if (typeof id !== "string" || !isCustomThemeId(id) || id.length > 80) return;
  const parsed = parseThemeJson(JSON.stringify(raw));
  if (!parsed.ok) return;
  const incoming = portable({ ...parsed.theme, id });
  if (!incoming) return;
  const held = getCustomThemes().find((entry) => entry.id === id);
  if (held && JSON.stringify(portable(held)) === JSON.stringify(incoming)) return;
  saveCustomTheme({ ...held, ...incoming });
}
