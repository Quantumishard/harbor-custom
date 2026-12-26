import { useState } from "react";

/** A remote picture that steps aside when it cannot be loaded, leaving what lies beneath it. */
export function ChristmasImage({ src, lazy = false }: { src: string; lazy?: boolean }) {
  const [failed, setFailed] = useState<string | null>(null);
  if (failed === src) return null;
  return (
    <img
      src={src}
      alt=""
      loading={lazy ? "lazy" : undefined}
      decoding="async"
      draggable={false}
      onError={() => setFailed(src)}
    />
  );
}
