import { useEffect, useState } from "react";

export function useChromeHidden(): boolean {
  const [hidden, setHidden] = useState(
    () =>
      typeof document !== "undefined" && document.documentElement.dataset.chromeHidden === "true",
  );
  useEffect(() => {
    const root = document.documentElement;
    const read = () => setHidden(root.dataset.chromeHidden === "true");
    read();
    const obs = new MutationObserver(read);
    obs.observe(root, { attributes: true, attributeFilter: ["data-chrome-hidden"] });
    return () => obs.disconnect();
  }, []);
  return hidden;
}
