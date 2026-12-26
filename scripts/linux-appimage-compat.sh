#!/usr/bin/env bash
# Makes a built AppImage run on distributions newer than the one it was built on.
# Usage: linux-appimage-compat.sh Harbor_x.y.z_arch.AppImage (rewritten in place; needs squashfs-tools)
set -euo pipefail

image="$(readlink -f "$1")"
work="$(mktemp -d "$(dirname "$image")/compat.XXXXXX")"
trap 'rm -rf "$work"' EXIT
cd "$work"

chmod +x "$image"
offset="$("$image" --appimage-offset)"
unsquashfs -quiet -no-progress -o "$offset" -d root "$image"

# The system's Mesa needs its own libwayland-client: with an older bundled one EGL cannot start and
# the window stays black. The system's /bin/sh may likewise need a newer readline.
rm -f root/usr/lib/libwayland-client.so* root/usr/lib/libreadline.so*

# The bundled libva only looks for video drivers in the build distribution's folder and cannot open
# drivers built for a newer libva, which leaves decoding to the CPU. Use the system's copy, and keep
# the bundled one, which Harbor needs to start, for systems without any.
if [ -e root/usr/lib/libva.so.2 ]; then
  mkdir -p root/usr/lib/libva-fallback
  mv root/usr/lib/libva.so.2* root/usr/lib/libva-fallback/
  cat > root/apprun-hooks/harbor-libva.sh <<'HOOK'
if ! PATH="$PATH:/usr/sbin:/sbin" ldconfig -p 2>/dev/null | grep -qE 'libva\.so\.2 \(libc6,(x86-64|AArch64)'; then
  export LD_LIBRARY_PATH="$this_dir/usr/lib/libva-fallback${LD_LIBRARY_PATH:+:$LD_LIBRARY_PATH}"
fi
HOOK
  sed -i 's|^exec "\$this_dir"/AppRun.wrapped|source "$this_dir"/apprun-hooks/"harbor-libva.sh"\n&|' root/AppRun
  grep -q harbor-libva.sh root/AppRun
fi

# Files staged under a strict umask would be unreadable for every user but the builder.
chmod -R a+rX,u+w root

head -c "$offset" "$image" > repacked
mksquashfs root root.squashfs -root-owned -noappend -comp zstd -Xcompression-level 19 -b 1M -quiet -no-progress
cat root.squashfs >> repacked
chmod 755 repacked
mv repacked "$image"
