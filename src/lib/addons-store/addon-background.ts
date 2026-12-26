import { useState } from "react";
import type { Addon } from "@/lib/addons";
import { safeExternalUrl } from "@/lib/social/link-out-activation";

type Manifest = Partial<Addon["manifest"]> | null | undefined;

/** Add-ons write anything into `background`, a colour for example; only a web address is a picture. */
export function addonBackground(manifest: Manifest): string | undefined {
  const value: unknown = manifest?.background;
  return typeof value === "string" ? (safeExternalUrl(value) ?? undefined) : undefined;
}

/** The add-on's picture, until it fails to load. */
export function useAddonBackground(manifest: Manifest) {
  const url = addonBackground(manifest);
  const [failed, setFailed] = useState<string>();
  return {
    background: url === failed ? undefined : url,
    onBackgroundError: () => setFailed(url),
  };
}
