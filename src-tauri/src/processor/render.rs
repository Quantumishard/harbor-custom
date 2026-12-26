//! One offscreen mpv instance per receiver. Only local, typed options cross
//! the native boundary. The media URL is the validated loopback proxy.
use super::{
    captions::Caption,
    control::{Control, Receiver},
    picture::Picture,
    INPUT_LIMITS,
};
use crate::cast_transcode::{CastPlan, MediaProbe};
use std::{
    ffi::{c_char, c_void, CString},
    path::Path,
    sync::{
        atomic::{AtomicBool, Ordering},
        Arc,
    },
};
use tokio::io::AsyncWriteExt;

#[repr(C)]
struct Job {
    width: u32,
    height: u32,
    num: u32,
    den: u32,
    bitrate: u32,
    vendor: u32,
    hdr: u32,
    direct: u32,
    short_segments: u32,
    seek: f64,
    url: *const c_char,
    options: *const *const c_char,
    ctx: *mut c_void,
    write: unsafe extern "C" fn(*mut c_void, *const u8, usize) -> bool,
    control: unsafe extern "C" fn(*mut c_void, *mut c_void, i32, i32) -> i32,
}

extern "C" {
    fn harbor_render(job: *const Job) -> i32;
}

pub(crate) struct Render {
    pub(super) options: Vec<(String, String)>,
    pub(super) shader: bool,
    pub(super) external: bool,
    pub(super) cpu: bool,
    pub(super) num: u32,
    pub(super) den: u32,
    vendor: u32,
    direct: bool,
    pub(crate) short_segments: bool,
    audio: Option<String>,
    relay: Option<AudioRelay>,
}

// The host resolves Harbor's named profile against its own physical RAM.
#[derive(serde::Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub(super) struct BufferProfile {
    cache_secs: u32,
    readahead_secs: u32,
    max_bytes: u64,
    max_back_bytes: u64,
    pause_wait_secs: u32,
}

struct AudioRelay(tokio::task::JoinHandle<()>);
impl Drop for AudioRelay {
    fn drop(&mut self) {
        self.0.abort();
    }
}

fn rate(fps: f64) -> (u32, u32) {
    let fps = if fps.is_finite() && fps > 0. {
        fps.clamp(1., 120.)
    } else {
        24.
    };
    for n in [24000, 30000, 48000, 60000, 120000] {
        if (fps - f64::from(n) / 1001.).abs() < 0.0006 {
            return (n, 1001);
        }
    }
    ((fps * 10000.).round() as u32, 10000)
}

impl Render {
    pub(super) fn set_buffer(&mut self, profile: &BufferProfile) -> Result<(), String> {
        if profile.max_bytes == 0
            || profile.max_bytes.saturating_add(profile.max_back_bytes) > 2 * 1024 * 1024 * 1024
            || profile.cache_secs > 1800
            || profile.readahead_secs > 1800
            || profile.pause_wait_secs > 20
        {
            return Err("buffer".into());
        }
        let initial = if profile.pause_wait_secs > 0 {
            "yes"
        } else {
            "no"
        };
        for (key, value) in [
            ("cache", "yes".into()),
            ("cache-secs", profile.cache_secs.to_string()),
            ("demuxer-readahead-secs", profile.readahead_secs.to_string()),
            ("demuxer-max-bytes", profile.max_bytes.to_string()),
            ("demuxer-max-back-bytes", profile.max_back_bytes.to_string()),
            ("cache-pause-initial", initial.into()),
            ("cache-pause-wait", profile.pause_wait_secs.to_string()),
        ] {
            self.options.push((key.into(), value));
        }
        Ok(())
    }

