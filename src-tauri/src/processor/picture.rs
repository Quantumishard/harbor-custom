use crate::cast_transcode::{CastPlan, FfmpegCaps, PlanSummary, VideoInfo};
use serde::Deserialize;
use std::path::Path;
#[cfg(not(windows))]
use std::path::PathBuf;

#[derive(Default, Deserialize)]
#[serde(default, rename_all = "camelCase", deny_unknown_fields)]
pub(super) struct Picture {
    pub width: u32,
    pub height: u32,
    pub hdr: bool,
    pub force_sdr: bool,
    pub boost: bool,
    pub rtx_hdr: bool,
    pub rtx_vsr: bool,
    pub allow_dolby_conversion: bool,
    pub cpu: bool,
    pub contrast: i16,
    pub saturation: i16,
    pub brightness: i16,
    pub gamma: i16,
    pub hue: i16,
    pub tone: String,
    pub shaders: Vec<String>,
}

// Only locally installed shader files may run on a processor. Never accept
// source, arbitrary local paths, filter expressions, or executable names over the wire.
pub(super) fn shader_source(root: &Path, names: &[String]) -> Result<Option<String>, String> {
    if names.is_empty() {
        return Ok(None);
    }
    if names.len() > 24 {
        return Err("shader-limit".into());
    }
    let mut result = String::new();
    for name in names {
        let (pack, file) = name.split_once('/').ok_or("shader")?;
        if !pack
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || matches!(b, b'-' | b'_'))
            || pack.is_empty()
            || !file.ends_with(".glsl")
            || file.contains(['/', '\\', ':'])
            || file.starts_with('.')
        {
            return Err("shader".into());
        }
        let directory = if pack == "anime4k" {
            root.join("anime4k")
        } else {
            root.join("shaders").join(pack)
        };
        let path = directory
            .join(file)
            .canonicalize()
            .map_err(|_| "shader-missing")?;
        if !path.starts_with(directory.canonicalize().map_err(|_| "shader")?)
            || !path.is_file()
            || path.metadata().map_err(|_| "shader")?.len() > 4 * 1024 * 1024
        {
            return Err("shader".into());
        }
        result.push_str(&std::fs::read_to_string(path).map_err(|_| "shader")?);
        result.push('\n');
        if result.len() > 16 * 1024 * 1024 {
            return Err("shader-limit".into());
        }
    }
    Ok(Some(result))
}

#[cfg(not(windows))]
pub(super) async fn full_ffmpeg(caps: &FfmpegCaps) -> Option<PathBuf> {
    if caps.libplacebo {
        return crate::transcode::locate_ffmpeg();
    }
    if cfg!(target_os = "android") {
        return None;
    }
    // An installed full FFmpeg can supply libplacebo.
    for dir in std::env::split_paths(&std::env::var_os("PATH").unwrap_or_default()) {
        let path = dir.join("ffmpeg");
        if dir.is_absolute()
            && path.is_file()
            && crate::cast_transcode::ffmpeg_ok(
                &path,
                &[
                    "-init_hw_device",
                    "vulkan",
                    "-f",
                    "lavfi",
                    "-i",
                    "color=s=320x240:d=0.12",
                    "-vf",
                    "libplacebo=w=160:h=120:format=yuv420p",
                    "-f",
                    "null",
                    "-",
                ],
            )
            .await
        {
            return Some(path);
        }
    }
    None
}

pub(super) const INPUT_LIMITS: &[&str] = &[
    "-protocol_whitelist",
    "http,tcp",
    "-format_whitelist",
    "mov,mp4,m4a,3gp,3g2,mj2,matroska,webm,mpegts,avi,flv,mpeg,asf,ogg",
];

#[cfg(not(windows))]
fn gain(x: i16) -> f32 {
    1.0 + level(x)
}
#[cfg(not(windows))]
fn level(x: i16) -> f32 {
    f32::from(x.clamp(-100, 100)) / 100.0
}

