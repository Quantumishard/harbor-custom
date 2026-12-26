import { setTimeout as sleep } from "node:timers/promises";
import { Cdp } from "./harbor-diag.mjs";

// This function runs in the TV page. A performance.mark per frame retains
// a new browser object until the end of the run and can trigger GC itself.
// Record offsets from one trace marker so swaps still use the same clock.
export function motionClock(clock) {
  const frames = new Float64Array(8192);
  const motions = new Float64Array(8192);
  const inputs = new Float64Array(512);
  let f = 0,
    m = 0,
    i = 0;
  clock.clearMarks("harborClock");
  clock.mark("harborClock");
  const origin = clock.getEntriesByName("harborClock", "mark")[0].startTime;
  clock.clearMarks("harborClock");
  return {
    now: () => clock.now() - origin,
    frame() {
      frames[f++] = clock.now() - origin;
    },
    move() {
      motions[m++] = clock.now() - origin;
    },
    input(event) {
      // Harbor's earlier window capture listener can move focus synchronously.
      // Use the dispatch timestamp even when focusin ran before this listener.
      const now = clock.now();
      const stamp = event?.timeStamp;
      inputs[i++] = (stamp >= origin && stamp <= now ? stamp : now) - origin;
    },
    finish() {
      if (f > frames.length || m > motions.length || i > inputs.length)
        throw new Error("Motion sample capacity exceeded");
      return {
        frames: Array.from(frames.subarray(0, f)),
        motion: Array.from(motions.subarray(0, m)),
        input: Array.from(inputs.subarray(0, i)),
      };
    },
  };
}

// Include the time spent waiting for the first frame and any unfinished
// frame at the end. A one-second window entirely inside a stall counts too.
export function frameStats(samples, start, stop) {
  if (!(stop > start)) throw new Error("No motion interval");
  const times = samples.filter((t) => t >= start && t < stop).sort((a, b) => a - b);
  if (!times.length) return null;
  const duration = stop - start;
  const gaps = [];
  let previous = start;
  let low = duration >= 1000 ? times.filter((t) => t < start + 1000).length : null;
  let right = 0;
  for (let i = 0; i <= times.length; i++) {
    const t = times[i] ?? stop;
    if (t > previous) gaps.push(t - previous);
    // After the first window the count can only decrease immediately
    // after passing a frame. Never drop the first frame of the last second.
    if (t + 1000 < stop) {
      while (right < times.length && times[right] <= t + 1000) right++;
      low = Math.min(low, right - i - 1);
    }
    previous = t;
  }
  gaps.sort((a, b) => a - b);
  const round = (value) => Math.round(value * 10) / 10;
  const percentile = (p) => round(gaps[Math.ceil(gaps.length * p) - 1]);
  return {
    frames: times.length,
    durationMs: round(duration),
    fps: round((times.length * 1000) / duration),
    slowestSecond: low,
    p95Ms: percentile(0.95),
    p99Ms: percentile(0.99),
    worstMs: percentile(1),
    over25: gaps.filter((t) => t > 25).length,
    over50: gaps.filter((t) => t > 50).length,
  };
}

// The compositor can stop swapping between remote presses. Keep the full
// frame report, but also time each input to its first observed move and the
// next browser swap. A swap may contain unrelated work on the same page.
export function inputResponse(inputs, motions, swaps) {
  const ordered = [...swaps].sort((a, b) => a - b);
  const moved = [],
    swapped = [];
  let m = 0,
    s = 0;
  for (const [i, start] of inputs.entries()) {
    const end = inputs[i + 1] ?? Infinity;
    while (motions[m] < start) m++;
    const move = motions[m];
    if (move == null || move >= end) continue;
    moved.push(move - start);
    while (ordered[s] < move) s++;
    if (ordered[s] < end) swapped.push(ordered[s] - start);
  }
  const summary = (times) => {
    times.sort((a, b) => a - b);
    const percentile = (p) =>
      times.length ? Math.round(times[Math.ceil(times.length * p) - 1] * 10) / 10 : null;
    return {
      samples: times.length,
      missing: inputs.length - times.length,
      p95Ms: percentile(0.95),
      worstMs: percentile(1),
      over50: times.filter((t) => t > 50).length,
    };
  };
  return { motion: summary(moved), swapAfterMotion: summary(swapped) };
}

