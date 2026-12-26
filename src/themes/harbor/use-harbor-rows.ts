import { usePhonePages } from "@/hooks/use-phone-shell";
import { useActiveProfileIsKid } from "@/lib/profiles";
import { useSettings } from "@/lib/settings";
import { harborRowsActive } from "./row-shape";

/**
 * True while Harbor's rows and cards replace today's. Off for kid rows (`kids`, as `PickCard`
 * gets it) and for every page of a kid profile, also where its cards get no `kids` prop.
 */
export function useHarborRows(opts?: { kids?: boolean; rowCardStyle?: "poster" | "tv" }): boolean {
  const { settings } = useSettings();
  const kidProfile = useActiveProfileIsKid();
  // `harborRowsActive` asks again itself; this draws the rows anew when a tablet is turned.
  usePhonePages();
  return harborRowsActive({
    preset: settings.theme.preset,
    rowCardStyle: opts?.rowCardStyle ?? settings.rowCardStyle,
    kids: !!opts?.kids || kidProfile,
  });
}