    pub(super) fn prepare(
        plan: &mut CastPlan,
        probe: &MediaProbe,
        picture: &Picture,
        caption: Option<&Caption>,
        audio_ordinal: usize,
        direct: bool,
    ) -> Result<Self, String> {
        let video = probe.video.as_ref().ok_or("video")?;
        let hdr = plan.hls_fmp4;
        let sdr = !video.hdr && video.dolby_vision.is_none() && video.primaries != "bt2020";
        let rtx_hdr = hdr && sdr && picture.rtx_hdr;
        let scale = [4., 3., 2., 1.5].into_iter().find(|factor| {
            picture.rtx_vsr
                && sdr
                && f64::from(video.width) * factor <= f64::from(plan.width)
                && f64::from(video.height) * factor <= f64::from(plan.height)
        });
        let rtx = rtx_hdr || scale.is_some();
        let direct = direct && hdr;
        let vendor = if rtx {
            0x10de
        } else {
            match plan.summary.hardware.as_deref() {
                Some("nvenc") => 0x10de,
                Some("amf") => 0x1002,
                Some("qsv") => 0x8086,
                _ => 0,
            }
        };
        let (num, den) = rate(video.fps);
        let mut options = Vec::new();
        let mut set = |k: &str, v: &str| options.push((k.to_owned(), v.to_owned()));
        for (k, v) in [
            ("config", "no"),
            ("load-scripts", "no"),
            ("load-auto-profiles", "no"),
            ("access-references", "no"),
            ("autoload-files", "no"),
            ("ytdl", "no"),
            ("ao", "pcm"),
            ("audio-format", "float"),
            ("audio-samplerate", "48000"),
            ("audio-channels", "2.1"),
            ("ao-pcm-waveheader", "no"),
            ("osd-level", "0"),
            ("sub-auto", "no"),
            ("vo", "libmpv"),
            ("pause", "no"),
            ("untimed", "yes"),
            ("framedrop", "no"),
            ("hwdec", "auto"),
            ("hr-seek", "yes"),
            ("network-timeout", "20"),
            ("blend-subtitles", "no"),
            ("target-trc", if hdr { "pq" } else { "bt.1886" }),
            ("target-prim", if hdr { "bt.2020" } else { "bt.709" }),
            (
                "target-peak",
                if hdr {
                    if picture.boost && !rtx_hdr && sdr {
                        "1000"
                    } else {
                        "10000"
                    }
                } else {
                    "auto"
                },
            ),
            (
                "inverse-tone-mapping",
                if hdr && picture.boost && sdr && !rtx_hdr {
                    "yes"
                } else {
                    "no"
                },
            ),
        ] {
            set(k, v);
        }
        // Keep a byte-level seek window for nearby track changes. The
        // demuxer's read-ahead is controlled by the receiver's profile.
        if !probe.subtitles.is_empty() || probe.audio.len() > 1 {
            set("stream-buffer-size", "64MiB");
            set("demuxer-donate-buffer", "no");
        }
        // Never allow an input to select a playlist or a nested protocol.
        let format = probe.container.split(',').next().unwrap_or_default();
        if !INPUT_LIMITS[3].split(',').any(|v| v == format) {
            return Err("container".into());
        }
        if matches!(format, "matroska" | "webm") {
            set("demuxer", "+mkv");
            set("ordered-chapters", "no");
        } else {
            set("demuxer", "+lavf");
            set("demuxer-lavf-format", format);
            set("demuxer-lavf-o", "protocol_whitelist=none");
        }
        // One decoder owns both streams. The PCM output never touches the
        // host speakers, and the muxer has no access to the source URL.
        let audio = if probe.audio.is_empty() {
            set("audio", "no");
            None
        } else {
            let path = format!(r"\\.\pipe\harbor-audio-{}", uuid::Uuid::new_v4());
            // Keep the same PCM sink even when the new source uses a
            // different channel layout, codec or sample rate.
            set("gapless-audio", "yes");
            set("af", super::audio::FILTER);
            set("aid", &(audio_ordinal + 1).to_string());
            set("ao-pcm-file", &path);
            Some(path)
        };
        if rtx {
            let mut args = Vec::new();
            if rtx_hdr {
                set("target-colorspace-hint", "yes");
                set("target-colorspace-hint-mode", "source");
                args.push("nvidia-true-hdr".to_owned());
            }
            if let Some(n) = scale {
                args.push(format!("scale={n}:scaling-mode=nvidia"));
            }
            set("vf", &format!("@harbor-rtx:d3d11vpp={}", args.join(":")));
        }
        for (k, v) in [
            ("contrast", picture.contrast),
            ("brightness", picture.brightness),
            ("hue", picture.hue),
            ("gamma", picture.gamma),
            ("saturation", picture.saturation),
        ] {
            set(k, &v.clamp(-100, 100).to_string());
        }
        set(
            "tone-mapping",
            plan.summary.tonemap.as_deref().unwrap_or("auto"),
        );
        let mut external = false;
        if let Some(c) = caption {
            c.validate()?;
            if let Some(index) = c.embedded_index {
                let ordinal = probe
                    .subtitles
                    .iter()
                    .position(|s| {
                        s.index == index
                            && (s.is_bitmap() || matches!(s.codec.as_str(), "ass" | "ssa"))
                    })
                    .ok_or("track")?;
                set("sid", &(ordinal + 1).to_string());
            } else {
                external = true;
                set("sid", "auto");
            }
            set("sub-speed", &c.ratio.to_string());
            set("sub-delay", &c.offset.to_string());
            plan.summary.burned_subtitles = true;
        } else {
            set("sid", "no");
        }
        plan.pre_input.clear();
        let mut args = Vec::new();
        if direct {
            args.extend(
                [
                    "-probesize",
                    "8388608",
                    "-analyzeduration",
                    "1000000",
                    "-f",
                    "mpeg",
                    "-c:v",
                    "hevc",
                ]
                .map(String::from),
            );
        } else {
            args.extend(
                ["-f", "rawvideo", "-pixel_format", "p010le", "-video_size"].map(String::from),
            );
            args.push(format!("{}x{}", plan.width, plan.height));
            args.push("-framerate".into());
            args.push(format!("{num}/{den}"));
        }
        args.extend(["-i", "pipe:0"].map(String::from));
        if let Some(name) = &audio {
            args.extend(
                [
                    "-f",
                    "f32le",
                    "-ar",
                    "48000",
                    "-ac",
                    "2",
                    "-probesize",
                    "4096",
                    "-analyzeduration",
                    "1",
                    "-i",
                ]
                .map(String::from),
            );
            args.push(format!("{name}-mux"));
            args.extend(
                ["-map", "0:v:0", "-map", "1:a:0", "-af", "apad", "-shortest"].map(String::from),
            );
            if !direct {
                // By default `-shortest` holds ten seconds of raw frames before encoding. The
                // renderer stalls long before that, so no segment would ever be written.
                args.extend(["-shortest_buf_duration", "1"].map(String::from));
            }
        } else {
            args.extend(["-map", "0:v:0", "-an"].map(String::from));
            plan.hls_codecs
                .truncate(plan.hls_codecs.find(',').unwrap_or(plan.hls_codecs.len()));
        }
        if direct {
            args.extend(
                ["-c:v", "copy", "-c:a", "aac", "-ac", "2", "-b:a", "192k"].map(String::from),
            );
        } else {
            let encoder = plan
                .output
                .iter()
                .position(|a| a == "-c:v")
                .ok_or("encoder")?;
            args.extend(plan.output.drain(encoder..));
        }
        plan.output = args;
        Ok(Self {
            options,
            audio,
            relay: None,
            short_segments: false,
            cpu: picture.cpu,
            shader: !picture.shaders.is_empty(),
            external,
            vendor,
            direct,
            num,
            den,
        })
    }