// The page and the poster workers have separate HTTP cache policies.
// Count only image transfers. Never log request URLs or headers.
export async function bypassArtworkCache(cdp, measure) {
  const sessions = new Set([undefined]);
  const pending = [];
  const stats = { responses: 0, cached: 0, bytes: 0 };
  const images = new Set();
  const key = (session, id) => (session ?? "") + ":" + id;
  cdp.on("Network.responseReceived", ({ requestId, response }, session) => {
    if (!sessions.has(session) || !response.mimeType.startsWith("image/")) return;
    images.add(key(session, requestId));
    stats.responses++;
    if (response.fromDiskCache || response.fromServiceWorker) stats.cached++;
  });
  cdp.on("Network.loadingFinished", ({ requestId, encodedDataLength }, session) => {
    if (images.delete(key(session, requestId))) stats.bytes += encodedDataLength;
  });
  const configure = async (session, disabled) => {
    if (disabled) await cdp.send("Network.enable", {}, session);
    await cdp.send("Network.setCacheDisabled", { cacheDisabled: disabled }, session);
    if (!disabled) await cdp.send("Network.disable", {}, session);
  };
  let closing = false;
  cdp.on("Target.attachedToTarget", ({ sessionId, targetInfo }) => {
    if (closing || targetInfo.type !== "worker") return;
    sessions.add(sessionId);
    // Old workers can disappear when the incoming page changes GL roots.
    pending.push(configure(sessionId, true).catch(() => sessions.delete(sessionId)));
  });
  cdp.on("Target.detachedFromTarget", ({ sessionId }) => sessions.delete(sessionId));
  const attach = (autoAttach) =>
    cdp.send("Target.setAutoAttach", { autoAttach, waitForDebuggerOnStart: false, flatten: true });
  try {
    await configure(undefined, true);
    await attach(true);
    await Promise.all(pending);
    return await measure(stats);
  } finally {
    closing = true;
    await Promise.all(pending);
    await Promise.allSettled(Array.from(sessions, (session) => configure(session, false)));
    await attach(false);
  }
}

export function navigationPlan(route, local = false, cold) {
  if (route === "cadence") {
    if (local || cold !== undefined) throw new Error("Run cadence without --local or --cold");
    return { directions: ["idle", "canvas"], interval: 4500 };
  }
  if (route === "tabs" || route === "suggestions") {
    if (cold || local) throw new Error("Run tabs without --cold or --local on a visible Home page");
    const tab = route === "tabs" ? "anime" : "search";
    return { interval: 4450, directions: [tab, "home", tab, "home", tab, "home"] };
  }
  const wheel = route === "wheel";
  const across = route === "horizontal";
  const episodes = route === "episodes";
  if (cold !== undefined && (!["movies", "shows"].includes(cold) || wheel || episodes))
    throw new Error("Use --cold=movies or --cold=shows with catalog arrow navigation");
  if (local && (wheel || episodes))
    throw new Error("Wheel and episode tests require browser input");
  if (episodes) {
    return {
      interval: 450,
      directions: [
        ...Array(4).fill("ArrowRight"),
        ...Array(4).fill("ArrowLeft"),
        "ArrowDown",
        "ArrowRight",
        "ArrowRight",
        ...Array(4).fill("ArrowDown"),
        ...Array(5).fill("ArrowUp"),
      ],
    };
  }
  // Turn while the next shelf is still loading, then reverse across
  // those same rows to exercise the retained textures as well.
  if (route === "mixed") {
    return {
      interval: 320,
      directions: [
        ...Array(4).fill(["ArrowDown", "ArrowDown", "ArrowRight"]).flat(),
        ...Array(4).fill(["ArrowLeft", "ArrowUp", "ArrowUp"]).flat(),
      ],
    };
  }
  if (!["horizontal", "vertical", "deep", "wheel"].includes(route))
    throw new Error(
      "Choose horizontal, vertical, deep, mixed, episodes, wheel, tabs, suggestions or cadence",
    );
  const count = wheel || across ? 32 : 24;
  const interval = wheel ? 150 : across ? 280 : 320;
  const directions = Array.from({ length: count }, (_, i) => {
    const forward = route === "deep" || wheel ? i < count / 2 : i % 8 < 4;
    return across ? (forward ? "ArrowRight" : "ArrowLeft") : forward ? "ArrowDown" : "ArrowUp";
  });
  return { interval, directions };
}

