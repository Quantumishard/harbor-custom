import { useRef, useEffect } from "react";
import { Hand, Minus, Plus, X } from "lucide-react";
import { useT } from "@/lib/i18n";
import { useRegisterSheet } from "../mobile-sheet-lock";

export function PrecisionTouchpad({
  zoom,
  minZoom,
  connected,
  onZoom,
  onPan,
  onClose,
}: {
  zoom: number;
  minZoom: number;
  connected: boolean;
  onZoom: (z: number) => void;
  onPan: (x: number, y: number) => void;
  onClose: () => void;
}) {
  const t = useT();
  const points = useRef(new Map<number, { x: number; y: number }>());
  const baseline = useRef<{ distance: number; zoom: number } | null>(null);
  const tap = useRef(0);
  useRegisterSheet(true);
  useEffect(() => {
    if (!connected) {
      points.current.clear();
      baseline.current = null;
    }
  }, [connected]);
  const distance = () => {
    const [a, b] = [...points.current.values()];
    return a && b ? Math.max(1, Math.hypot(a.x - b.x, a.y - b.y)) : 1;
  };
  const setZoom = (z: number) => onZoom(Math.max(minZoom, Math.min(3, z)));
  return (
    <div className="fixed inset-0 z-[84] flex flex-col justify-end bg-black/60" onClick={onClose}>
      <section
        aria-label={t("Precision touchpad")}
        className="flex flex-col gap-4 rounded-t-2xl bg-elevated p-5"
        style={{ paddingBottom: "calc(env(safe-area-inset-bottom, 0px) + 20px)" }}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between">
          <h3 className="font-semibold">{t("Precision touchpad")}</h3>
          <button type="button" aria-label={t("Close")} onClick={onClose}>
            <X size={22} />
          </button>
        </div>
        <div
          data-precision-pad
          className="flex h-44 touch-none select-none flex-col items-center justify-center gap-2 rounded-xl border border-edge-soft bg-canvas text-ink-muted"
          onPointerDown={(e) => {
            if (!connected) return;
            e.currentTarget.setPointerCapture(e.pointerId);
            points.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
            if (points.current.size === 2) baseline.current = { distance: distance(), zoom };
          }}
          onPointerMove={(e) => {
            const old = points.current.get(e.pointerId);
            if (!old || !connected) return;
            const dx = e.clientX - old.x,
              dy = e.clientY - old.y;
            points.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
            if (points.current.size >= 2 && baseline.current) {
              setZoom((baseline.current.zoom * distance()) / baseline.current.distance);
            } else if (points.current.size === 1) onPan(dx, dy);
          }}
          onPointerUp={(e) => {
            points.current.delete(e.pointerId);
            baseline.current = null;
          }}
          onPointerCancel={(e) => {
            points.current.delete(e.pointerId);
            baseline.current = null;
          }}
          onClick={() => {
            const now = performance.now();
            if (now - tap.current < 280 && tap.current > 0) {
              setZoom(1);
              tap.current = 0;
            } else tap.current = now;
          }}
        >
          <Hand size={30} />
          <span className="text-sm">{t("Drag to pan · Pinch to zoom")}</span>
          <span className="text-xs">{t("Double tap to reset")}</span>
        </div>
        <div className="flex items-center gap-3">
          <button
            type="button"
            aria-label={t("Zoom out")}
            disabled={!connected || zoom <= minZoom}
            onClick={() => setZoom(zoom - 0.05)}
            className="grid h-11 w-11 place-items-center rounded-full bg-raised"
          >
            <Minus size={20} />
          </button>
          <input
            aria-label={t("Precision zoom")}
            type="range"
            min={minZoom}
            max={3}
            step={0.01}
            value={zoom}
            disabled={!connected}
            onChange={(e) => setZoom(+e.target.value)}
            className="min-w-0 flex-1 accent-accent"
          />
          <button
            type="button"
            aria-label={t("Reset zoom")}
            disabled={!connected}
            onClick={() => setZoom(1)}
            className="text-sm font-semibold tabular-nums"
          >
            {Math.round(zoom * 100)}%
          </button>
          <button
            type="button"
            aria-label={t("Zoom in")}
            disabled={!connected || zoom >= 3}
            onClick={() => setZoom(zoom + 0.05)}
            className="grid h-11 w-11 place-items-center rounded-full bg-raised"
          >
            <Plus size={20} />
          </button>
        </div>
      </section>
    </div>
  );
}
