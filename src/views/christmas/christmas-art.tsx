const SNOW: readonly (readonly [number, number, number])[] = [
  [4, 30, 2.2],
  [11, 46, 1.6],
  [17, 22, 1.4],
  [24, 62, 2],
  [31, 10, 1.6],
  [38, 38, 2.4],
  [45, 18, 1.4],
  [52, 54, 1.8],
  [59, 8, 2],
  [66, 34, 1.5],
  [73, 58, 2.2],
  [80, 16, 1.6],
  [87, 42, 2],
  [94, 26, 1.4],
];

/** The section's own drawing, so it needs no image file. */
export function ChristmasTree({ className }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 64 76" aria-hidden="true" focusable="false">
      <ellipse cx="32" cy="70" rx="24" ry="5" fill="var(--christmas-snow)" />
      <rect x="28" y="60" width="8" height="10" rx="1.5" fill="#7a5136" />
      <path d="M32 9 47 30h-8l14 17H42l14 16H8l14-16H11l14-17h-8Z" fill="#2f7d5b" />
      <path d="M32 9 47 30h-8l14 17H42l14 16H32Z" fill="#256349" />
      <path
        d="m32 1 2.5 5.2 5.7.8-4.1 4 1 5.7-5.1-2.7-5.1 2.7 1-5.7-4.1-4 5.7-.8Z"
        fill="#f0c04e"
      />
      <circle cx="26" cy="30" r="2.4" fill="#d6453d" />
      <circle cx="38" cy="39" r="2.4" fill="#f0c04e" />
      <circle cx="23" cy="48" r="2.4" fill="#f4f1ea" />
      <circle cx="41" cy="54" r="2.4" fill="#d6453d" />
      <circle cx="30" cy="57" r="2.4" fill="#f0c04e" />
    </svg>
  );
}

export function ChristmasSnowfall({ className }: { className?: string }) {
  return (
    <span className={className} aria-hidden="true">
      {SNOW.map(([left, top, size], index) => (
        <span
          key={left}
          className="christmas-flake"
          style={{
            insetInlineStart: `${left}%`,
            top: `${top}%`,
            width: size * 2,
            height: size * 2,
            animationDelay: `${(index % 7) * -1.3}s`,
          }}
        />
      ))}
    </span>
  );
}

export function ChristmasHills({ className }: { className?: string }) {
  return (
    <svg
      className={className}
      viewBox="0 0 1200 126"
      preserveAspectRatio="none"
      aria-hidden="true"
      focusable="false"
    >
      <path
        d="M0 78C170 52 330 84 500 74S820 44 980 60S1130 72 1200 62V126H0Z"
        fill="var(--christmas-hill)"
      />
      <path d="M0 104C240 80 420 102 620 92S1010 74 1200 90V126H0Z" fill="var(--christmas-field)" />
    </svg>
  );
}

/** A small, viewport-sized decorative layer; no timers or pointer interaction. */
export function ChristmasPageSnow() {
  return (
    <div className="xf-page-snow" aria-hidden="true">
      <div className="xf-snow-field">
        {Array.from({ length: 28 }, (_, i) => (
          <span
            key={i}
            style={{
              left: ((i * 37 + 3) % 101) + "%",
              width: 2 + (i % 3),
              height: 2 + (i % 3),
              animationDuration: 13 + ((i * 7) % 13) + "s",
              animationDelay: -(i * 3.7) + "s",
              opacity: 0.18 + (i % 4) * 0.07,
            }}
          />
        ))}
      </div>
    </div>
  );
}
