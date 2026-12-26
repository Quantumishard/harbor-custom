"""Repeatable mobile browser smoke benchmark; install pinned Playwright separately."""
import argparse
import json
from pathlib import Path
import statistics
from urllib.parse import urlparse


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--url", default="http://127.0.0.1:1426/?mobile-preview=1")
    parser.add_argument("--browser", help="Optional Chromium executable")
    parser.add_argument("--runs", type=int, default=3)
    parser.add_argument("--duration", type=int, default=3000)
    parser.add_argument("--max-p95-ms", type=float, help="Optional calibrated frame interval budget")
    parser.add_argument("--output", default="benchmark-results/mobile-browser.json")
    args = parser.parse_args()
    if args.runs < 3 or args.duration < 1000:
        parser.error("Use at least three runs and 1000 ms per run")
    if urlparse(args.url).hostname not in {"localhost", "127.0.0.1", "::1"}:
        parser.error("Use a local isolated preview server")
    from playwright.sync_api import sync_playwright
    records = []
    errors = []
    with sync_playwright() as playwright:
        browser = playwright.chromium.launch(headless=True, executable_path=args.browser)
        page = browser.new_page(viewport={"width": 390, "height": 844}, is_mobile=True, has_touch=True)
        page.on("pageerror", lambda error: errors.append(str(error)))
        page.goto(args.url, wait_until="domcontentloaded", timeout=60000)
        dock = page.locator(".mobile-desktop-dock")
        dock.wait_for(timeout=60000)
        page.get_by_role("button", name="Watch", exact=True).wait_for()
        page.wait_for_timeout(2000)
        page.add_style_tag(content=".mobile-desktop-tabs[data-bench-control] :is(.mobile-desktop-dock,.mobile-desktop-search-button){backdrop-filter:none!important;-webkit-backdrop-filter:none!important}")
        for width in (320, 390, 430):
            page.set_viewport_size({"width": width, "height": 844})
            for name in ("Manga", "Books", "Music", "You", "Watch"):
                dock.get_by_role("button", name=name, exact=True).tap(timeout=10000)
                dock.locator(f'button[aria-current=page][aria-label="{name}"]').wait_for(timeout=5000)
            if page.evaluate("document.documentElement.scrollWidth > innerWidth"):
                raise RuntimeError(f"Horizontal overflow at {width}px")
        page.set_viewport_size({"width": 390, "height": 844})
        page.get_by_role("button", name="Search", exact=True).tap()
        page.get_by_placeholder("Search Harbor").wait_for()
        page.goto(args.url, wait_until="domcontentloaded", timeout=60000)
        dock.wait_for(timeout=60000)
        page.add_style_tag(content=".mobile-desktop-tabs[data-bench-control] :is(.mobile-desktop-dock,.mobile-desktop-search-button){backdrop-filter:none!important;-webkit-backdrop-filter:none!important}")
        page.wait_for_timeout(2500)
        script = """async ({control,kind,duration})=>{
          const nav=document.querySelector('.mobile-desktop-tabs');
          nav.toggleAttribute('data-bench-control',control);
          const tabs=[...nav.querySelectorAll('.mobile-desktop-tab > span')];
          const sc=[...document.querySelectorAll('[data-mobile-chrome] *')].find(e=>e.scrollHeight>e.clientHeight+300 && ['auto','scroll'].includes(getComputedStyle(e).overflowY));
          if(tabs.length<5 || (kind==='scroll' && !sc))throw Error('Missing benchmark target');
          const original=tabs.map(tab=>tab.style.backgroundColor);
          if(sc)sc.scrollTop=0;
          await new Promise(r=>setTimeout(r,400));
          const frames=[];let previous,start,step=-1;
          await new Promise(resolve=>{function tick(t){if(start===undefined)start=t;const elapsed=t-start;if(previous!==undefined)frames.push(t-previous);previous=t;
            if(kind==='scroll')sc.scrollTop=(1-Math.cos(elapsed/duration*Math.PI*2))*Math.min(850,sc.scrollHeight-sc.clientHeight)/2;
            else {const next=Math.floor(elapsed/400);if(next!==step){step=next;tabs.forEach((tab,i)=>tab.style.backgroundColor=i===[0,4,1,3,2][next%5]?'var(--color-accent-soft)':'transparent')}}
            if(elapsed<duration)requestAnimationFrame(tick);else resolve()}requestAnimationFrame(tick)});
          tabs.forEach((tab,i)=>tab.style.backgroundColor=original[i]);if(sc)sc.scrollTop=0;
          const sorted=[...frames].sort((a,b)=>a-b);if(!frames.length)throw Error('No frame samples');
          return {samples:frames.length,mean:frames.reduce((a,b)=>a+b,0)/frames.length,p95:sorted[Math.ceil(sorted.length*.95)-1],max:sorted.at(-1),over16_7:frames.filter(x=>x>16.7).length,over33_3:frames.filter(x=>x>33.3).length};
        }"""
        for kind in ("highlight", "scroll"):
            for run in range(args.runs):
                for control in ((False, True) if run % 2 == 0 else (True, False)):
                    row = page.evaluate(script, {"control": control, "kind": kind, "duration": args.duration})
                    records.append({"kind": kind, "control": control, "run": run + 1, **row})
        browser.close()
    summary = {f"{kind}-{mode}": statistics.median(r["p95"] for r in records if r["kind"] == kind and r["control"] == control) for kind in ("highlight", "scroll") for mode, control in (("glass", False), ("no-blur", True))}
    result = {"method": "requestAnimationFrame intervals; not GPU presentation or device FPS", "summary_p95_ms": summary, "runs": records, "page_error_count": len(errors)}
    output = Path(args.output)
    output.parent.mkdir(parents=True, exist_ok=True)
    output.write_text(json.dumps(result, indent=2), encoding="utf-8")
    print(json.dumps(result["summary_p95_ms"], indent=2))
    if errors or (args.max_p95_ms is not None and any(v > args.max_p95_ms for v in summary.values())):
        raise SystemExit("Browser performance gate failed (page error or calibrated budget exceeded)")


if __name__ == "__main__":
    main()
