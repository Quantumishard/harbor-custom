import { useEffect, useRef } from "react";
import { holdTvMenu } from "@/lib/keyboard-navigation";

/** Hidden Back/Escape target for TV focus scopes. Not focusable itself. */
export function TvModalClose({ onClose, label }: { onClose: () => void; label: string }) {
  return (
    <button
      type="button"
      data-tv-modal-close
      tabIndex={-1}
      className="hidden"
      aria-label={label}
      onClick={onClose}
    />
  );
}

/**
 * For a small menu whose box carries `data-tv-focus-scope`: the keys start inside it, Back
 * closes it, and the button that opened it has them again.
 */
export function TvMenuKeys({ onClose }: { onClose: () => void }) {
  const ref = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    const menu = ref.current?.closest<HTMLElement>("[data-tv-focus-scope]");
    return menu ? holdTvMenu(menu) : undefined;
  }, []);
  return (
    <button
      ref={ref}
      type="button"
      data-tv-modal-close
      tabIndex={-1}
      className="hidden"
      aria-hidden
      onClick={(e) => {
        // Some windows close on a click on their ground, which this lies on.
        e.stopPropagation();
        onClose();
      }}
    />
  );
}
