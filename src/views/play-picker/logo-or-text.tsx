import { TitleLogo } from "@/components/title-logo";
import { useState } from "react";

export function LogoOrText({
  logo,
  fallbackText,
  imgClass,
  textClass,
  onDark,
}: {
  logo: string | null;
  fallbackText: string;
  imgClass: string;
  textClass: string;
  onDark?: boolean;
}) {
  const [failed, setFailed] = useState<string | null>(null);
  if (!logo || failed === logo) {
    return <p className={textClass}>{fallbackText}</p>;
  }
  return (
    <TitleLogo
      keep={fallbackText}
      src={logo}
      alt={fallbackText}
      onError={() => setFailed(logo)}
      className={imgClass}
      onDark={onDark}
    />
  );
}
