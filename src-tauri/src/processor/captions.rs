use super::INPUT_LIMITS;
use crate::{cast_transcode, subsync};
use std::time::Duration;

const MAX_ASS: usize = 1024 * 1024;
#[derive(serde::Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub(super) struct Caption {
    #[serde(default)]
    pub ass: String,
    #[serde(default, rename = "embeddedIndex")]
    pub embedded_index: Option<u32>,
    pub offset: f64,
    pub ratio: f64,
}

impl Caption {
    pub fn validate(&self) -> Result<(), String> {
        if (self.embedded_index.is_none() && !self.ass.contains("[Events]"))
            || self.ass.len() > MAX_ASS
            || self.ass.lines().any(|l| {
                matches!(
                    l.trim().to_ascii_lowercase().as_str(),
                    "[fonts]" | "[graphics]"
                )
            })
            || !(0.90..=1.1).contains(&self.ratio)
            || self.offset.abs() > 600.
            || !self.offset.is_finite()
        {
            return Err("captions".into());
        }
        Ok(())
    }

    #[cfg(any(not(windows), test))]
    pub fn apply_bitmap(
        &self,
        plan: &mut cast_transcode::CastPlan,
        tracks: &[cast_transcode::SubtitleInfo],
    ) -> Result<(), String> {
        self.validate()?;
        let index = self
            .embedded_index
            .filter(|index| tracks.iter().any(|s| s.index == *index && s.is_bitmap()))
            .ok_or("track")?;
        let map = plan
            .output
            .iter()
            .position(|s| s == "0:V:0")
            .ok_or("video-map")?;
        let vf = plan
            .output
            .iter()
            .position(|s| s == "-vf")
            .ok_or("filter")?;
        let base = plan.output.get(vf + 1).ok_or("filter")?;
        let (w, h) = (plan.width, plan.height);
        // The demuxer seeks both streams together. Only the user's delay is relative.
        let shift = self.offset;
        let format = if plan.hls_fmp4 { "yuv420p10" } else { "yuv420" };
        let graph = format!("[0:V:0]{base}[base];[0:{index}]setpts=PTS+({shift})/TB,scale={w}:{h}:force_original_aspect_ratio=decrease[sub];[base][sub]overlay=x=(W-w)/2:y=H-h:eof_action=pass:format={format}[vout]");
        plan.output[map] = "[vout]".into();
        plan.output[vf] = "-filter_complex".into();
        plan.output[vf + 1] = graph;
        plan.summary.burned_subtitles = true;
        Ok(())
    }

    #[cfg(not(windows))]
    pub fn apply(&self, plan: &mut cast_transcode::CastPlan, seek: f64) -> Result<(), String> {
        self.validate()?;
        if self.embedded_index.is_some() {
            return Err("track".into());
        }
        let i = plan
            .output
            .iter()
            .position(|s| s == "-vf")
            .ok_or("filter")?
            + 1;
        // Evaluate ASS animations on the original subtitle clock, then restore the
        // video's PTS. Burn before the HDR transform so white stays at SDR white.
        let shift = seek - self.offset;
        let ratio = self.ratio;
        let base = &plan.output[i];
        plan.output[i]=format!("settb=AVTB,setpts=(PTS+({shift})/TB)/{ratio},ass=filename=captions.ass,setpts=PTS*{ratio}-({shift})/TB,{base}");
        plan.summary.burned_subtitles = true;
        Ok(())
    }
}

pub(super) async fn extract(url: &str, index: u32) -> Result<String, String> {
    let ff = crate::transcode::locate_ffmpeg().ok_or("ffmpeg")?;
    let mut cmd = cast_transcode::quiet_command(&ff);
    cmd.args(["-nostdin", "-v", "error"])
        .args(INPUT_LIMITS)
        .args([
            "-i",
            url,
            "-map",
            &format!("0:{index}"),
            "-c:s",
            "copy",
            "-fs",
            &MAX_ASS.to_string(),
            "-f",
            "ass",
            "pipe:1",
        ]);
    let out = crate::process_output::output(cmd, Duration::from_secs(35))
        .await
        .map_err(|_| "extract")?;
    if !out.status.success() || out.stdout.len() >= MAX_ASS {
        return Err("extract".into());
    }
    String::from_utf8(out.stdout).map_err(|_| "encoding".into())
}

pub(super) async fn align(
    url: &str,
    cues: Vec<[f32; 2]>,
    duration: f32,
    position: f32,
    audio: usize,
) -> Result<Option<subsync::SyncOut>, String> {
    static SLOT: tokio::sync::Semaphore = tokio::sync::Semaphore::const_new(1);
    let _permit = SLOT.try_acquire().map_err(|_| "busy")?;
    let len = duration.min(150.);
    let origin = (position - 30.).clamp(0., duration - len);
    let pairs: Vec<_> = cues
        .into_iter()
        .filter(|[a, b]| *a >= origin && *a < *b && *b <= origin + len)
        .map(|[a, b]| (a - origin, b - origin))
        .collect();
    if pairs.len() < 4 {
        return Ok(None);
    }
    let pcm = subsync::asr::pcm_window_with_limits(
        url,
        &Default::default(),
        origin,
        len,
        &format!("0:a:{audio}"),
        INPUT_LIMITS,
    )
    .await
    .map_err(|_| "audio")?;
    tokio::task::spawn_blocking(move || {
        let speech = subsync::processor_speech(&pcm, 0.)?;
        let (result, _) = subsync::correlate::solve_with_metrics(&speech, &pairs, len, 0.55);
        Ok(result.map(|r| subsync::SyncOut {
            offset_sec: r.offset_sec,
            ratio: r.ratio,
            confidence: r.confidence,
            fit_window_ids: vec![],
        }))
    })
    .await
    .map_err(|_| "worker")?
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::cast_transcode::{FfmpegCaps, SubtitleInfo, VideoInfo};
    #[test]
    fn bitmap_overlay_requires_a_probed_bitmap_and_keeps_the_video_filters() {
        let mut plan = super::super::picture::plan(
            &VideoInfo {
                width: 1280,
                height: 720,
                ..Default::default()
            },
            &Default::default(),
            &FfmpegCaps::default(),
            true,
            true,
        )
        .unwrap();
        plan.output = ["-map", "0:V:0", "-map", "0:a:0?", "-vf", "setsar=1"]
            .map(String::from)
            .to_vec();
        let mut sub = Caption {
            embedded_index: Some(3),
            offset: -0.3,
            ratio: 1.,
            ass: String::new(),
        };
        let tracks = [SubtitleInfo {
            index: 4,
            codec: "hdmv_pgs_subtitle".into(),
            language: None,
        }];
        assert!(sub.apply_bitmap(&mut plan, &tracks).is_err());
        sub.embedded_index = Some(4);
        sub.apply_bitmap(&mut plan, &tracks).unwrap();
        assert_eq!(plan.output[1], "[vout]");
        assert_eq!(plan.output[4], "-filter_complex");
        assert!(plan.output[5].contains("[0:V:0]setsar=1[base];[0:4]setpts=PTS+(-0.3)/TB"));
        assert!(plan.summary.burned_subtitles);
    }
}
