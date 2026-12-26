const KEY = "harbor.restore.unfinished";

/** Remembers over the reload that a restore did not finish. */
export function noteUnfinishedRestore(): void {
  try {
    sessionStorage.setItem(KEY, "1");
  } catch {
    /* the reload matters more than the message */
  }
}

export function hadUnfinishedRestore(): boolean {
  try {
    return sessionStorage.getItem(KEY) !== null;
  } catch {
    return false;
  }
}

export function forgetUnfinishedRestore(): void {
  try {
    sessionStorage.removeItem(KEY);
  } catch {
    /* nothing was remembered either */
  }
}
