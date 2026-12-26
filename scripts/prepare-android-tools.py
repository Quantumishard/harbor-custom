"""Stage pinned Android media tools from rhythmcache/ffmpeg-android build-264.

The archives contain static GPL builds. Keep the corresponding source and
build instructions with release distributions. Only extract the two programs.
"""
import hashlib
import io
import os
from pathlib import Path
import sys
import tarfile
import urllib.request
import zipfile

DIGESTS = {
    "arm64-v8a": "a18551c916b3cb60c41930d0affdf44763497fe318ccec9555ab93097a9c28c8",
    "x86_64": "f41fb1339c4d609e376bc99ea0982a11db5cebeb2dce2e302c60cce9dd0ffe0e",
}
BASE = "https://github.com/rhythmcache/ffmpeg-android/releases/download/build-264/"
ROOT = Path(__file__).resolve().parents[1] / "src-tauri/android-tools"


def stage(abi, archive=None):
    digest = DIGESTS[abi]
    output = ROOT / abi
    names = ("ffmpeg", "ffprobe")
    if all((output / ("libharbor_" + n + ".so")).is_file() for n in names) and (
        output / ".version"
    ).is_file() and (output / ".version").read_text() == digest:
        return
    if archive:
        data = Path(archive).read_bytes()
    else:
        with urllib.request.urlopen(BASE + f"ffmpeg-8.0-ee2eb6c-Static-android-{abi}.zip", timeout=120) as res:
            data = res.read()
    if hashlib.sha256(data).hexdigest() != digest:
        raise ValueError("Android media tools checksum mismatch")
    output.mkdir(parents=True, exist_ok=True)
    with zipfile.ZipFile(io.BytesIO(data)) as z:
        with tarfile.open(fileobj=io.BytesIO(z.read("ffmpeg.tar.xz")), mode="r:xz") as tar:
            for name in names:
                dest = output / ("libharbor_" + name + ".so")
                tmp = dest.with_suffix(".part")
                with tar.extractfile("bin/" + name) as src:
                    tmp.write_bytes(src.read())
                tmp.chmod(0o755)
                os.replace(tmp, dest)
    (output / ".version").write_text(digest)


if __name__ == "__main__":
    stage(*sys.argv[1:])
