//! Commands go through the render thread. The webview cannot submit an mpv
//! command, option name, local path, or shader source.
use super::{captions::Caption, render::Render};
use crate::cast_transcode::CastPlan;
use std::{
    collections::BTreeMap,
    ffi::{c_char, c_void, CString},
    path::PathBuf,
    sync::{Arc, Mutex},
    time::Instant,
};
use tokio::sync::{mpsc, oneshot};

type Options = BTreeMap<String, String>;
struct Change {
    options: Options,
    shader: Option<String>,
    ass: Option<String>,
    reply: oneshot::Sender<Result<(), String>>,
}

pub(crate) struct Control {
    tx: mpsc::Sender<Change>,
    render_until: Mutex<Option<(f64, Instant)>>,
    width: u32,
    height: u32,
    hdr: bool,
    cpu: bool,
    pub(crate) short_segments: bool,
}

impl Control {
    pub fn progress(&self, seconds: f64, buffering: bool, lead: Option<f64>) -> Result<(), String> {
        if !(0.0..=604800.).contains(&seconds) {
            return Err("position".into());
        }
        // webOS can wait for more than six seconds of published HLS before
        // leaving its buffering state. Give it extra headroom to recover.
        let ahead = match lead {
            Some(value) if self.short_segments && value.is_finite() => value.clamp(1., 8.5),
            _ if buffering => 12.,
            _ => 8.5,
        };
        *self.render_until.lock().map_err(|_| "closed")? = Some((seconds + ahead, Instant::now()));
        Ok(())
    }

    pub(super) fn compatible(&self, plan: &CastPlan, cpu: bool) -> bool {
        self.width == plan.width
            && self.height == plan.height
            && self.hdr == plan.hls_fmp4
            && self.cpu == cpu
    }

    pub(super) async fn apply(
        &self,
        render: &Render,
        shader: Option<String>,
        caption: Option<Caption>,
    ) -> Result<(), String> {
        let (reply, rx) = oneshot::channel();
        self.tx
            .try_send(Change {
                options: live_options(render),
                shader,
                ass: caption
                    .filter(|c| c.embedded_index.is_none())
                    .map(|c| c.ass),
                reply,
            })
            .map_err(|_| "busy")?;
        tokio::time::timeout(std::time::Duration::from_secs(8), rx)
            .await
            .map_err(|_| "timeout")?
            .map_err(|_| "closed")?
    }
}

fn live_options(render: &Render) -> Options {
    let mut result: Options = render
        .options
        .iter()
        .filter(|(key, _)| {
            matches!(
                key.as_str(),
                "contrast"
                    | "saturation"
                    | "gamma"
                    | "brightness"
                    | "hue"
                    | "tone-mapping"
                    | "inverse-tone-mapping"
                    | "target-peak"
                    | "target-colorspace-hint"
                    | "vf"
                    | "aid"
                    | "sid"
                    | "sub-delay"
                    | "sub-speed"
            )
        })
        .cloned()
        .collect();
    for (key, value) in [
        ("vf", ""),
        ("target-colorspace-hint", "no"),
        ("sub-delay", "0"),
        ("sub-speed", "1"),
    ] {
        result.entry(key.into()).or_insert_with(|| value.into());
    }
    result
}

struct Pending {
    remaining: usize,
    failed: bool,
    change: Change,
}

pub(super) struct Receiver {
    control: Arc<Control>,
    rx: mpsc::Receiver<Change>,
    pending: Option<Pending>,
    current: Options,
    shader: Option<String>,
    ass: Option<String>,
    dir: PathBuf,
    fps: f64,
    generation: usize,
}

extern "C" {
    fn harbor_processor_command(ctx: *mut c_void, userdata: u64, args: *const *const c_char) -> i32;
}