    // Each Windows client opens its own end by name. Bind both ends before
    // spawning either client and keep enough room for audio during HEVC probing.
    pub(crate) fn bind_audio(&mut self, seek: f64) -> Result<(), String> {
        use tokio::net::windows::named_pipe::ServerOptions;
        let Some(name) = &self.audio else {
            return Ok(());
        };
        let pcm = ServerOptions::new()
            .first_pipe_instance(true)
            .reject_remote_clients(true)
            .access_outbound(false)
            .in_buffer_size(1024 * 1024)
            .create(name)
            .map_err(|_| "audio pipe")?;
        let mux = ServerOptions::new()
            .first_pipe_instance(true)
            .reject_remote_clients(true)
            .access_inbound(false)
            .out_buffer_size(1024 * 1024)
            .create(format!("{name}-mux"))
            .map_err(|_| "audio pipe")?;
        self.relay = Some(AudioRelay(tokio::spawn(async move {
            if tokio::try_join!(pcm.connect(), mux.connect()).is_ok() {
                let _ = super::audio::relay(pcm, mux, seek).await;
            }
        })));
        Ok(())
    }

    pub(crate) fn launch(
        mut self,
        job: &crate::cast_transcode::CastJob,
        dir: &Path,
        pipe: crate::child_pipe::Writer,
    ) -> Result<Worker, String> {
        for (enabled, key, name) in [
            (self.shader, "glsl-shaders", "picture.glsl"),
            (self.external, "sub-files", "captions.ass"),
        ] {
            if enabled {
                self.options
                    .push((key.into(), dir.join(name).to_str().ok_or("path")?.into()));
            }
        }
        let seek = job.seek_sec;
        if seek > 0. {
            self.options.push(("start".into(), format!("{seek:.6}")));
        }
        let url = CString::new(job.url.as_str()).map_err(|_| "url")?;
        let (control, receiver) = Receiver::new(&self, &job.plan, dir.to_owned())?;
        let opts = self
            .options
            .into_iter()
            .flat_map(|(k, v)| [k, v])
            .map(CString::new)
            .collect::<Result<Vec<_>, _>>()
            .map_err(|_| "option")?;
        let (width, height, hdr) = (job.plan.width, job.plan.height, job.plan.hls_fmp4);
        let bitrate = u32::try_from(job.plan.bandwidth / 16 * 10).map_err(|_| "bitrate")?;
        let cancel = Arc::new(AtomicBool::new(false));
        let mut output = Output {
            receiver,
            pipe,
            clock: self.direct.then_some((self.num, self.den)),
            frame: 0,
            cancel: cancel.clone(),
            runtime: tokio::runtime::Handle::current(),
        };
        std::thread::Builder::new()
            .name("mpv-processor".into())
            .spawn(move || {
                let mut options: Vec<_> = opts.iter().map(|s| s.as_ptr()).collect();
                options.push(std::ptr::null());
                let job = Job {
                    width,
                    height,
                    num: self.num,
                    den: self.den,
                    bitrate,
                    vendor: self.vendor,
                    hdr: hdr.into(),
                    direct: self.direct.into(),
                    short_segments: self.short_segments.into(),
                    seek,
                    url: url.as_ptr(),
                    options: options.as_ptr(),
                    ctx: std::ptr::from_mut(&mut output).cast(),
                    write: write_packet,
                    control: poll_commands,
                };
                // SAFETY: synchronous call, including the callback. The owned
                // strings, pipe and pointer table outlive the entire native job.
                let status = unsafe { harbor_render(&job) };
                if status != 0 && !output.cancel.load(Ordering::Relaxed) {
                    eprintln!("[processor] render failed at {status}");
                }
            })
            .map_err(|_| "render thread")?;
        Ok(Worker {
            cancel,
            control,
            _relay: self.relay,
        })
    }
}

