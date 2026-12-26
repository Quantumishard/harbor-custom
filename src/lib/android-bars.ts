import { invoke } from "@tauri-apps/api/core";
import { relativeLuminance } from "@/lib/theme";

/** Paints the space behind Android's status and navigation buttons in the page's own color. */
export function paintAndroidBars(): void {
  const color = getComputedStyle(document.documentElement).getPropertyValue("--color-canvas");
  const paint = document.createElement("canvas").getContext("2d", { willReadFrequently: true });
  if (!paint) return;
  // Themes can use any CSS color. Drawing one pixel turns it into plain red, green and blue.
  paint.fillStyle = color.trim();
  paint.fillRect(0, 0, 1, 1);
  const [r, g, b] = paint.getImageData(0, 0, 1, 1).data;
  const light = relativeLuminance({ r, g, b }) > 0.4;
  void invoke("android_system", { request: { action: "bars", r, g, b, light } }).catch(() => {});
}
