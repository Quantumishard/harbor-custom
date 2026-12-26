import type { PreviewPayload } from "@/lib/hover-preview/store";
import type { PanelPlacement } from "./use-preview-position";

export type Layer = { key: number; payload: PreviewPayload };

export type Scene = {
  seq: number;
  width: number;
  crownH: number;
  topInset: number;
  pos: PanelPlacement | null;
  height: number;
  nextHeight: number;
  current: Layer;
  outgoing: Layer | null;
  incoming: Layer | null;
  exiting: "soft" | "hard" | null;
};
