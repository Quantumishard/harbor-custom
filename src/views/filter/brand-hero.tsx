import { useEffect, useState } from "react";
import { tmdbCompanyArt, type CompanyArt } from "@/lib/providers/tmdb";
import type { BrowseId, BrowseKind } from "@/lib/providers/tmdb/tmdb-brands";
import { useSettings } from "@/lib/settings";
import { useT } from "@/lib/i18n";
import { TitleLogo } from "@/components/title-logo";
import { useSettledLogo } from "@/lib/use-settled-logo";

/** `held`: a picture can still come, so its room is kept from the start. */
type BrandArt = CompanyArt & { held: boolean; loading: boolean };

const EMPTY: CompanyArt = { logo: null, backdrop: null, count: 0, span: "" };

export function useBrandArt(id: BrowseId, mediaType: "movie" | "tv", brand: BrowseKind): BrandArt {
  const { settings } = useSettings();
  const [art, setArt] = useState<CompanyArt>(EMPTY);
  const held = !!settings.tmdbKey && !!id;
  const [loading, setLoading] = useState(held);
  useEffect(() => {
    setArt(EMPTY);
    setLoading(held);
    if (!settings.tmdbKey || !id) return;
    let alive = true;
    void tmdbCompanyArt(settings.tmdbKey, id, mediaType, brand)
      .then((a) => {
        if (alive) setArt(a);
      })
      .finally(() => {
        if (alive) setLoading(false);
      });
    return () => {
      alive = false;
    };
  }, [settings.tmdbKey, id, mediaType, brand, held]);
  return { ...art, held, loading };
}

function usePicture(src: string | null): "none" | "loading" | "there" | "failed" {
  const [done, setDone] = useState<{ src: string; end: "there" | "failed" } | null>(null);
  useEffect(() => {
    if (!src) return;
    const img = new Image();
    img.onload = () => setDone({ src, end: "there" });
    img.onerror = () => setDone({ src, end: "failed" });
    img.src = src;
    return () => {
      img.onload = null;
      img.onerror = null;
    };
  }, [src]);
  if (!src) return "none";
  return done?.src === src ? done.end : "loading";
}

export function BrandHero({
  art,
  kicker,
  title,
  subtitle,
  children,
}: {
  art: BrandArt;
  kicker: string;
  title: string;
  subtitle: string;
  children?: React.ReactNode;
}) {
  const t = useT();
  const lit = usePicture(art.backdrop) === "there";
  const logo = usePicture(art.logo);
  const settled = useSettledLogo(art.logo, logo === "there");
  const showsLogo = logo === "there" && !!settled;
  // A logo is higher than the name it replaces, so the word above them comes when that is settled.
  const waiting = art.loading || logo === "loading" || (logo === "there" && !showsLogo);

  const facts = [
    art.count > 0 ? t("{n} titles", { n: art.count.toLocaleString() }) : "",
    art.span,
  ].filter(Boolean);

  return (
    <div className={`brand-hero ${art.held ? "is-held" : ""}`}>
      {art.backdrop && (
        <div
          aria-hidden
          className="brand-hero-art"
          style={{ backgroundImage: `url(${art.backdrop})`, opacity: lit ? 1 : 0 }}
        />
      )}
      <div aria-hidden className="brand-hero-scrim" />
      <div aria-hidden className="brand-hero-side" />
      <div className="brand-hero-body">
        <span className={`brand-hero-kicker ${waiting ? "is-waiting" : ""}`}>{kicker}</span>
        {art.logo && showsLogo ? (
          <TitleLogo src={art.logo} alt={title} className="brand-hero-logo" draggable={false} />
        ) : (
          <h1 className="brand-hero-title">{title}</h1>
        )}
        {(art.held || facts.length > 0) && (
          <span className="brand-hero-facts">{facts.join(" · ")}</span>
        )}
        <p className="brand-hero-sub">{subtitle}</p>
        {children}
      </div>
    </div>
  );
}
