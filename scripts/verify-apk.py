"""Check native ELF LOAD alignment and supported ABIs (standard library only)."""
import argparse
import os
from pathlib import Path
import shutil
import subprocess
import struct
import sys
import zipfile

# Zip files under library names. See prepare-android-python.py.
ARCHIVES = {"libharbor_pystdlib.so", "libharbor_ytdlp.so"}
SUPPORTED_ABIS = {"arm64-v8a", "armeabi-v7a", "x86", "x86_64"}
MACHINES = {"arm64-v8a": (2, 183), "armeabi-v7a": (1, 40), "x86": (1, 3), "x86_64": (2, 62)}

def load_segments(blob):
    if blob[:4] != b"\x7fELF" or blob[5] not in (1, 2):
        raise ValueError("Invalid ELF")
    order = "<" if blob[5] == 1 else ">"
    if blob[4] == 2:
        phoff = struct.unpack_from(order + "Q", blob, 32)[0]
        entsize, count = struct.unpack_from(order + "HH", blob, 54)
        fmt = order + "IIQQQQQQ"
        for i in range(count):
            kind, flags, offset, vaddr, _, _, _, align = struct.unpack_from(fmt, blob, phoff + i * entsize)
            if kind == 1:
                yield offset, vaddr, align
    elif blob[4] == 1:
        phoff = struct.unpack_from(order + "I", blob, 28)[0]
        entsize, count = struct.unpack_from(order + "HH", blob, 42)
        fmt = order + "IIIIIIII"
        for i in range(count):
            kind, offset, vaddr, _, _, _, _, align = struct.unpack_from(fmt, blob, phoff + i * entsize)
            if kind == 1:
                yield offset, vaddr, align
    else:
        raise ValueError("Unknown ELF class")

def main(path, required, zipalign, media=False):
    errors = []
    abis = set()
    libraries = {}
    with zipfile.ZipFile(path) as archive:
        for name in sorted(archive.namelist()):
            parts = name.split("/")
            if len(parts) != 3 or parts[0] != "lib" or not name.endswith(".so"):
                continue
            abi = parts[1]
            abis.add(abi)
            libraries.setdefault(parts[2], set()).add(abi)
            if parts[2] in ARCHIVES:
                continue
            page = 16384 if abi in {"arm64-v8a", "x86_64"} else 4096
            try:
                blob = archive.read(name)
                if abi not in MACHINES or len(blob) < 20:
                    raise ValueError("Unknown ABI or truncated ELF")
                order = "<" if blob[5] == 1 else ">"
                if (blob[4], struct.unpack_from(order + "H", blob, 18)[0]) != MACHINES[abi]:
                    raise ValueError("ELF class or machine does not match ABI")
                segments = list(load_segments(blob))
                if not segments or any(a < page or a & (a - 1) or (o - v) % page for o, v, a in segments):
                    errors.append(f"{name}: incompatible ELF LOAD alignment for {page}-byte pages")
                else:
                    print(f"PASS {name}: {page}-byte ELF alignment")
            except (ValueError, struct.error, IndexError) as e:
                errors.append(f"{name}: malformed ELF ({e})")
    if media:
        for name in ("harbor_lib", "mpv", "harbor_ffmpeg", "harbor_ffprobe", "moonshine", "moonshine-jni", "onnxruntime"):
            filename = f"lib{name}.so"
            if filename not in libraries:
                errors.append(f"Missing Android media library: {filename}")
    if not libraries or not required <= abis:
        errors.append(f"Missing required packaged ABIs: {sorted(required - abis)}")
    for library, supported in libraries.items():
        if not required <= supported:
            errors.append(f"{library}: missing ABI(s) {sorted(required - supported)}")
    print(f"Packaged ABIs: {', '.join(sorted(abis)) or 'none (no native libraries)'}")
    for error in errors:
        print(error, file=sys.stderr)
    if errors:
        return 1
    return subprocess.run([zipalign, "-c", "-P", "16", "4", path], check=False).returncode

def find_zipalign():
    name = "zipalign.exe" if os.name == "nt" else "zipalign"
    sdk = os.environ.get("ANDROID_HOME") or os.environ.get("ANDROID_SDK_ROOT")
    if not sdk and os.name == "nt":
        sdk = str(Path(os.environ.get("LOCALAPPDATA", "")) / "Android/Sdk")
    if sdk:
        versions = sorted(Path(sdk).glob("build-tools/*"), key=lambda p: tuple(int(v) for v in p.name.split("-")[0].split(".")) if p.name.split("-")[0].replace(".", "").isdigit() else (0,), reverse=True)
        for version in versions:
            if (version / name).is_file():
                return str(version / name)
    return shutil.which(name)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("apk")
    parser.add_argument("--media", action="store_true", help="Require the phone and dual-mode TV media libraries")
    parser.add_argument("--abi", choices=sorted(SUPPORTED_ABIS), action="append")
    parser.add_argument("--zipalign", default=find_zipalign())
    args = parser.parse_args()
    if not args.zipalign:
        sys.exit("Android SDK zipalign is required; cannot verify ZIP alignment.")
    sys.exit(main(args.apk, set(args.abi or ["arm64-v8a"]), args.zipalign, args.media))
