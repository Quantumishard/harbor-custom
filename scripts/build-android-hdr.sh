#!/usr/bin/env bash
# Linux/WSL, NDK r30, Meson >= 1.11 and libmpv-android build prerequisites.
# Run before the phone build. Only the renderer is replaced in the 1.1.0 AAR.
set -eo pipefail
root=$(cd "$(dirname "$0")/.." && pwd)
work=${HARBOR_MPV_BUILD:-"$HOME/.cache/harbor-mpv-android"}
mkdir -p "$work"
cd "$work"

checkout() {
    if [[ ! -d $1/.git ]]; then
        git init -q "$1"
        git -C "$1" fetch --depth 1 "$2" "$3"
        git -C "$1" checkout --detach FETCH_HEAD
    fi
    [[ $(git -C "$1" rev-parse HEAD) == "$3" ]] || { echo "Unexpected revision in $1" >&2; exit 1; }
}

checkout jd https://github.com/jarnedemeulemeester/libmpv-android.git 85a2445098b7cba99576c2963b1417b17b4debdd
cd jd/buildscripts
source include/depinfo.sh
ndk="$PWD/sdk/android-sdk-linux/ndk/$v_ndk"
if [[ ! -d $ndk ]]; then
    mkdir -p "$(dirname "$ndk")"
    ln -s "${NDK_HOME:?Set NDK_HOME to the Linux NDK r30 directory}" "$ndk"
fi
bin="$ndk/toolchains/llvm/prebuilt/linux-x86_64/bin"
test -x "$bin/llvm-strip"

# mpv-player/mpv#18858 and the libplacebo EGL surface callback it requires.
checkout deps/mpv https://github.com/clemenswasser/mpv.git f6f0cd4371a886f127698a158281ea3cc24b8430
checkout deps/libplacebo https://github.com/haasn/libplacebo.git 83d53bf2bdb61f3d73d19265a37b770ff2d0e7ec
git -C deps/libplacebo submodule update --init --recursive
patch="$root/scripts/android-egl-format.patch"
git -C deps/mpv apply --reverse --check "$patch" 2>/dev/null || git -C deps/mpv apply "$patch"
patch="$root/scripts/android-egl-fallback.patch"
# Keep a failed colorspace request in SDR on subsequent frames.
git -C deps/libplacebo apply --reverse --check "$patch" 2>/dev/null || git -C deps/libplacebo apply "$patch"
checkout deps/dav1d https://github.com/videolan/dav1d.git 54706fc6bc0cdecab7e9593974a4039cc038fca7
checkout deps/freetype https://github.com/freetype/freetype.git 37515cf56ba3349656049edbed89ffc6f6466f2d
checkout deps/libxml2 https://github.com/GNOME/libxml2.git 96498992efa48d52b0e8b83058bd88dbdaf153c1
bash -e include/download-deps.sh

if (( $# == 0 )); then set -- arm64 x86_64; fi
for arch in "$@"; do
    case "$arch" in
        arm64) abi=arm64-v8a; triple=aarch64 ;;
        x86_64) abi=x86_64; triple=x86_64 ;;
        *) echo "Unsupported architecture $arch" >&2; exit 1 ;;
    esac
    ./build.sh --arch "$arch" mpv
    dest="$root/src-tauri/android-mpv/$abi"
    mkdir -p "$dest"
    "$bin/${triple}-linux-android28-clang" -shared -fPIC -O2 -Wall -Werror -Wl,-z,max-page-size=16384 \
        "$root/src-tauri/android-phone/phone_hdr.c" -Wl,-z,defs -landroid -lnativewindow -o "$dest/libharbor_hdr.so"
    "$bin/llvm-strip" --strip-unneeded -o "$dest/libmpv.so" "prefix/$abi/lib/libmpv.so"
done
