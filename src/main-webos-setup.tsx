import { installAbortMethods } from "./lib/abort-methods";
import { useState } from "react";
import { createRoot } from "react-dom/client";
import { MobileOnboard } from "@/views/mobile/onboard/mobile-onboard";
import { normalizeLanguage, setUiLanguage, useT } from "@/lib/i18n";
import { readHandoffCodeFromLocation } from "@/lib/tv-handoff/handoff-code";
import "@/index.css";

installAbortMethods(AbortSignal, AbortController);
const initialCode = readHandoffCodeFromLocation();
setUiLanguage(normalizeLanguage(navigator.language));

function PhoneSetup() {
  const t = useT();
  const [done, setDone] = useState(false);
  return done ? (
    <main className="grid min-h-dvh place-items-center bg-canvas text-ink">{t("Done")}</main>
  ) : (
    <MobileOnboard initialCode={initialCode} setupOnly onExit={() => setDone(true)} />
  );
}

createRoot(document.getElementById("root")!).render(<PhoneSetup />);