pub(crate) struct Worker {
    cancel: Arc<AtomicBool>,
    pub control: Arc<Control>,
    _relay: Option<AudioRelay>,
}

unsafe extern "C" fn poll_commands(
    ctx: *mut c_void,
    mpv: *mut c_void,
    reply: i32,
    error: i32,
) -> i32 {
    // SAFETY: same thread and lifetime as write_packet below.
    let out = unsafe { &mut *ctx.cast::<Output>() };
    std::panic::catch_unwind(std::panic::AssertUnwindSafe(|| {
        out.receiver.poll(mpv, reply != 0, error)
    }))
    .unwrap_or(i32::MAX)
}
impl Drop for Worker {
    fn drop(&mut self) {
        self.cancel.store(true, Ordering::Relaxed);
    }
}

// FFmpeg schedules its inputs before output bitstream filters run. Sending
// untimed Annex B and applying setts at mux time starves the audio input.
// Frame each NVENC access unit as MPEG PES with a 90 kHz presentation time.
// There are no B frames, so the decode and presentation timestamps coincide.
fn pes_header(size: u16, pts: Option<u64>) -> ([u8; 14], usize) {
    let mut h = [0, 0, 1, 0xe0, 0, 0, 0x80, 0, 0, 0, 0, 0, 0, 0];
    if let Some(t) = pts {
        h[7] = 0x80;
        h[8] = 5;
        h[9] = 0x21 | ((t >> 29) as u8 & 14);
        h[10] = (t >> 22) as u8;
        h[11] = 1 | ((t >> 14) as u8 & 254);
        h[12] = (t >> 7) as u8;
        h[13] = 1 | ((t << 1) as u8);
    }
    let extra = h[8];
    h[4..6].copy_from_slice(&(size + 3 + u16::from(extra)).to_be_bytes());
    (h, 9 + usize::from(extra))
}

