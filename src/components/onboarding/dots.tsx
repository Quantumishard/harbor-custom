import { useT } from "@/lib/i18n";

export function Dots({
  count,
  active,
  onJump,
}: {
  count: number;
  active: number;
  onJump: (i: number) => void;
}) {
  const t = useT();
  return (
    <div className="flex items-center gap-2">
      {Array.from({ length: count }).map((_, i) => (
        <button
          key={i}
          onClick={() => onJump(i)}
          aria-label={t("Step {n}", { n: i + 1 })}
          className={`relative h-1.5 rounded-full transition-all duration-300 before:absolute before:-inset-x-1 before:-inset-y-2.5 ${
            i === active ? "w-9 bg-ink" : "w-1.5 bg-ink-subtle/40 hover:bg-ink-subtle"
          }`}
        />
      ))}
    </div>
  );
}
