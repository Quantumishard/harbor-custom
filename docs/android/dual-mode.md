# Android builds

The phone and dual-mode TV builds share the Android backend, native player and Android application ID. Install them on separate test devices. The standalone Big Picture build still uses `index-tv.html`. Keep that entry out of the other two bundles because loading a shared lazy chunk can otherwise execute a second application entry.

Run `pnpm android:phone:build --debug` for phones or `pnpm android:tv:build --debug` for the dual-mode TV APK. Both default to ARM64. Use `--target x86_64` for an emulator. The TV default is Big Picture. Leave Big Picture from the menu to use Standard. Choose the startup preference in the Big Picture settings.

## Discord

Phone and TV use [discord_social_rpc](https://crates.io/crates/discord_social_rpc) with Harbor's rustls stack. No Social SDK download or client secret is required. New links request `openid sdk.social_layer_presence`, the smallest set Discord documents for presence, using the public client and PKCE. A browser must be available to handle sign-in. Register `discord-1560796168663859263:/authorize/callback`. The refresh token is encrypted with Android Keystore. Existing authorizations retain their original grants until revoked in Discord and linked again. A failed link shows the step that failed (approval, sign-in, storage or gateway; `gateway -1` means Discord rejected the token, `-2` that it could not be reached). Test linking with a live account before release.

## Remote

Enable sharing on the host in Settings → Remotes. On the phone choose More → Remote and scan the phone remote QR code or paste the LAN link. This session uses the existing authenticated WebSocket protocol on port 11471. The phone keeps the target in memory until you disconnect, change profiles or close the app. Back returns to browsing. Play sends the title and episode to the paired host, which resolves its own streams. Local files and downloads stay on the phone. Test on trusted Wi-Fi. Pairing uses unencrypted WebSockets on the local network, so `scripts/android-phone-project.mjs` permits cleartext traffic in release builds too. Test pairing on a release APK, since debug builds always permit it.

## On-device media

Put Python 3, CMake and Ninja on PATH and set NDK_HOME. The development and build scripts stage the selected ABI of [FFmpeg and FFprobe](https://github.com/rhythmcache/ffmpeg-android/releases/tag/build-264) after checking the archive SHA-256. Keep the corresponding GPL sources and build instructions with release distributions. To stage a cached archive, use `python scripts/prepare-android-tools.py arm64-v8a <archive.zip>`. The Windows build uses a temporary Cargo path override for whisper-rs-sys 0.13.1. It corrects the host check for cross-compilation without changing the registry.

Run `python scripts/verify-apk.py <apk> --media --abi arm64-v8a` and `apksigner verify --verbose <apk>`. The native tools need extraction enabled in the APK. Check that a recording can be played outside Harbor, a seek shows a new preview, and both transcription engines can download and remove a model. Check temperature and frame drops while casting with conversion enabled. Song identification samples the network stream and sends audio to the selected recognition provider on request.

Under Remotes, enable Run in the background and allow notifications. Check hosting and recording separately, then together. Stop one and verify the other continues. Disable background operation and verify the ongoing notification disappears. Sports and live TV reminders use inexact Android alarms. They are rescheduled when Harbor opens. Webhooks to external services still depend on the app being active.

## Android releases

A `v*` tag builds, signs and attaches `Harbor-1.2.3-phone-arm64.apk` and `Harbor-1.2.3-tv-arm64.apk` to the GitHub release (`android` job in `tauri-build.yml`). Tags such as `v1.2.3` and `v1.2.3-beta` both reach installed apps. Signing uses the `ANDROID_KEYSTORE_BASE64` and `ANDROID_KEYSTORE_PASSWORD` secrets, which a maintainer creates once with `scripts/android-release-key.ps1`. Keep that key: Android refuses an update signed with another one. Use `x86_64` for emulator builds or `universal` for an APK containing all supported ABIs. The APK needs the installed signing certificate and a higher Android version code. Harbor checks the release asset SHA-256, package name, certificate and version before invoking Android’s installer. A debug install normally needs a build signed with the same debug key. Do not ship a debug APK as a release.