// Called only from the native render thread with its own live mpv_handle.
fn send(mpv: *mut c_void, args: &[&str]) -> bool {
    let Ok(strings) = args
        .iter()
        .map(|a| CString::new(*a))
        .collect::<Result<Vec<_>, _>>()
    else {
        return false;
    };
    let mut pointers: Vec<_> = strings.iter().map(|s| s.as_ptr()).collect();
    pointers.push(std::ptr::null());
    // SAFETY: mpv copies the arguments before returning.
    unsafe { harbor_processor_command(mpv, 5, pointers.as_ptr()) >= 0 }
}

impl Receiver {
    pub fn new(
        render: &Render,
        plan: &CastPlan,
        dir: PathBuf,
    ) -> Result<(Arc<Control>, Self), String> {
        let (tx, rx) = mpsc::channel(2);
        let control = Arc::new(Control {
            tx,
            render_until: Mutex::new(None),
            width: plan.width,
            height: plan.height,
            hdr: plan.hls_fmp4,
            cpu: render.cpu,
            short_segments: render.short_segments,
        });
        let read = |enabled: bool, name: &str| {
            enabled
                .then(|| std::fs::read_to_string(dir.join(name)))
                .transpose()
                .map_err(|_| "filter")
        };
        Ok((
            control.clone(),
            Self {
                control,
                rx,
                pending: None,
                current: live_options(render),
                shader: read(render.shader, "picture.glsl")?,
                ass: read(render.external, "captions.ass")?,
                dir,
                fps: f64::from(render.num) / f64::from(render.den),
                generation: 0,
            },
        ))
    }

    fn file(&self, kind: &str, data: &str) -> Result<String, String> {
        // Alternate paths so mpv sees a changed shader list, without accumulating
        // one shader file for every adjustment over a long playback session.
        let path = self
            .dir
            .join(format!("live-{}.{kind}", self.generation % 2));
        std::fs::write(&path, data).map_err(|_| "filter-write")?;
        Ok(path.to_str().ok_or("path")?.to_owned())
    }

    fn commands(&self, change: &Change) -> Result<Vec<Vec<String>>, String> {
        let mut cmds = vec![];
        if self.shader != change.shader {
            let path = match &change.shader {
                Some(data) => self.file("glsl", data)?,
                None => String::new(),
            };
            cmds.push(vec!["set".into(), "glsl-shaders".into(), path]);
        }
        if self.ass != change.ass {
            if self.ass.is_some() {
                cmds.push(vec!["sub-remove".into()]);
            }
            if let Some(data) = &change.ass {
                cmds.push(vec![
                    "sub-add".into(),
                    self.file("ass", data)?,
                    "select".into(),
                ]);
            }
        }
        for (key, value) in &change.options {
            if key == "sid" && change.ass.is_some() {
                continue;
            }
            if self.current.get(key) != Some(value) {
                cmds.push(vec!["set".into(), key.clone(), value.clone()]);
            }
        }
        Ok(cmds)
    }

