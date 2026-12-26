import { useState, type ComponentType, type ImgHTMLAttributes } from "react";
import { useProxiedImageSrc } from "@/lib/remote-image-proxy";

type ImageProps = ImgHTMLAttributes<HTMLImageElement>;
export function CoverImg({
  src,
  as: Image = "img",
  style,
  onError,
  ...rest
}: ImageProps & { as?: "img" | ComponentType<ImageProps> }) {
  const resolved = useProxiedImageSrc(src);
  const [failed, setFailed] = useState<string>();
  // The box behind a cover already stands in for it, so a broken-image icon only adds noise.
  const broken = !!resolved && failed === resolved;
  return (
    <Image
      {...rest}
      src={resolved}
      style={broken ? { ...style, visibility: "hidden" } : style}
      onError={(event) => {
        setFailed(resolved);
        onError?.(event);
      }}
    />
  );
}