// Home can keep its active CSS class and geometry while another catalog
// owns the screen. Both the size check and the scroll listener need the latter.
export const wheelPage = ".harbor-layer-active:not([data-layer-inactive]) main[data-catalog-page]";

// A visit includes the click handler, first paint and subsequent background
// work. A ready marker only tells us when the requested scene was observed.
export function tabReport(visits, frames, swaps) {
  const ordered = [...swaps].sort((a, b) => a - b);
  return visits.map(
    ({ tab, start, selected, mounted, firstTexture, stripReady, ready, heroReady, end }) => {
      const elapsed = (time) => (time == null ? null : Math.round(time - start));
      const nextSwap = (time) =>
        time == null ? null : elapsed(ordered.find((t) => t >= time && t < end));
      return {
        tab,
        selectedMs: elapsed(selected),
        selectedSwapMs: nextSwap(selected),
        mountedMs: elapsed(mounted),
        mountedSwapMs: nextSwap(mounted),
        firstTextureMs: elapsed(firstTexture),
        firstTextureSwapMs: nextSwap(firstTexture),
        ...(stripReady !== undefined && { stripReadyMs: elapsed(stripReady) }),
        readyMs: elapsed(ready),
        nextSwapMs: nextSwap(ready),
        ...(heroReady !== undefined && {
          heroReadyMs: elapsed(heroReady),
          heroNextSwapMs: nextSwap(heroReady),
        }),
        animation: frameStats(frames, start, end),
        swaps: frameStats(ordered, start, end),
      };
    },
  );
}

// An idle rAF can run at 60 Hz even while the compositor accepts only 48
// updates per second. Change a small texture without driving any Harbor UI.
export async function measureCadence(samples, phases, interval, page = document, clock = window) {
  if (page.hidden || Array.from(page.querySelectorAll("video")).some((v) => !v.paused))
    throw new Error("Run cadence on a visible, resting screen");
  const canvas = page.createElement("canvas");
  canvas.width = canvas.height = 96;
  canvas.style.cssText = "position:fixed;top:0;left:0;z-index:2147483647;pointer-events:none";
  canvas.setAttribute("aria-hidden", "true");
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Canvas unavailable");
  const visits = [];
  let frame;
  try {
    for (const tab of phases) {
      const paint = tab === "canvas";
      const start = samples.now();
      if (paint) page.body.append(canvas);
      function tick(t) {
        samples.frame();
        if (paint) {
          ctx.fillStyle = "#101218";
          ctx.fillRect(0, 0, 96, 96);
          ctx.fillStyle = "#667080";
          ctx.fillRect(Math.floor(t / 10) % 96, 0, 1, 96);
        }
        frame = clock.requestAnimationFrame(tick);
      }
      frame = clock.requestAnimationFrame(tick);
      await new Promise((resolve) => clock.setTimeout(resolve, interval));
      clock.cancelAnimationFrame(frame);
      frame = undefined;
      if (page.hidden) throw new Error("Page hidden during measurement");
      visits.push({ tab, start, end: samples.now() });
    }
    return { visits, frames: samples.finish().frames };
  } finally {
    if (frame !== undefined) clock.cancelAnimationFrame(frame);
    canvas.remove();
  }
}

export function cadenceReport({ visits, frames }, swaps) {
  return visits.map(({ tab: phase, start, end }) => ({
    phase,
    animation: frameStats(frames, start, end),
    swaps: frameStats(swaps, start, end),
    // The first canvas allocation can stall on its own. Keep it in the
    // full measurement and report the sustained cadence alongside it.
    ...(phase === "canvas" && {
      afterFirstSecond: {
        animation: frameStats(frames, start + 1000, end),
        swaps: frameStats(swaps, start + 1000, end),
      },
    }),
  }));
}

