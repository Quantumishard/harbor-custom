import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { knownPageAspect, measureSpreadAspects, rememberPageAspect } from "../reader-utils";

type Result = { urls: string[]; aspects: number[]; finished: boolean };

export function useSpreadAspects(urls: string[], enabled: boolean, prepared?: readonly number[]) {
  const [result, setResult] = useState<Result | null>(null);
  const [recoveryPass, setRecoveryPass] = useState(0);
  const recoveredUrls = useRef<string[] | null>(null);
  const activeUrls = useRef(urls);
  activeUrls.current = urls;
  const seed = useMemo(
    () => urls.map((url, i) => prepared?.[i] || knownPageAspect(url)),
    [urls, prepared],
  );
  const reportAspect = useCallback(
    (index: number, value: number) => {
      if (activeUrls.current !== urls || !urls[index] || !Number.isFinite(value) || value <= 0)
        return;
      rememberPageAspect(urls[index]!, value);
      setResult((previous) => {
        const aspects = previous?.urls === urls ? previous.aspects : seed;
        if (aspects[index] === value) return previous;
        const next = aspects.slice();
        next[index] = value;
        return { urls, aspects: next, finished: previous?.urls === urls && previous.finished };
      });
    },
    [urls, seed],
  );
  // A successful visible image can arrive after the initial probe failed
  // (for example, a Suwayomi rate limit has expired). Recheck the unresolved
  // dimensions once without making the user toggle reading modes.
  const reportVisibleAspect = useCallback(
    (index: number, value: number) => {
      if (activeUrls.current !== urls || !Number.isFinite(value) || value <= 0) return;
      reportAspect(index, value);
      if (
        enabled &&
        result?.urls === urls &&
        result.finished &&
        !result.aspects[index] &&
        result.aspects.some((aspect, i) => i !== index && !aspect) &&
        recoveredUrls.current !== urls
      ) {
        recoveredUrls.current = urls;
        setRecoveryPass((pass) => pass + 1);
      }
    },
    [urls, enabled, result, reportAspect],
  );
  useEffect(() => {
    if (!enabled || !urls.length) return;
    let cancelled = false;
    const valid = () => !cancelled && activeUrls.current === urls;
    void measureSpreadAspects(urls, valid, reportAspect, seed)
      .then((measured) => {
        if (!valid()) return;
        setResult((previous) => ({
          urls,
          aspects: measured.map((value, i) =>
            previous?.urls === urls ? previous.aspects[i] || value : value,
          ),
          finished: true,
        }));
      })
      .catch(() => {
        if (valid())
          setResult((previous) => ({
            urls,
            aspects: previous?.urls === urls ? previous.aspects : seed,
            finished: true,
          }));
      });
    return () => {
      cancelled = true;
    };
  }, [urls, enabled, seed, reportAspect, recoveryPass]);
  const aspects = result?.urls === urls ? result.aspects : seed;
  return {
    aspects,
    ready:
      !enabled || aspects.every((value) => value > 0) || (result?.urls === urls && result.finished),
    reportAspect: reportVisibleAspect,
  };
}
