import { useEffect, useMemo, useState } from "react";
import { playsInHarbor } from "@/lib/player/docked-navigation";
import { useSettings } from "@/lib/settings";
import { getThemeById } from "@/lib/theme";
import { themeCodeForPhone } from "@/lib/theme-phone";
import { useView } from "@/lib/view";
import { scanTheme } from "@/lib/theme-scan";
import { subscribeCustomThemes, type CustomTheme } from "@/lib/custom-themes";
import { canRunThemeJs, subscribeThemeJsConsent } from "@/lib/theme-js-consent";

const STYLE_ID = "harbor-custom-css";
const THEME_STYLE_ID = "harbor-theme-css";
const OVERLAY_ID = "harbor-custom-overlay";

function runThemeCleanup(key: "__harborCustomCleanup" | "__harborThemeCleanup") {
  const w = window as unknown as Record<string, unknown>;
  const fn = w[key];
  if (typeof fn === "function") {
    try {
      (fn as () => void)();
    } catch {
      void 0;
    }
  }
  w[key] = undefined;
}

export function CustomCodeMount({ phone = false }: { phone?: boolean }) {
  const { settings } = useSettings();
  const { player, topKind } = useView();
  const [themesTick, setThemesTick] = useState(0);

  useEffect(() => subscribeCustomThemes(() => setThemesTick((t) => t + 1)), []);
  useEffect(() => subscribeThemeJsConsent(() => setThemesTick((t) => t + 1)), []);

  const themeExt = useMemo(() => {
    if (settings.theme.preset === "custom") return null;
    const t = getThemeById(settings.theme.preset) as CustomTheme | null;
    if (!t) return null;
    const js = canRunThemeJs(t) ? (t.js ?? "") : "";
    const payload = { css: t.css ?? "", js, html: t.html ?? "" };
    const scan = scanTheme(payload);
    if (scan.verdict === "block") {
      console.warn(
        "[harbor-theme] blocked unsafe theme code:",
        scan.findings.map((f) => `${f.category}:${f.rule}`).join(", "),
      );
      return { css: "", js: "", html: "" };
    }
    return phone ? themeCodeForPhone(payload) : payload;
  }, [settings.theme.preset, themesTick, phone]);

  const html = `${settings.customHtml ?? ""}${themeExt?.html ?? ""}`;
  const themeJs = themeExt?.js ?? "";
  // The theme with HTML or a script that is active. Without one, the markup is the user's own.
  const codeOwner = themeExt?.html || themeJs ? settings.theme.preset : null;
  const script = codeOwner ? themeJs : settings.customJs;
  // React assigns innerHTML again whenever this object is a new one, even for an unchanged string.
  // Keeping it stable leaves the theme's nodes, their state and their listeners in place. Another
  // theme and a new script start on new nodes even for the same HTML: the old ones carry what the
  // last script left.
  const overlayHtml = useMemo(() => ({ __html: html }), [html, codeOwner, script]);

  // Markup that was just swapped in has no mark for the current view yet, and the view did not
  // change. Declared before the script effects, so a script finds the mark when it starts.
  useEffect(() => {
    const overlay = document.getElementById(OVERLAY_ID);
    overlay?.querySelectorAll("[data-harbor-nav]").forEach((el) => {
      el.toggleAttribute("data-active", el.getAttribute("data-harbor-nav") === topKind);
    });
  }, [overlayHtml, topKind]);

  useEffect(() => {
    if (typeof document === "undefined") return;
    let el = document.getElementById(STYLE_ID) as HTMLStyleElement | null;
    if (!el) {
      el = document.createElement("style");
      el.id = STYLE_ID;
      document.head.appendChild(el);
    }
    el.textContent = settings.customCss ?? "";
    return () => {
      if (el && !settings.customCss) el.textContent = "";
    };
  }, [settings.customCss]);

  useEffect(() => {
    if (typeof document === "undefined") return;
    let el = document.getElementById(THEME_STYLE_ID) as HTMLStyleElement | null;
    if (!el) {
      el = document.createElement("style");
      el.id = THEME_STYLE_ID;
      document.head.appendChild(el);
    }
    el.textContent = themeExt?.css ?? "";
  }, [themeExt?.css]);

  useEffect(() => {
    if (typeof window === "undefined") return;
    const code = (settings.customJs ?? "").trim();
    if (!code) return;
    try {
      new Function(code)();
    } catch (err) {
      console.warn("[harbor-custom-js] error:", err);
    }
    return () => runThemeCleanup("__harborCustomCleanup");
  }, [settings.customJs]);

  // Another theme with the very same script starts it again, because its nodes are new.
  useEffect(() => {
    if (typeof window === "undefined") return;
    const code = themeJs.trim();
    if (!code) return;
    try {
      new Function(code)();
    } catch (err) {
      console.warn("[harbor-theme-js] error:", err);
    }
    return () => runThemeCleanup("__harborThemeCleanup");
  }, [themeJs, codeOwner]);

  return (
    <div
      id={OVERLAY_ID}
      className={`pointer-events-none fixed inset-0 z-[100] ${playsInHarbor(player) ? "hidden" : ""}`}
      dangerouslySetInnerHTML={overlayHtml}
    />
  );
}