// Runs in the TV page. Only activate the catalog tabs, never a focused
// card. Don't include titles, artwork URLs or account data in the report.
export async function visitTabs(samples, tabs, interval, page = document, clock = window) {
  const picture = !!page.querySelector("[data-scene-home=picture]");
  if (!picture && tabs.includes("search")) throw new Error("Start on Big Picture Home");
  const visits = [];
  const scene = (tab) => {
    const catalog = tab === "search" ? "grid" : tab;
    const selector = picture
      ? tab === "home"
        ? "[data-scene-home=picture]:not([data-scene-catalog])"
        : '[data-scene-home=picture][data-scene-catalog="' + catalog + '"]'
      : '[data-scene-catalog="standard-' + tab + '"]';
    for (const target of page.querySelectorAll(selector)) {
      if (!target.closest("[hidden],[inert],[data-layer-inactive]")) return target;
    }
  };
  if (!scene("home")?.hasAttribute("data-scene-ready")) throw new Error("Start on Home");
  for (const tab of tabs) {
    const nav = picture ? "data-bp-tab" : "data-harbor-nav";
    const button = page.querySelector("button[" + nav + '="' + tab + '"]');
    if (
      !button ||
      button.disabled ||
      page.hidden ||
      button.closest("[inert],[hidden],[data-layer-inactive]") ||
      page.querySelector("[data-bp-dialog],[role=dialog]:not([hidden]):not([inert])")
    )
      throw new Error("Unable to switch catalog");
    const start = samples.now();
    // Standard Anime has an independent strip in the hero. Its catalog
    // can finish offscreen while Top Picks is still waiting for artwork.
    let heroReady = !picture && tab === "anime" ? null : undefined;
    let stripReady = heroReady;
    let selected = null,
      mounted = null,
      firstTexture = null,
      ready = null,
      frame;
    function tick() {
      samples.frame();
      if (
        selected === null &&
        (picture
          ? button.hasAttribute("data-bp-tab-on")
          : button.getAttribute("aria-current") === "page")
      )
        selected = samples.now();
      if (ready === null) {
        const target = scene(tab);
        if (target) {
          if (mounted === null) mounted = samples.now();
          if (firstTexture === null && Number(target.dataset.sceneTextures) > 0)
            firstTexture = samples.now();
          if (target.hasAttribute("data-scene-ready")) ready = samples.now();
        } else if (stripReady === null) {
          // Retry controls can split Anime into individual WebGL strips.
          // A working strip does not imply the whole catalog is ready.
          for (const strip of page.querySelectorAll(
            '[data-scene-catalog="standard-feed"][data-scene-scope^="anime:"][data-scene-ready]',
          )) {
            if (strip.closest("[hidden],[inert],[data-layer-inactive],[data-anime-hero-picks]"))
              continue;
            stripReady = samples.now();
            break;
          }
        }
      }
      if (heroReady === null) {
        const picks = page.querySelector(
          ".harbor-layer-active:not([data-layer-inactive]) [data-anime-hero-picks] [data-scene-ready]",
        );
        if (picks && !picks.closest("[hidden],[inert],[data-layer-inactive]"))
          heroReady = samples.now();
      }
      frame = clock.requestAnimationFrame(tick);
    }
    frame = clock.requestAnimationFrame(tick);
    try {
      button.click();
      await new Promise((resolve) =>
        clock.setTimeout(resolve, Math.max(0, interval - (samples.now() - start))),
      );
    } finally {
      clock.cancelAnimationFrame(frame);
    }
    visits.push({
      tab,
      start,
      selected,
      mounted,
      firstTexture,
      stripReady,
      ready,
      heroReady,
      end: samples.now(),
    });
  }
  return { picture, visits, frames: samples.finish().frames };
}

