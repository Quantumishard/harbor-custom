// status_code in the body of TMDB's 401: 7 invalid key, 10 suspended key.
const ABOUT_THE_KEY = new Set([7, 10]);

const refused = new Set<string>();
const listeners = new Set<() => void>();

function statusCode(body: string): number | undefined {
  try {
    return (JSON.parse(body) as { status_code?: number } | null)?.status_code;
  } catch {
    return undefined;
  }
}

/** Learns from TMDB's answer to a request with `key` whether it accepts that key. */
export function noteTmdbAnswer(key: string, status: number, body = ""): void {
  const known = refused.has(key);
  if (status === 200 && known) refused.delete(key);
  else if (status === 401 && !known && ABOUT_THE_KEY.has(statusCode(body) ?? 0)) refused.add(key);
  else return;
  listeners.forEach((listener) => listener());
}

/** Whether TMDB refused this key and has not accepted it since. Known until the app closes. */
export function isKeyRefused(key: string): boolean {
  return refused.has(key);
}

export function subscribeRefusedKeys(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}
