import { AnilistApiError } from "./errors";

const AUTO_RETRIES = 2;
const RETRY_MS = 15_000;
// Retry-After counts whole seconds, so a retry sent exactly on it can still
// land inside the block's last second.
const RATE_LIMIT_MARGIN_MS = 1_000;

export type AnilistLoadRetry = { delayMs: number; rateLimited: boolean };

/**
 * When a failed AniList load should run again by itself, or null once the
 * automatic retries are used up and the next one is left to the user. A rate
 * limit waits out AniList's block: any request sent sooner is refused.
 */
export function anilistLoadRetry(error: unknown, autoRetriesUsed: number): AnilistLoadRetry | null {
  if (autoRetriesUsed >= AUTO_RETRIES) return null;
  if (error instanceof AnilistApiError && error.retryAfterMs != null) {
    return { delayMs: error.retryAfterMs + RATE_LIMIT_MARGIN_MS, rateLimited: true };
  }
  return { delayMs: RETRY_MS, rateLimited: false };
}
