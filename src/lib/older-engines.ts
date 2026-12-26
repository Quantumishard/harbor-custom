// Loaded first by the TV builds, whose browser can be as old as Chromium 87.
import "core-js/actual/array/at";
import "core-js/actual/string/at";
import "core-js/actual/object/has-own";
import "core-js/actual/structured-clone";
import "wicg-inert";
import { installAbortMethods } from "./abort-methods";

installAbortMethods(AbortSignal, AbortController);

// Chromium 87 drops inline aspect ratios. A collapsed card is rejected by
// the focus engine. Let older-engines.css reserve the box before art loads.
if (!CSS.supports("aspect-ratio", "1")) {
  Object.defineProperty(CSSStyleDeclaration.prototype, "aspectRatio", {
    configurable: true,
    get() {
      return this.getPropertyValue("--ratio");
    },
    set(value: string) {
      const [width, height = 1] = String(value).split("/").map(Number);
      if (width > 0 && height > 0) {
        this.setProperty("--ratio", value);
        this.removeProperty("--ratio-card-height");
        if (/^(clamp\(|[0-9.]+(?:px|vw|vh)$)/.test(this.width))
          this.setProperty(
            "--ratio-card-height",
            "calc(" + this.width + " * " + height / width + ")",
          );
        this.setProperty("--ratio-height", (100 * height) / width + "%");
      } else {
        this.removeProperty("--ratio");
        this.removeProperty("--ratio-height");
        this.removeProperty("--ratio-card-height");
      }
    },
  });
}
