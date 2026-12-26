export class AnilistApiError extends Error {
  status: number;
  body: string;
  /** Set on a rate limit (429): how long to wait before asking again. */
  retryAfterMs?: number;

  constructor(status: number, body: string, retryAfterMs?: number) {
    super(`AniList HTTP ${status}: ${body.slice(0, 200)}`);
    this.status = status;
    this.body = body;
    this.retryAfterMs = retryAfterMs;
  }

  /**
   * AniList's own "Not Found." answer, as opposed to a 404 from anything in
   * between. Asking again cannot change it.
   */
  get isNotFound(): boolean {
    if (this.status !== 404 && this.status !== 200) return false;
    return this.messages.some((message) => /^not found\.?$/i.test(message.trim()));
  }

  get isAuthenticationError(): boolean {
    if (this.status === 401) return true;
    if (this.status !== 400 && this.status !== 200) return false;
    return this.messages.some((message) =>
      /^(invalid token|token (?:has )?expired|unauthenticated)\.?$/i.test(message.trim()),
    );
  }

  private get messages(): string[] {
    try {
      const parsed = JSON.parse(this.body);
      return parsed.errors?.map((error: { message?: string }) => error.message ?? "") ?? [];
    } catch {
      /* GraphQL errors may already be reduced to their message. */
      return [this.body];
    }
  }
}

/** Whether a failed request means AniList has no such anime. */
export function isAnilistNotFound(error: unknown): boolean {
  return error instanceof AnilistApiError && error.isNotFound;
}
