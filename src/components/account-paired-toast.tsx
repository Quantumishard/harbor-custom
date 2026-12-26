import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { MonitorSmartphone } from "lucide-react";
import { ACCOUNT_PAIRED_EVENT, type AccountPaired } from "@/lib/devices/account-pairing";
import { useT } from "@/lib/i18n";

const SHOW_MS = 8000;

/** Says so when the Harbor account pairs a device, since nobody typed a code for it. */
export function AccountPairedToast() {
  const t = useT();
  const [names, setNames] = useState<string[]>([]);
  const [shown, setShown] = useState(false);
  const timer = useRef(0);

  useEffect(() => {
    const paired = (event: Event) => {
      setNames((event as CustomEvent<AccountPaired>).detail.names);
      window.clearTimeout(timer.current);
      timer.current = window.setTimeout(() => setShown(false), SHOW_MS);
    };
    window.addEventListener(ACCOUNT_PAIRED_EVENT, paired);
    return () => {
      window.removeEventListener(ACCOUNT_PAIRED_EVENT, paired);
      window.clearTimeout(timer.current);
    };
  }, []);

  useEffect(() => {
    if (names.length === 0) return;
    const frame = requestAnimationFrame(() => setShown(true));
    return () => cancelAnimationFrame(frame);
  }, [names]);

  if (names.length === 0) return null;
  return createPortal(
    <div
      role="status"
      style={{
        bottom: "calc(2rem + var(--harbor-music-dock, 0px) + var(--harbor-viewport-bottom, 0px))",
      }}
      className="pointer-events-none fixed inset-x-0 z-[9998] flex justify-center px-6"
      onTransitionEnd={() => {
        if (!shown) setNames([]);
      }}
    >
      <div
        className={`flex max-w-[min(100%,40rem)] items-center gap-4 rounded-lg bg-elevated px-5 py-3.5 ring-1 ring-edge shadow-[0_10px_30px_-12px_rgba(0,0,0,0.6)] transition-[opacity,transform] duration-300 ease-[cubic-bezier(0.16,1,0.3,1)] motion-reduce:transition-none ${
          shown ? "translate-y-0 opacity-100" : "translate-y-6 opacity-0"
        }`}
      >
        <MonitorSmartphone aria-hidden size={26} className="shrink-0 text-accent" />
        <span className="flex min-w-0 flex-col">
          <span className="truncate text-[clamp(13.5px,1.9vh,22px)] font-semibold text-ink">
            {names.join(", ")}
          </span>
          <span className="text-[clamp(12px,1.6vh,18px)] text-ink-subtle">
            {t("devices.accountPaired")}
          </span>
        </span>
      </div>
    </div>,
    document.body,
  );
}