pub(super) fn plan(
    v: &VideoInfo,
    p: &Picture,
    caps: &FfmpegCaps,
    placebo: bool,
    cpu: bool,
) -> Result<CastPlan, String> {
    let dv = v.dolby_vision.is_some();
    if dv && !(p.allow_dolby_conversion && p.hdr && !p.force_sdr) {
        return Err("dolby-vision".into());
    }
    let hdr =
        p.hdr && !p.force_sdr && (dv || v.hdr || p.boost || (p.rtx_hdr && v.primaries != "bt2020"));
    if (hdr || dv || v.hdr || !p.shaders.is_empty()) && !placebo {
        return Err("libplacebo".into());
    }
    // No display target means source resolution. The encoder produces square
    // pixels, so account for anamorphic inputs before fitting the output.
    let (a, b) = v.sar.unwrap_or((1, 1));
    let source_w = f64::from(v.width) * f64::from(a.max(1)) / f64::from(b.max(1));
    let source_h = f64::from(v.height);
    if source_w < 1. || source_h < 1. {
        return Err("dimensions".into());
    }
    let scale = if p.width > 0 && p.height > 0 {
        (f64::from(p.width) / source_w)
            .min(f64::from(p.height) / source_h)
            .max(1.)
    } else {
        1.
    };
    let (max_w, max_h) = if source_w >= source_h {
        (3840., 2160.)
    } else {
        (2160., 3840.)
    };
    let scale = scale.min(max_w / source_w).min(max_h / source_h);
    let width = (source_w * scale).round() as u32 & !1;
    let height = (source_h * scale).round() as u32 & !1;
    if width < 16 || height < 16 {
        return Err("dimensions".into());
    }
    let suffix = if cpu {
        None
    } else if cfg!(target_os = "android") {
        Some("mediacodec")
    } else if caps.nvenc {
        Some("nvenc")
    } else if caps.qsv {
        Some("qsv")
    } else if caps.amf {
        Some("amf")
    } else if caps.videotoolbox {
        Some("videotoolbox")
    } else {
        None
    };
    let codec = if hdr { "hevc" } else { "h264" };
    let encoder = suffix
        .map(|s| format!("{codec}_{s}"))
        .unwrap_or_else(|| if hdr { "libx265" } else { "libx264" }.into());
    let (matrix, prim, trc, pix) = if hdr {
        ("bt2020nc", "bt2020", "smpte2084", "yuv420p10le")
    } else {
        ("bt709", "bt709", "bt709", "yuv420p")
    };
    let pre_input: Vec<String> = INPUT_LIMITS.iter().map(|s| s.to_string()).collect();
    let tone = match p.tone.as_str() {
        "bt.2390" | "bt.2446a" | "spline" | "reinhard" | "mobius" | "hable" | "clip" | "linear" => {
            p.tone.as_str()
        }
        _ => "auto",
    };
    #[cfg(windows)]
    let mut output = Vec::new();
    #[cfg(not(windows))]
    let (pre_input, mut output) = {
        let mut pre_input = pre_input;
        let contrast = gain(p.contrast);
        let saturation = gain(p.saturation);
        let brightness = level(p.brightness);
        let gamma = gain(p.gamma).max(0.1);
        let hue = level(p.hue) * std::f32::consts::PI;
        let filter = if placebo {
            pre_input.extend(
                ["-init_hw_device", "vulkan=vk", "-filter_hw_device", "vk"].map(String::from),
            );
            let shader = if p.shaders.is_empty() {
                ""
            } else {
                ":custom_shader_path=picture.glsl"
            };
            let inverse = u8::from(hdr && !v.hdr && !dv && p.boost);
            format!("hwupload,libplacebo=w={width}:h={height}:format={pix}:colorspace={matrix}:color_primaries={prim}:color_trc={trc}:contrast={contrast}:saturation={saturation}:brightness={brightness}:gamma={gamma}:hue={hue}:tonemapping={tone}:inverse_tonemapping={inverse}:apply_dolbyvision=1{shader},hwdownload,format={pix},setsar=1")
        } else {
            format!("scale={width}:{height},setsar=1,eq=contrast={contrast}:brightness={brightness}:saturation={saturation}:gamma={gamma},hue=H={hue},format=yuv420p")
        };
        let output = [
            "-map", "0:V:0", "-map", "0:a:0?", "-sn", "-dn", "-vf", &filter,
        ]
        .map(String::from)
        .to_vec();
        (pre_input, output)
    };
    output.extend(
        [
            "-c:v",
            &encoder,
            "-pix_fmt",
            if hdr && suffix.is_some() {
                "p010le"
            } else {
                pix
            },
            "-colorspace",
            matrix,
            "-color_primaries",
            prim,
            "-color_trc",
            trc,
            "-force_key_frames",
            "expr:gte(t,n_forced*2)",
            "-c:a",
            "aac",
            "-ac",
            "2",
            "-b:a",
            "192k",
        ]
        .map(String::from),
    );
    output.extend([
        "-g".into(),
        (v.fps.clamp(12., 120.) * 2.).round().to_string(),
    ]);
    if suffix == Some("nvenc") {
        output.extend(["-forced-idr", "1"].map(String::from));
    }
    let kbps = if height > 1080 {
        32000
    } else if height > 720 {
        12500
    } else {
        6000
    };
    if suffix.is_none() {
        output.extend(["-crf", "17", "-preset", "medium"].map(String::from));
    } else {
        output.extend([
            "-b:v".into(),
            format!("{kbps}k"),
            "-maxrate".into(),
            format!("{}k", kbps * 3 / 2),
            "-bufsize".into(),
            format!("{}k", kbps * 2),
        ]);
    }
    let summary = PlanSummary {
        video: encoder,
        audio: "aac".into(),
        source_video: v.codec.clone(),
        source_audio: String::new(),
        output_width: width,
        output_height: height,
        tonemap: Some(tone.into()),
        hardware: suffix.map(String::from),
        burned_subtitles: false,
        deinterlaced: false,
        reasons: vec![],
    };
    Ok(CastPlan {
        pre_input,
        output,
        summary,
        hls_codecs: if hdr {
            "hvc1.2.4.L153.B0,mp4a.40.2"
        } else {
            "avc1.640028,mp4a.40.2"
        }
        .into(),
        hls_fmp4: hdr,
        width,
        height,
        fps: v.fps,
        bandwidth: kbps * 1600,
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn source_size_and_receiver_upscale_keep_display_aspect() {
        let size = |width, height, w, h| {
            let video = VideoInfo {
                width,
                height,
                ..Default::default()
            };
            let picture = Picture {
                width: w,
                height: h,
                ..Default::default()
            };
            let job = plan(&video, &picture, &FfmpegCaps::default(), true, true).unwrap();
            (job.width, job.height)
        };
        assert_eq!(size(1280, 720, 0, 0), (1280, 720));
        assert_eq!(size(3840, 2160, 0, 0), (3840, 2160));
        assert_eq!(size(1920, 800, 3840, 2160), (3840, 1600));
        assert_eq!(size(1280, 720, 2560, 1440), (2560, 1440));
        assert_eq!(size(1920, 1080, 1280, 720), (1920, 1080));
        assert_eq!(size(720, 1280, 1080, 2400), (1080, 1920));
    }

    #[test]
    fn dv_requires_consent_and_hdr_output() {
        let v = VideoInfo {
            dolby_vision: Some(5),
            width: 1920,
            height: 800,
            ..Default::default()
        };
        let mut p = Picture {
            hdr: true,
            width: 3840,
            height: 2160,
            ..Default::default()
        };
        let caps = FfmpegCaps {
            nvenc: true,
            ..Default::default()
        };
        assert_eq!(
            plan(&v, &p, &caps, true, false).unwrap_err(),
            "dolby-vision"
        );
        p.allow_dolby_conversion = true;
        let job = plan(&v, &p, &caps, true, false).unwrap();
        assert_eq!((job.width, job.height), (3840, 1600));
        assert!(job.hls_fmp4);
        assert_eq!(job.summary.video, "hevc_nvenc");
        assert_eq!(
            plan(&v, &p, &caps, true, true).unwrap().summary.video,
            "libx265"
        );
        p.force_sdr = true;
        assert!(plan(&v, &p, &caps, true, true).is_err());
    }
    #[test]
    fn boost_only_converts_sdr_and_shader_paths_stay_local() {
        #[cfg(not(windows))]
        {
            let mut v = VideoInfo {
                width: 1920,
                height: 1080,
                ..Default::default()
            };
            let p = Picture {
                hdr: true,
                width: 1920,
                height: 1080,
                boost: true,
                contrast: 20,
                saturation: -30,
                ..Default::default()
            };
            let caps = FfmpegCaps::default();
            let filters = |v: &VideoInfo| plan(v, &p, &caps, true, true).unwrap().output.join(" ");
            assert!(filters(&v).contains("inverse_tonemapping=1"));
            assert!(filters(&v).contains("contrast=1.2:saturation=0.7"));
            v.hdr = true;
            assert!(filters(&v).contains("inverse_tonemapping=0"));
        }
        assert!(shader_source(Path::new("."), &["../bad.glsl".into()]).is_err());
    }
}
