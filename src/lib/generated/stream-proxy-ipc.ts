// Generated from src-tauri/src/stream_proxy.rs; do not edit. Regenerate: HARBOR_WRITE_BINDINGS=1 cargo test export_bindings

export type RegisterArgs = { url: string, audioUrl?: string, headers?: { [key in string]: string }, transcode?: boolean, prebufferBytes?: number, profile?: TranscodeProfile, targetHost?: string, burnSubPath?: string, burnSubStyle?: string, };

export type RegisterResult = { session_id: string, url: string, };

export type TranscodeProfile = { fragmented_mp4?: boolean, max_height?: number, force_h264?: boolean, force_aac?: boolean, force_stereo?: boolean, max_video_kbps?: number, };
