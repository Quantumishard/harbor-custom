import { useEffect } from "react";
import { captureSessionScope, currentAuthor, subscribeAuthor } from "@/lib/theme-auth";
import { matchRatings, sendRatings } from "@/lib/ratings/import/bulk";

export function useRatingsSync(): void {
  useEffect(() => {
    let closed = false;
    // Whether the run under way is still for the account that is signed in now. If it is not, it
    // ends by itself, and the next account does not wait for that.
    let running: (() => boolean) | null = null;
    const load = async () => {
      if (!currentAuthor()?.handle || running?.()) return;
      const isCurrent = captureSessionScope();
      running = isCurrent;
      try {
        const { toSend } = await matchRatings();
        await sendRatings(toSend, () => closed || !isCurrent());
      } catch {
        /* ignore */
      } finally {
        if (running === isCurrent) running = null;
      }
    };
    void load();
    const off = subscribeAuthor(() => void load());
    return () => {
      closed = true;
      off();
    };
  }, []);
}
