import { readFileSync } from "node:fs";
import ts from "typescript";

export function hookHarness(
  file: string,
  exportName: string,
  mocks: Record<string, any>,
  globals: Record<string, any> = {},
) {
  const refs: any[] = [],
    states: any[] = [],
    memos: any[] = [],
    effects: any[] = [];
  let ri = 0,
    si = 0,
    mi = 0,
    ei = 0;
  let pending: any[] = [];
  const same = (a: any[], b: any[]) =>
    !!a && !!b && a.length === b.length && a.every((v, i) => Object.is(v, b[i]));
  const react = {
    useRef(value: any) {
      const i = ri++;
      return (refs[i] ??= { current: value });
    },
    useState(value: any) {
      const i = si++;
      if (!(i in states)) states[i] = typeof value === "function" ? value() : value;
      return [
        states[i],
        (next: any) => {
          states[i] = typeof next === "function" ? next(states[i]) : next;
        },
      ];
    },
    useMemo(create: () => any, deps: any[]) {
      const i = mi++;
      if (!memos[i] || !same(memos[i].deps, deps)) memos[i] = { deps, value: create() };
      return memos[i].value;
    },
    useCallback(fn: any, deps: any[]) {
      return react.useMemo(() => fn, deps);
    },
    useEffect(run: () => any, deps: any[]) {
      const i = ei++;
      if (!effects[i] || !same(effects[i].deps, deps)) pending.push({ i, run, deps });
    },
    useLayoutEffect(run: () => any, deps: any[]) {
      const i = ei++;
      if (!effects[i] || !same(effects[i].deps, deps)) pending.push({ i, run, deps, layout: true });
    },
    useSyncExternalStore(_subscribe: any, snapshot: () => any) {
      return snapshot();
    },
  };
  const output = ts.transpileModule(readFileSync(file, "utf8"), {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2022,
      jsx: ts.JsxEmit.ReactJSX,
    },
  }).outputText;
  const api: any = {};
  new Function("require", "exports", ...Object.keys(globals), output)(
    (name: string) => {
      if (name === "react") return react;
      // Final ordering is exercised directly in cw-order.test.ts; hook suites
      // only need the module to exist so they can keep asserting source gating.
      if (name === "@/lib/cw-order") return { sortCwFinal: (items: any[]) => items };
      if (name in mocks) return mocks[name];
      if (name === "@/lib/watched-threshold")
        return {
          isAnimePlayback: (src: any) =>
            src.meta.type === "anime" ||
            src.isAnime === true ||
            !!src.episode?.kitsuStreamId ||
            /^(kitsu|mal|anilist|anidb):/.test(src.meta.id),
          configuredWatchedThreshold: () => null,
          watchedThreshold: (_settings: any, _anime: boolean, defaultPct: number) => defaultPct,
          watchedThresholdForId: (_id: string, _anime: any, defaultPct: number) => defaultPct,
        };
      if (name === "@/lib/settings")
        return {
          useSettings: () => ({
            settings: { animeWatchedThreshold: null, nonAnimeWatchedThreshold: null },
          }),
        };
      if (name === "@/lib/streams/episode-file")
        return {
          playbackEpisodeSpan: (season: any, episode: any) =>
            season == null || episode == null
              ? undefined
              : { season, episode, episodeEnd: episode },
          verifiedPlaybackFileName: (via: string, filename?: string | null) =>
            via === "direct" || via === "youtube" ? undefined : (filename ?? undefined),
          restoredSelectionCoversEpisode: (selection: any, hint: any) => {
            if (!hint || hint.season == null || hint.episode == null) return true;
            if (selection?.mediaKind !== "series") return true;
            const expected = selection.expected;
            if (expected) {
              const last = expected.episodeEnd ?? expected.episode;
              return (
                expected.season === hint.season &&
                hint.episode >= expected.episode &&
                hint.episode <= last
              );
            }
            const name = selection.file?.torrentPath ?? selection.file?.name ?? "";
            if (!name) return false;
            const match = /S(\d{1,3})[ ._-]*E(\d{1,4})/i.exec(name);
            return !!match && Number(match[1]) === hint.season && Number(match[2]) === hint.episode;
          },
        };
      if (name === "@/lib/streams/selection") {
        const mediaKindForMetaType = (type: any) =>
          type === "movie" ? "movie" : type === "series" || type === "anime" ? "series" : undefined;
        const build = (mediaKind: any, _stream: any, _hint: any, opts?: any) => ({
          mediaKind,
          scope: opts?.scope ?? (mediaKind === "movie" ? "title" : "episode"),
          provenance: opts?.provenance ?? "fallback",
        });
        return {
          mediaKindForMetaType,
          selectionContextFor: (_stream: any, _hint: any, opts: any) =>
            build(opts?.mediaKind, _stream, _hint, opts),
          selectionContextForMetaType: (type: any, stream: any, hint?: any, opts?: any) => {
            const mediaKind = mediaKindForMetaType(type);
            return mediaKind ? build(mediaKind, stream, hint, opts) : undefined;
          },
          selectionForRestoredStream: (
            saved: any,
            stream: any,
            fallback: any,
            episode?: { season?: number | null; episode?: number | null },
          ) => {
            const savedHash = saved?.file?.infoHash?.trim().toLowerCase();
            const streamHash = stream?.infoHash?.trim().toLowerCase();
            if (!saved || !savedHash || !streamHash || savedHash !== streamHash) return fallback;
            const expected = saved.expected;
            if (expected && episode?.season != null && episode?.episode != null) {
              const last = expected.episodeEnd ?? expected.episode;
              if (
                expected.season !== episode.season ||
                episode.episode < expected.episode ||
                episode.episode > last
              )
                return fallback;
            }
            return saved;
          },
        };
      }
      throw new Error(`Unexpected dependency ${name}`);
    },
    api,
    ...Object.values(globals),
  );
  return {
    render(...args: any[]) {
      ri = si = mi = ei = 0;
      pending = [];
      const result = api[exportName](...args);
      pending.sort((a, b) => Number(!!b.layout) - Number(!!a.layout));
      for (const { i } of pending) effects[i]?.cleanup?.();
      for (const { i, run, deps, layout } of pending) effects[i] = { deps, cleanup: run(), layout };
      return result;
    },
    unmount() {
      for (const layout of [true, false]) {
        for (const effect of effects) if (!!effect?.layout === layout) effect?.cleanup?.();
      }
      // The next render mounts it anew.
      refs.length = states.length = memos.length = effects.length = 0;
    },
  };
}

export const flushPromises = async () => {
  for (let i = 0; i < 12; i++) await Promise.resolve();
};
