import { TitleLogo } from "@/components/title-logo";
import { useEffect, useRef, useState } from "react";

function LogoLayer({
  url,
  title,
  onReady,
  onFailed,
}: {
  url: string;
  title: string;
  onReady: () => void;
  onFailed: () => void;
}) {
  return (
    <TitleLogo
      src={url}
      alt={title}
      decoding="async"
      onLoad={onReady}
      onError={onFailed}
      fade="500ms cubic-bezier(0.4, 0, 0.2, 1)"
      className="absolute bottom-0 start-0 max-h-[124px] w-auto max-w-[440px] object-contain object-left rtl:object-right drop-shadow-[0_6px_24px_rgba(0,0,0,0.45)]"
    />
  );
}

export function TitlePlate({ title, logo }: { title: string; logo?: string }) {
  const [failed, setFailed] = useState<Set<string>>(() => new Set());
  const active = logo && !failed.has(logo) ? logo : undefined;
  const [layers, setLayers] = useState<{ id: number; url: string }[]>([]);
  const nextId = useRef(0);
  const [settled, setSettled] = useState(false);
  const [readyLogo, setReadyLogo] = useState<string | null>(null);

  useEffect(() => {
    setSettled(false);
    const timer = setTimeout(() => setSettled(true), 900);
    return () => clearTimeout(timer);
  }, [title]);

  useEffect(() => {
    if (!active) {
      setLayers((prev) => (prev.length === 0 ? prev : []));
      return;
    }
    const id = nextId.current++;
    setLayers((prev) =>
      prev[prev.length - 1]?.url === active ? prev : [...prev, { id, url: active }],
    );
  }, [active]);

  const settle = (id: number) =>
    setLayers((prev) => {
      const idx = prev.findIndex((l) => l.id === id);
      return idx > 0 ? prev.slice(idx) : prev;
    });

  // The logo can take seconds to be found and to arrive. The name stands in for
  // it, after a pause long enough for a quick logo to appear without a swap.
  const hasLogo = layers.some((l) => l.url === readyLogo);

  return (
    <div data-harbor-hero-title className="relative flex min-h-[120px] flex-col justify-end">
      <h1
        className={`font-display text-[80px] font-medium leading-[0.95] tracking-tight text-ink transition-opacity duration-500 ${!hasLogo && settled ? "opacity-100" : "opacity-0"}`}
      >
        {title}
      </h1>
      {layers.map((l) => (
        <LogoLayer
          key={l.id}
          url={l.url}
          title={title}
          onReady={() => {
            setReadyLogo(l.url);
            settle(l.id);
          }}
          onFailed={() => {
            setFailed((s) => new Set(s).add(l.url));
            setLayers((prev) => prev.filter((x) => x.id !== l.id));
          }}
        />
      ))}
    </div>
  );
}