// --cold=movies or --cold=shows starts on Big Picture Home. The TV's
// persisted catalog, user preferences and resident GL textures stay intact.
async function run(route, local, cold) {
  const wheel = route === "wheel";
  const episodes = route === "episodes";
  const { directions, interval } = navigationPlan(route, local, cold);
  const base = new URL(process.env.HARBOR_TV_CDP || "http://127.0.0.1:9998");
  const targets = await (
    await fetch(new URL("/json", base), { signal: AbortSignal.timeout(5000) })
  ).json();
  const target = targets.find((t) => t.type === "page" && t.url.includes("/app.harbor.tv/"));
  if (!target) throw new Error("Open Harbor on the TV first");
  const socket = new URL(target.webSocketDebuggerUrl);
  socket.host = base.host;
  const cdp = await Cdp.connect({ ...target, webSocketDebuggerUrl: socket.href });
  const evaluate = async (expression) => {
    const { result, exceptionDetails } = await cdp.send("Runtime.evaluate", {
      expression,
      returnByValue: true,
      awaitPromise: true,
    });
    if (exceptionDetails) throw new Error("Unable to inspect the active screen");
    return result.value;
  };
  const events = {
    harborClock: [],
    "SkiaRenderer::SwapBuffers": [],
  };
  const done = new Promise((resolve) => cdp.on("Tracing.tracingComplete", resolve));
  cdp.on("Tracing.dataCollected", ({ value }) => {
    for (const { name, ts } of value) if (Object.hasOwn(events, name)) events[name].push(ts / 1000);
  });
  let maxRoundTrip = 0;
  const measure = async (network) => {
    if (route === "tabs" || route === "suggestions" || route === "cadence") {
      const probe = route === "cadence" ? measureCadence : visitTabs;
      await cdp.send("Tracing.start", {
        categories: "-*,viz,blink.user_timing",
        transferMode: "ReportEvents",
      });
      let run;
      try {
        run = await evaluate(
          `(${probe})((${motionClock})(performance),${JSON.stringify(directions)},${interval})`,
        );
      } finally {
        await cdp.send("Tracing.end");
      }
      await done;
      if (events.harborClock.length !== 1) throw new Error("Lost benchmark clock");
      const swaps = events["SkiaRenderer::SwapBuffers"].map((t) => t - events.harborClock[0]);
      if (route === "cadence") {
        const phases = cadenceReport(run, swaps);
        console.log(JSON.stringify({ route, phases }, null, 2));
        return;
      }
      const visits = tabReport(run.visits, run.frames, swaps);
      console.log(JSON.stringify({ route, picture: run.picture, visits }, null, 2));
      return;
    }
    let readyMs;
    if (cold) {
      const start = performance.now();
      const opened = await evaluate(`(()=>{
        const button=document.querySelector('[data-bp-tab="${cold}"]');
        if (!button || document.hidden || document.querySelector('[data-bp-dialog]') ||
          !document.querySelector('[data-scene-home=picture][data-scene-ready]:not([data-scene-catalog])')) return false;
        button.click();
        return true;
      })()`);
      if (!opened) throw new Error("Start a cold run on Big Picture Home");
      while (
        !(await evaluate(
          `document.activeElement?.matches('[data-scene-home=picture][data-scene-ready][data-scene-catalog="${cold}"]')`,
        ))
      ) {
        if (performance.now() - start > 15000)
          throw new Error("No focused catalog after tab change");
        await sleep(50);
      }
      readyMs = Math.round(performance.now() - start);
    }
    const selector = wheel
      ? wheelPage
      : episodes
        ? "[data-bp-detail-scroll] [data-bp-action-primary]"
        : "[data-scene-home=picture][data-scene-ready]";
    const size = await evaluate(`(()=>{
      const el=${wheel ? `document.querySelector('${wheelPage}')` : "document.activeElement"};
      if(!el || !el.offsetHeight || document.hidden || document.querySelector('[data-bp-dialog]') ||
        !el.matches("${selector}"))return null;
      return [innerWidth,innerHeight]
    })()`);
    if (!size)
      throw new Error(
        episodes
          ? "Open a Big Picture show and focus the primary Play or Resume button"
          : "Start on a visible Standard catalog for wheel or focus a Big Picture shelf for arrows",
      );
    let samples;
    await cdp.send("Tracing.start", {
      categories: "-*,viz,blink.user_timing",
      transferMode: "ReportEvents",
    });
    try {
      await evaluate(`(()=>{
        window.__stopHarborBench?.();
        const samples=(${motionClock})(performance);
        const {input,move}=samples;
        const type="${wheel ? "wheel" : "keydown"}";
        window.addEventListener(type,input,{capture:true,passive:true});
        const observer=new MutationObserver(move);
        const page=document.querySelector('${episodes ? "[data-bp-detail-scroll]" : wheelPage}');
        if(${wheel}) page.addEventListener("scroll",move);
        else if(${episodes}){
          page.addEventListener("focusin",move);
          observer.observe(page,{subtree:true,attributeFilter:["data-scene-position"]});
          window.__harborBenchPage=page;
        }
        else observer.observe(document.activeElement,{attributeFilter:["data-scene-position"]});
        let id;
        function frame(){samples.frame(); id=requestAnimationFrame(frame)}
        frame();
        const timeout=setTimeout(()=>window.__stopHarborBench?.(),45000);
        window.__stopHarborBench=()=>{
          clearTimeout(timeout);
          window.removeEventListener(type,input,true);
          cancelAnimationFrame(id); observer.disconnect();page?.removeEventListener("scroll",move);
          page?.removeEventListener("focusin",move);
          delete window.__harborBenchPage;
          delete window.__stopHarborBench;
          return samples.finish();
        }
      })()`);
      if (local) {
        await evaluate(`(async()=>{
          const shelf=document.activeElement;
          for(const key of ${JSON.stringify(directions)}) {
            if(!window.__stopHarborBench || document.hidden || shelf!==document.activeElement || !shelf.isConnected) break;
            const start=performance.now();
            for(const type of ["keydown","keyup"]) shelf.dispatchEvent(new KeyboardEvent(type,{key,code:key,bubbles:true,cancelable:true}));
            await new Promise(resolve=>setTimeout(resolve,Math.max(0,${interval}-(performance.now()-start))));
          }
        })()`);
      } else
        for (const key of directions) {
          if (
            episodes &&
            !(await evaluate(
              "!document.hidden && !document.querySelector('[data-bp-dialog]') && window.__harborBenchPage?.contains(document.activeElement)",
            ))
          )
            throw new Error("Focus left the show page during the test");
          const sent = performance.now();
          if (wheel)
            await cdp.send("Input.dispatchMouseEvent", {
              type: "mouseWheel",
              x: size[0] * 0.55,
              y: size[1] * 0.7,
              deltaX: 0,
              deltaY: key === "ArrowDown" ? 130 : -130,
            });
          else {
            for (const type of ["keyDown", "keyUp"])
              await cdp.send("Input.dispatchKeyEvent", { type, key, code: key });
          }
          const roundTrip = performance.now() - sent;
          maxRoundTrip = Math.max(maxRoundTrip, roundTrip);
          // Account for the debug connection without sending a burst
          // after a slow command. Report actual on-device gaps separately.
          await sleep(Math.max(0, interval - roundTrip));
        }
      await sleep(400);
    } finally {
      try {
        samples = await evaluate("window.__stopHarborBench?.()");
      } finally {
        await cdp.send("Tracing.end");
      }
    }
    await done;
    if (!samples || events.harborClock.length !== 1) throw new Error("Lost motion clock");
    const { frames, motion: marks, input } = samples;
    const swaps = events["SkiaRenderer::SwapBuffers"].map((t) => t - events.harborClock[0]);
    const report = (frames) => frameStats(frames, marks[0], marks.at(-1));
    console.log(
      JSON.stringify(
        {
          route,
          cold,
          readyMs,
          network,
          inputs: directions.length,
          intervalMs: interval,
          inputSource: local ? "page" : "browser",
          maxRoundTripMs: local ? null : Math.round(maxRoundTrip),
          received: input.length,
          maxInputGapMs:
            input.length > 1
              ? Math.round(Math.max(...input.slice(1).map((t, i) => t - input[i])))
              : null,
          motionEvents: marks.length,
          response: inputResponse(input, marks, swaps),
          animation: report(frames),
          swaps: report(swaps),
        },
        null,
        2,
      ),
    );
  };
  try {
    if (cold) await bypassArtworkCache(cdp, measure);
    else await measure();
  } finally {
    cdp.close();
  }
}

if (process.argv[1]?.endsWith("benchmark-webos.mjs")) {
  const timer = setTimeout(() => {
    console.error("TV measurement timed out");
    process.exit(1);
  }, 60000);
  try {
    await run(
      process.argv[2],
      process.argv.includes("--local"),
      process.argv.find((arg) => arg.startsWith("--cold="))?.slice(7),
    );
  } finally {
    clearTimeout(timer);
  }
}
