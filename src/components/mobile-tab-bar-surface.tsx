import type { ReactNode } from "react";

export function MobileTabBarSurface({
  children,
  className = "",
}: {
  children: ReactNode;
  className?: string;
}) {
  return (
    <div
      className={`pointer-events-auto flex w-[min(400px,100%)] items-center justify-between rounded-xl border border-edge-soft/60 bg-elevated/80 px-2 py-2 shadow-[0_12px_34px_-10px_rgba(0,0,0,0.55)] backdrop-blur-2xl ${className}`}
    >
      {children}
    </div>
  );
}

export function MobileTabHighlight({ active, children }: { active: boolean; children: ReactNode }) {
  return (
    <span
      className={`flex h-10 w-[52px] max-w-full items-center justify-center rounded-[13px] transition-[background-color,transform] duration-200 active:scale-95 ${
        active ? "bg-accent-soft text-accent" : "bg-transparent text-ink-subtle"
      }`}
    >
      {children}
    </span>
  );
}
