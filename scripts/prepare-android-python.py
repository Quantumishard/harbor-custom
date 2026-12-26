"""Stage the official CPython build for Android and yt-dlp for the phone app.

Every file is pinned by SHA-256. Android only unpacks files named lib*.so, so the
standard library, its compiled modules and yt-dlp are all staged under such names.
See src-tauri/android-phone/python_launcher.c for how they are started.
"""
import hashlib
import io
import os
from pathlib import Path
import subprocess
import sys
import tarfile
import urllib.request
import zipfile

PYTHON = "3.14.11"
YTDLP = "2026.12.12"
YTDLP_DIGEST = "64dc23fcd1838b1c085d20b4e60c63add7d8847f93348f58f28dc91ddf9a07cf"
TARGETS = {
    "arm64-v8a": (
        "aarch64-linux-android",
        "7d4ee7897a964d7045a4f0938d19491583a5e747165d69ad25dfa038189e8ab4",
    ),
    "x86_64": (
        "x86_64-linux-android",
        "01b813a6500a0408a5294883dec293ccd8aff1c8a906e4701aa097176c4b0cd0",
    ),
}
SKIPPED_FOLDERS = {
    "__phello__", "__pycache__", "_pyrepl", "curses", "dbm", "ensurepip", "idlelib", "lib-dynload",
    "pydoc_data", "site-packages", "sqlite3", "test", "tkinter", "turtledemo", "unittest", "venv",
}
SKIPPED_MODULES = ("_test", "_xx", "xx", "_ctypes_test", "_sqlite3", "_remote_debugging", "_lsprof")
SOURCE = Path(__file__).resolve().parents[1] / "src-tauri"
ROOT = SOURCE / "android-python"


def fetch(url, digest, local=None):
    if local:
        data = Path(local).read_bytes()
    else:
        with urllib.request.urlopen(url, timeout=120) as response:
            data = response.read()
    if hashlib.sha256(data).hexdigest() != digest:
        raise ValueError("Checksum mismatch for " + url)
    return data


def write(path, data):
    part = path.with_suffix(".part")
    part.write_bytes(data)
    part.chmod(0o755)
    os.replace(part, path)


def standard_library(files):
    out = io.BytesIO()
    # Stored, not compressed: Python loads its first modules before zlib is available.
    with zipfile.ZipFile(out, "w", zipfile.ZIP_STORED) as archive:
        for name, data in sorted(files.items()):
            archive.writestr(zipfile.ZipInfo(name), data)
    return out.getvalue()


def launcher(ndk, triple, headers, libraries, output):
    host = {"win32": "windows", "darwin": "darwin"}.get(sys.platform, "linux")
    clang = Path(ndk) / f"toolchains/llvm/prebuilt/{host}-x86_64/bin" / ("clang.exe" if host == "windows" else "clang")
    subprocess.run(
        [
            str(clang), f"--target={triple}26", "-O2", "-Wall", "-Werror", "-fPIE", "-pie",
            f"-I{headers}", str(SOURCE / "android-phone/python_launcher.c"), f"-L{libraries}",
            "-lpython3.14", "-Wl,-z,max-page-size=16384", "-Wl,-rpath,$ORIGIN", "-s", "-o", str(output),
        ],
        check=True,
    )


def stage(abi, ndk, python_archive=None, ytdlp=None):
    triple, digest = TARGETS[abi]
    output = ROOT / abi
    boot = (SOURCE / "android-phone/harbor_boot.py").read_bytes()
    recipe = [Path(__file__).read_bytes(), boot, (SOURCE / "android-phone/python_launcher.c").read_bytes()]
    version = hashlib.sha256(b"".join(part.replace(b"\r\n", b"\n") for part in recipe)).hexdigest()
    stamp = output / ".version"
    if stamp.is_file() and stamp.read_text() == version:
        return
    base = f"https://www.python.org/ftp/python/{PYTHON}/python-{PYTHON}-{triple}.tar.gz"
    python = fetch(base, digest, python_archive)
    release = f"https://github.com/yt-dlp/yt-dlp/releases/download/{YTDLP}/yt-dlp"
    extractor = fetch(release, YTDLP_DIGEST, ytdlp)
    build = output / ".build"
    build.mkdir(parents=True, exist_ok=True)
    for old in output.glob("*.so"):
        old.unlink()
    files = {"harbor_boot.py": boot}
    with tarfile.open(fileobj=io.BytesIO(python), mode="r:gz") as tar:
        for entry in tar:
            name = entry.name.removeprefix("./")
            if not entry.isfile():
                continue
            if name.startswith("prefix/include/python3.14/"):
                header = build / name.removeprefix("prefix/include/python3.14/")
                header.parent.mkdir(parents=True, exist_ok=True)
                header.write_bytes(tar.extractfile(entry).read())
            elif name in {"prefix/lib/" + lib for lib in ("libpython3.14.so", "libcrypto_python.so", "libssl_python.so")}:
                write(output / Path(name).name, tar.extractfile(entry).read())
            elif name.startswith("prefix/lib/python3.14/lib-dynload/"):
                module = Path(name).name.split(".")[0]
                if not module.startswith(SKIPPED_MODULES):
                    write(output / f"libharbor_py_{module}.so", tar.extractfile(entry).read())
            elif name.startswith("prefix/lib/python3.14/"):
                relative = name.removeprefix("prefix/lib/python3.14/")
                folder = relative.split("/")[0]
                if folder in SKIPPED_FOLDERS or folder.startswith("config-") or "__pycache__" in relative:
                    continue
                if relative.endswith(".py") or relative == "LICENSE.txt":
                    files[relative] = tar.extractfile(entry).read()
    write(output / "libharbor_pystdlib.so", standard_library(files))
    write(output / "libharbor_ytdlp.so", extractor)
    launcher(ndk, triple, build, output, output / "libharbor_python.so")
    for path in sorted(build.rglob("*"), reverse=True):
        path.rmdir() if path.is_dir() else path.unlink()
    build.rmdir()
    stamp.write_text(version)


if __name__ == "__main__":
    stage(sys.argv[1], os.environ["NDK_HOME"], *sys.argv[2:])
