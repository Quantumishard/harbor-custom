type Invoke = (...args: never[]) => unknown;

/** What `src/lib/music/whose-library.ts` does while nobody else is chosen. */
export const oneLibrary = (invoke: Invoke) => ({
  musicLibraryName: () => null,
  inOwnName: (list: string) => list,
  onMusicLibraryNeeded() {},
  openMusicLibrary: (_name: null, ready: Promise<unknown>) => ready,
  inMusicLibrary: invoke,
  readMusicLibrary: invoke,
});
