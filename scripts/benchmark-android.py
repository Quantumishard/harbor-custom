"""Collect Android startup, frame and memory diagnostics for an installed test APK."""
import argparse
import json
from pathlib import Path
import re
import statistics
import subprocess
import time


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--serial", required=True)
    parser.add_argument("--package", required=True)
    parser.add_argument("--activity", required=True, help="Explicit package/activity component")
    parser.add_argument("--runs", type=int, default=5)
    parser.add_argument("--seconds", type=int, default=12, help="Manual interaction capture window")
    parser.add_argument("--max-startup-ms", type=float)
    parser.add_argument("--max-jank-percent", type=float)
    parser.add_argument("--output", default="benchmark-results/android")
    args = parser.parse_args()
    if args.runs < 3 or args.seconds < 5:
        parser.error("Use at least three startup runs and a five-second interaction window")
    if not re.fullmatch(r"[A-Za-z0-9_.]+", args.package) or not re.fullmatch(r"[A-Za-z0-9_.]+/[A-Za-z0-9_.$]+", args.activity) or not args.activity.startswith(args.package + "/"):
        parser.error("Invalid package or component")
    def adb(*command):
        return subprocess.check_output(["adb", "-s", args.serial, *command], text=True, errors="replace", timeout=max(90, args.seconds + 30))
    if adb("get-state").strip() != "device" or "package:" not in adb("shell", "pm", "path", args.package):
        raise SystemExit("Target device/package unavailable")
    output = Path(args.output)
    output.mkdir(parents=True, exist_ok=True)
    times = []
    for _ in range(args.runs):
        adb("shell", "am", "force-stop", args.package)
        text = adb("shell", "am", "start", "-W", "-n", args.activity)
        match = re.search(r"^TotalTime:\s*(\d+)", text, re.M)
        if not match or "Status: ok" not in text:
            raise SystemExit("Startup timing failed")
        times.append(int(match.group(1)))
        time.sleep(1)
    adb("shell", "dumpsys", "gfxinfo", args.package, "reset")
    print(f"Interact with the app (scroll and switch navigation tabs) for {args.seconds} seconds now.", flush=True)
    # Perfetto capture is deliberately explicit and bounded; no clearing app data.
    remote = "/data/misc/perfetto-traces/harbor-gate.perfetto-trace"
    adb("shell", "perfetto", "-o", remote, "-t", f"{args.seconds}s", "sched", "freq", "idle", "am", "wm", "gfx", "view")
    adb("pull", remote, str(output / "interaction.perfetto-trace"))
    adb("shell", "rm", remote)
    frames = adb("shell", "dumpsys", "gfxinfo", args.package, "framestats")
    memory = adb("shell", "dumpsys", "meminfo", args.package)
    (output / "framestats.txt").write_text(frames, encoding="utf-8")
    (output / "meminfo.txt").write_text(memory, encoding="utf-8")
    jank = re.search(r"^Janky frames:\s*\d+\s*\(([0-9.]+)%\)", frames, re.M)
    count = re.search(r"^Total frames rendered:\s*(\d+)", frames, re.M)
    if not count or int(count.group(1)) == 0 or not jank:
        raise SystemExit("No valid interaction frame data; repeat while interacting with the app")
    result = {"startup_total_time_ms": times, "median_startup_ms": statistics.median(times), "rendered_frames": int(count.group(1)), "jank_percent": float(jank.group(1)), "note": "am start and Android gfxinfo; Perfetto trace retained for inspection; not WebView compositor FPS"}
    (output / "summary.json").write_text(json.dumps(result, indent=2), encoding="utf-8")
    print(json.dumps(result, indent=2))
    if (args.max_startup_ms is not None and result["median_startup_ms"] > args.max_startup_ms) or (args.max_jank_percent is not None and result["jank_percent"] > args.max_jank_percent):
        raise SystemExit("Android performance budget exceeded")


if __name__ == "__main__":
    main()
