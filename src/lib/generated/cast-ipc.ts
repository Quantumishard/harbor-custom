// Generated from src-tauri/src/cast.rs; do not edit. Regenerate: HARBOR_WRITE_BINDINGS=1 cargo test export_bindings

export type CastLoadArgs = { host: string, port: number, url: string, title?: string | null, poster?: string | null, contentType?: string | null, startTimeSec?: number | null, kind?: "chromecast" | "dlna" | "roku" | "airplay", controlUrl?: string | null, headers?: { [key in string]: string } | null, transcode?: boolean | null, profile?: TranscodeProfile | null, subtitle?: CastSub | null, subStyle?: CastSubStyle | null, audioOnly?: boolean | null, audioTrackOrdinal?: number | null, audioStartPaused?: boolean | null, options?: CastOptions | null, deviceId?: string | null, sourceWidth?: number | null, sourceHeight?: number | null, };

export type CastOptions = { quality: "720p" | "1080p" | "1080p-hq" | "4k" | "original", forceConversion: boolean, hevcNative: boolean, hardwareDecoding: boolean, hardwareEncoding: boolean, fastSeek: boolean, tonemap: "auto" | "on" | "off", deinterlace: "none" | "auto" | "always", aspect: "default" | "16:9" | "4:3" | "21:9" | "fill", streamFormat: "auto" | "ts" | "hls", audioMode: "stereo" | "surround" | "original", volumeBoost: number, nightMode: boolean, dialogueBoost: boolean, audioDelayMs: number, subDelayMs: number, subEncoding: string, };

export type CastSub = { kind: "external" | "embedded", url?: string, src_index?: number, format?: "srt" | "ass" | "ssa" | "vtt", off: boolean, };

export type CastSubStyle = { font_size: number, font_color: string, border_color: string, border_size: number, margin_y: number, align_x: "left" | "center" | "right", background?: boolean, };

export type TranscodeProfile = { fragmented_mp4?: boolean, max_height?: number, force_h264?: boolean, force_aac?: boolean, force_stereo?: boolean, max_video_kbps?: number, };
