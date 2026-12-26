import "./laurel.css";

export function laurelFace({
  size = 120,
  children,
}: {
  size?: number;
  children?: React.ReactNode;
}) {
  return (
    <span
      className="relative inline-flex shrink-0 items-center justify-center"
      style={{ width: size, height: size * (1682 / 2000), paddingBottom: size * 0.14 }}
    >
      <i aria-hidden className="award-laurel absolute inset-0" />
      <span
        className="relative flex items-center justify-center"
        style={{ width: size * 0.46, height: size * 0.6 }}
      >
        {children}
      </span>
    </span>
  );
}

export const Laurel = laurelFace;