struct Output {
    receiver: Receiver,
    clock: Option<(u32, u32)>,
    frame: u64,
    pipe: crate::child_pipe::Writer,
    runtime: tokio::runtime::Handle,
    cancel: Arc<AtomicBool>,
}

unsafe extern "C" fn write_packet(ctx: *mut c_void, data: *const u8, len: usize) -> bool {
    // SAFETY: the render thread alone owns Output. Packet memory is locked
    // until this call returns, including while the muxer applies backpressure.
    let out = unsafe { &mut *ctx.cast::<Output>() };
    if out.cancel.load(Ordering::Relaxed) {
        return false;
    }
    if len == 0 {
        return true;
    }
    let bytes = unsafe { std::slice::from_raw_parts(data, len) };
    std::panic::catch_unwind(std::panic::AssertUnwindSafe(|| {
        out.runtime
            .block_on(async {
                if let Some((num, den)) = out.clock {
                    let n = u64::from(num);
                    let pts = (out.frame * 90000 * u64::from(den) + n / 2) / n;
                    for (i, chunk) in bytes.chunks(65535 - 8).enumerate() {
                        let (header, len) = pes_header(chunk.len() as u16, (i == 0).then_some(pts));
                        out.pipe.write_all(&header[..len]).await?;
                        out.pipe.write_all(chunk).await?;
                    }
                    out.frame += 1;
                    Ok(())
                } else {
                    out.pipe.write_all(bytes).await
                }
            })
            .is_ok()
    }))
    .unwrap_or(false)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::cast_transcode::{FfmpegCaps, SubtitleInfo, VideoInfo};

    #[test]
    fn pes_carries_one_timestamp_per_access_unit() {
        for pts in [0, 3754, 90000, 1 << 32, (1 << 33) - 1] {
            let (h, len) = pes_header(65527, Some(pts));
            assert_eq!(len, 14);
            assert_eq!(&h[..9], &[0, 0, 1, 224, 255, 255, 128, 128, 5]);
            assert_eq!((h[9] & 241, h[11] & 1, h[13] & 1), (33, 1, 1));
            let decoded = (u64::from(h[9] & 14) << 29)
                | (u64::from(h[10]) << 22)
                | (u64::from(h[11] & 254) << 14)
                | (u64::from(h[12]) << 7)
                | u64::from(h[13] >> 1);
            assert_eq!(decoded, pts);
        }
        let (h, len) = pes_header(500, None);
        assert_eq!(&h[..len], &[0, 0, 1, 224, 1, 247, 128, 0, 0]);
    }

    #[test]
    fn receiver_controls_and_ass_go_to_mpv_before_muxing() {
        let probe = MediaProbe {
            container: "matroska,webm".into(),
            video: Some(VideoInfo {
                width: 1920,
                height: 1080,
                fps: 23.976,
                ..Default::default()
            }),
            subtitles: [
                "subrip",
                "ass",
                "hdmv_pgs_subtitle",
                "dvd_subtitle",
                "dvb_subtitle",
                "xsub",
            ]
            .into_iter()
            .enumerate()
            .map(|(i, c)| SubtitleInfo {
                index: 3 + i as u32,
                codec: c.into(),
                ..Default::default()
            })
            .collect(),
            ..Default::default()
        };
        let p = Picture {
            width: 3840,
            height: 2160,
            rtx_hdr: true,
            rtx_vsr: true,
            contrast: 10,
            hdr: true,
            ..Default::default()
        };
        let caps = FfmpegCaps {
            nvenc: true,
            ..Default::default()
        };
        let mut plan =
            super::super::picture::plan(probe.video.as_ref().unwrap(), &p, &caps, true, false)
                .unwrap();
        let mut sub = Caption {
            ass: String::new(),
            embedded_index: Some(4),
            offset: 0.25,
            ratio: 1.,
        };
        let mut r = Render::prepare(&mut plan, &probe, &p, Some(&sub), 0, true).unwrap();
        let mut buffer: BufferProfile = serde_json::from_value(serde_json::json!({
            "cacheSecs": 300, "readaheadSecs": 120, "maxBytes": 536870912,
            "maxBackBytes": 67108864, "pauseWaitSecs": 4,
        }))
        .unwrap();
        r.set_buffer(&buffer).unwrap();
        buffer.max_bytes = u64::MAX;
        assert!(r.set_buffer(&buffer).is_err());
        assert_eq!((r.num, r.den), (24000, 1001));
        for (k, v) in [
            ("sid", "2"),
            ("stream-buffer-size", "64MiB"),
            ("cache", "yes"),
            ("cache-secs", "300"),
            ("demuxer-readahead-secs", "120"),
            ("demuxer-max-bytes", "536870912"),
            ("demuxer-max-back-bytes", "67108864"),
            ("cache-pause-initial", "yes"),
            ("cache-pause-wait", "4"),
            ("sub-delay", "0.25"),
            ("blend-subtitles", "no"),
            ("contrast", "10"),
            (
                "vf",
                "@harbor-rtx:d3d11vpp=nvidia-true-hdr:scale=2:scaling-mode=nvidia",
            ),
        ] {
            assert!(r.options.contains(&(k.into(), v.into())));
        }
        assert!(plan.summary.burned_subtitles);
        assert!(plan.output.windows(2).any(|x| x == ["-f", "mpeg"]));
        assert!(plan.output.windows(2).any(|x| x == ["-c:v", "copy"]));
        assert!(!plan.output.iter().any(|s| s == "-vf"));
        for index in 5..=8 {
            sub.embedded_index = Some(index);
            let r = Render::prepare(&mut plan, &probe, &p, Some(&sub), 0, true).unwrap();
            assert!(r.options.contains(&("sid".into(), (index - 2).to_string())));
            assert!(!r.external);
        }
        sub.embedded_index = Some(3);
        assert!(Render::prepare(&mut plan, &probe, &p, Some(&sub), 0, true).is_err());
    }

    #[test]
    fn staged_picture_preserves_amd_intel_and_software_encoders() {
        let probe = MediaProbe {
            container: "mov,mp4".into(),
            video: Some(VideoInfo {
                width: 1280,
                height: 720,
                fps: 30.,
                ..Default::default()
            }),
            ..Default::default()
        };
        for (suffix, vendor) in [("hevc_amf", 0x1002), ("hevc_qsv", 0x8086), ("libx265", 0)] {
            let p = Picture {
                width: 1920,
                height: 1080,
                hdr: true,
                boost: true,
                ..Default::default()
            };
            let caps = FfmpegCaps {
                amf: vendor == 0x1002,
                qsv: vendor == 0x8086,
                ..Default::default()
            };
            let mut plan =
                super::super::picture::plan(probe.video.as_ref().unwrap(), &p, &caps, true, false)
                    .unwrap();
            let r = Render::prepare(&mut plan, &probe, &p, None, 0, false).unwrap();
            assert_eq!(r.vendor, vendor);
            assert!(r
                .options
                .contains(&("inverse-tone-mapping".into(), "yes".into())));
            assert!(plan.output.windows(2).any(|x| x == ["-c:v", suffix]));
            assert!(plan
                .output
                .windows(2)
                .any(|x| x == ["-pixel_format", "p010le"]));
        }
    }
}
