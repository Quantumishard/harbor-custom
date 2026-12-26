#!/usr/bin/env bash
# Usage: android-sign.sh <build-tools dir> <apk>... aligns and signs each APK in place with the release key.
# Reads ANDROID_KEYSTORE_BASE64 and ANDROID_KEYSTORE_PASSWORD, created by scripts/android-release-key.ps1.
set -euo pipefail
tools=$1
shift
: "${ANDROID_KEYSTORE_BASE64:?}" "${ANDROID_KEYSTORE_PASSWORD:?}"
export ANDROID_KEYSTORE_PASSWORD
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT
(umask 077 && base64 --decode <<< "$ANDROID_KEYSTORE_BASE64" > "$work/release.keystore")
for apk in "$@"; do
  "$tools/zipalign" -f -p 4 "$apk" "$work/aligned.apk"
  "$tools/apksigner" sign --ks "$work/release.keystore" --ks-key-alias harbor \
    --ks-pass env:ANDROID_KEYSTORE_PASSWORD --v4-signing-enabled false --out "$apk" "$work/aligned.apk"
  certificate=$("$tools/apksigner" verify --print-certs "$apk")
  if grep -q 'CN=Android Debug' <<< "$certificate"; then
    echo "$apk is signed with a debug key" >&2
    exit 1
  fi
  echo "$(basename "$apk"): $(grep -m1 'SHA-256' <<< "$certificate")"
done
