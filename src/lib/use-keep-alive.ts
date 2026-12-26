import { useEffect, useState } from "react";

export function useKeepAlive(
  active: boolean,
  requested: boolean,
  pin = false,
  timeout = 1500,
): boolean {
  const [mounted, setMounted] = useState(active && requested);
  useEffect(() => {
    if (!requested) {
      setMounted(false);
      return;
    }
    if (active || pin) {
      setMounted(true);
      return;
    }
    const t = setTimeout(() => setMounted(false), timeout);
    return () => clearTimeout(t);
  }, [active, requested, pin, timeout]);
  return requested && (mounted || active || pin);
}
