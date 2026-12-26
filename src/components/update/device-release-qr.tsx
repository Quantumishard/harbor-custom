import { useEffect, useState } from "react";
import { useT } from "@/lib/i18n";
import type { DeviceUpdate } from "@/lib/updater/device-release";

export function DeviceReleaseQr({ update }: { update: DeviceUpdate }) {
  const t = useT();
  const [code, setCode] = useState("");
  useEffect(() => {
    if (update.kind === "android") return;
    let live = true;
    void import("qrcode")
      .then(({ default: qr }) => qr.toDataURL(update.url, { width: 360, margin: 4 }))
      .then((src) => {
        if (live) setCode(src);
      })
      .catch(() => {});
    return () => {
      live = false;
    };
  }, [update]);
  if (update.kind === "android") return null;
  return (
    <div className="flex flex-wrap items-center gap-5">
      {code && (
        <img alt={t("QR code")} className="w-[clamp(160px,24vh,280px)] rounded-xl" src={code} />
      )}
      <div className="min-w-0 flex-1">
        <p className="break-all font-semibold text-ink">{update.name}</p>
        <p className="break-all text-ink-muted" dir="ltr">
          {update.url}
        </p>
      </div>
    </div>
  );
}