    pub fn poll(&mut self, mpv: *mut c_void, reply: bool, error: i32) -> i32 {
        if reply {
            if let Some(p) = &mut self.pending {
                p.remaining = p.remaining.saturating_sub(1);
                p.failed |= error < 0;
            }
        } else if self.pending.is_none() {
            if let Ok(change) = self.rx.try_recv() {
                match self.commands(&change) {
                    Ok(commands) => {
                        let mut remaining = 0;
                        for cmd in &commands {
                            let args = cmd.iter().map(String::as_str).collect::<Vec<_>>();
                            if send(mpv, &args) {
                                remaining += 1;
                            }
                        }
                        self.pending = Some(Pending {
                            remaining,
                            failed: remaining != commands.len(),
                            change,
                        });
                    }
                    Err(e) => {
                        let _ = change.reply.send(Err(e));
                    }
                }
            }
        }
        if self.pending.as_ref().is_some_and(|p| p.remaining == 0) {
            if let Some(Pending { change, failed, .. }) = self.pending.take() {
                let result = if failed {
                    Err("mpv-option".into())
                } else {
                    if self.shader != change.shader {
                        self.generation += 1;
                    }
                    self.current = change.options;
                    self.shader = change.shader;
                    self.ass = change.ass;
                    Ok(())
                };
                let _ = change.reply.send(result);
            }
        }
        // A receiver reports its actual playback clock, including pauses. Older
        // receivers without a clock retain the HLS server's normal lead guard.
        if let Ok(position) = self.control.render_until.lock() {
            if let Some((seconds, at)) = *position {
                if at.elapsed().as_secs() < 8 {
                    return (seconds * self.fps).ceil() as i32;
                }
            }
        }
        i32::MAX
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::{
        cast_transcode::{AudioInfo, FfmpegCaps, MediaProbe, VideoInfo},
        processor::picture::{plan, Picture},
    };

    #[test]
    fn updates_are_deltas_and_never_include_input_or_decoding_options() {
        let probe = MediaProbe {
            container: "matroska".into(),
            audio: vec![
                AudioInfo {
                    index: 1,
                    ..Default::default()
                },
                AudioInfo {
                    index: 4,
                    ..Default::default()
                },
            ],
            video: Some(VideoInfo {
                width: 1920,
                height: 1080,
                fps: 24.,
                ..Default::default()
            }),
            ..Default::default()
        };
        let mut p = Picture {
            width: 1920,
            height: 1080,
            ..Default::default()
        };
        let mut output = plan(
            probe.video.as_ref().unwrap(),
            &p,
            &FfmpegCaps::default(),
            true,
            false,
        )
        .unwrap();
        let r = Render::prepare(&mut output, &probe, &p, None, 0, false).unwrap();
        assert!(output.output.windows(2).any(|v| v == ["-f", "f32le"]));
        assert!(r.options.contains(&("ao".into(), "pcm".into())));
        assert!(r
            .options
            .contains(&("af".into(), crate::processor::audio::FILTER.into())));
        let (control, receiver) = Receiver::new(&r, &output, PathBuf::new()).unwrap();
        assert!(control.compatible(&output, false));
        assert!(!control.compatible(&output, true));
        assert!(control.progress(f64::NAN, false, None).is_err());
        control.progress(4., false, Some(2.)).unwrap();
        assert_eq!(control.render_until.lock().unwrap().unwrap().0, 12.5);
        let mut short = Render::prepare(&mut output, &probe, &p, None, 0, false).unwrap();
        short.short_segments = true;
        let (mse, _) = Receiver::new(&short, &output, PathBuf::new()).unwrap();
        for (lead, expected) in [(2.75, 6.75), (0., 5.), (100., 12.5)] {
            mse.progress(4., false, Some(lead)).unwrap();
            assert_eq!(mse.render_until.lock().unwrap().unwrap().0, expected);
        }
        mse.progress(4., true, None).unwrap();
        assert_eq!(mse.render_until.lock().unwrap().unwrap().0, 16.);
        let ordinal = crate::processor::audio_ordinal(&probe, Some(4)).unwrap();
        assert!(crate::processor::audio_ordinal(&probe, Some(2)).is_err());
        let second = Render::prepare(&mut output, &probe, &p, None, ordinal, false).unwrap();
        let audio = Change {
            options: live_options(&second),
            shader: None,
            ass: None,
            reply: oneshot::channel().0,
        };
        assert_eq!(
            receiver.commands(&audio).unwrap(),
            vec![vec!["set", "aid", "2"]]
        );
        p.contrast = 37;
        let r = Render::prepare(&mut output, &probe, &p, None, 0, false).unwrap();
        let mut change = Change {
            options: live_options(&r),
            shader: None,
            ass: None,
            reply: oneshot::channel().0,
        };
        assert_eq!(
            receiver.commands(&change).unwrap(),
            vec![vec!["set", "contrast", "37"]]
        );
        change.options.insert("sid".into(), "2".into());
        let cmds = receiver.commands(&change).unwrap();
        assert!(cmds.iter().any(|args| args == &["set", "sid", "2"]));
        assert!(!change.options.contains_key("ao-pcm-file"));
        assert!(!change.options.contains_key("hwdec"));
    }
}
