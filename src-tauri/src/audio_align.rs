//! Lines an external audio track (another release's dub, a separately saved track) up with the
//! movie that is playing.
//!
//! Both tracks are reduced to onset-strength envelopes in a dozen broad bands. Music and effects
//! are shared by every dub of a film, so their onsets line up even when the dialogue differs, and
//! broad bands survive codec, mix and small pitch differences. The external envelope is searched
//! for every reference window: a coarse global search fixes the overall speed and offset, a local
//! search then tracks the offset across the film, and the anchors are grouped into piecewise linear
//! segments. A reel change, an inserted advert or a missing scene becomes a segment boundary, and
//! clock drift inside a segment becomes its slope.
//!
//! Envelopes 10 ms apart place each segment to a few milliseconds. The rendered result is then
//! compared with the film's raw waveform ([`verify_fine`]), which resolves hundredths of a
//! millisecond, and each piece is re-timed by what that still measures ([`correct_pieces`]).

use realfft::num_complex::Complex;
use realfft::RealFftPlanner;
use std::ops::Range;

/// PCM handed to [`FeatureExtractor`]: mono `f32` at this rate.
pub const PCM_RATE: u32 = 8000;
const HOP: usize = 80;
const NFFT: usize = 256;
/// Feature frames per second.
pub const FPS: f64 = PCM_RATE as f64 / HOP as f64;
pub const BANDS: usize = 12;

const COARSE_POOL: usize = 4;
const COARSE_WINDOW_SEC: f64 = 45.0;
const TRACK_WINDOW_SEC: f64 = 20.0;
const TRACK_STEP_SEC: f64 = 10.0;
const TRACK_RADIUS_SEC: f64 = 4.0;
const SEGMENT_TOLERANCE_SEC: f64 = 0.035;
const LONG_SEGMENT_SEC: f64 = 300.0;
/// How far an anchor may sit from the segment around it and still agree with it.
const STRAY_TOLERANCE_SEC: f64 = 0.25;

/// Onset-strength features, `frames * BANDS` values in frame order.
#[derive(Clone, Debug, Default)]
pub struct Features {
    pub data: Vec<f32>,
}

impl Features {
    pub fn frames(&self) -> usize {
        self.data.len() / BANDS
    }

    pub fn duration_sec(&self) -> f64 {
        self.frames() as f64 / FPS
    }

    fn slice(&self, start: usize, len: usize) -> &[f32] {
        &self.data[start * BANDS..(start + len) * BANDS]
    }

    /// Averages `factor` consecutive frames; the coarse search runs on this.
    fn pooled(&self, factor: usize) -> Features {
        let frames = self.frames() / factor;
        let mut data = vec![0f32; frames * BANDS];
        for f in 0..frames {
            for k in 0..factor {
                let src = (f * factor + k) * BANDS;
                for b in 0..BANDS {
                    data[f * BANDS + b] += self.data[src + b];
                }
            }
            for b in 0..BANDS {
                data[f * BANDS + b] /= factor as f32;
            }
        }
        Features { data }
    }

    /// Resamples a sequence recorded at `ratio` external seconds per reference second onto the
    /// reference clock.
    fn stretched(&self, ratio: f64) -> Features {
        if (ratio - 1.0).abs() < 1e-9 || self.frames() < 2 {
            return self.clone();
        }
        let frames_out = (self.frames() as f64 / ratio) as usize;
        let last = self.frames() - 2;
        let mut data = vec![0f32; frames_out * BANDS];
        for f in 0..frames_out {
            let src = f as f64 * ratio;
            let i0 = (src as usize).min(last);
            let frac = (src - i0 as f64).clamp(0.0, 1.0) as f32;
            for b in 0..BANDS {
                let a = self.data[i0 * BANDS + b];
                let c = self.data[(i0 + 1) * BANDS + b];
                data[f * BANDS + b] = a + (c - a) * frac;
            }
        }
        Features { data }
    }
}

/// Streams mono PCM into features without holding the whole track in memory.
pub struct FeatureExtractor {
    window: Vec<f32>,
    bins: [(usize, usize); BANDS],
    fft: std::sync::Arc<dyn realfft::RealToComplex<f32>>,
    input: Vec<f32>,
    spectrum: Vec<Complex<f32>>,
    pending: Vec<f32>,
    cursor: usize,
    prev: [f32; BANDS],
    started: bool,
    raw: Vec<f32>,
}

impl Default for FeatureExtractor {
    fn default() -> Self {
        Self::new()
    }
}

impl FeatureExtractor {
    pub fn new() -> Self {
        let mut planner = RealFftPlanner::<f32>::new();
        let fft = planner.plan_fft_forward(NFFT);
        let window = (0..NFFT)
            .map(|i| {
                let x = std::f32::consts::PI * 2.0 * i as f32 / (NFFT - 1) as f32;
                0.5 - 0.5 * x.cos()
            })
            .collect();
        let bin_hz = PCM_RATE as f64 / NFFT as f64;
        let (lo, hi) = (100f64, 3600f64);
        let mut bins = [(0usize, 0usize); BANDS];
        for (i, slot) in bins.iter_mut().enumerate() {
            let f0 = lo * (hi / lo).powf(i as f64 / BANDS as f64);
            let f1 = lo * (hi / lo).powf((i + 1) as f64 / BANDS as f64);
            let b0 = (f0 / bin_hz).round() as usize;
            let b1 = ((f1 / bin_hz).round() as usize).max(b0 + 1);
            *slot = (b0, b1.min(NFFT / 2));
        }
        FeatureExtractor {
            input: fft.make_input_vec(),
            spectrum: fft.make_output_vec(),
            fft,
            window,
            bins,
            pending: Vec::new(),
            cursor: 0,
            prev: [0f32; BANDS],
            started: false,
            raw: Vec::new(),
        }
    }

    pub fn push(&mut self, pcm: &[f32]) {
        self.pending.extend_from_slice(pcm);
        while self.pending.len() - self.cursor >= NFFT {
            let frame = &self.pending[self.cursor..self.cursor + NFFT];
            for (dst, (&s, &w)) in self.input.iter_mut().zip(frame.iter().zip(&self.window)) {
                *dst = s * w;
            }
            if self
                .fft
                .process(&mut self.input, &mut self.spectrum)
                .is_ok()
            {
                for (b, &(b0, b1)) in self.bins.iter().enumerate() {
                    let energy: f32 = self.spectrum[b0..b1].iter().map(|c| c.norm_sqr()).sum();
                    let level = (energy + 1e-7).ln();
                    let onset = if self.started {
                        (level - self.prev[b]).max(0.0)
                    } else {
                        0.0
                    };
                    self.prev[b] = level;
                    self.raw.push(onset);
                }
                self.started = true;
            }
            self.cursor += HOP;
        }
        if self.cursor > 1 << 16 {
            self.pending.drain(..self.cursor);
            self.cursor = 0;
        }
    }

    /// Normalises each band to zero mean and unit variance so loud bands do not dominate.
    pub fn finish(self) -> Features {
        let mut data = self.raw;
        let frames = data.len() / BANDS;
        data.truncate(frames * BANDS);
        if frames == 0 {
            return Features { data };
        }
        for b in 0..BANDS {
            let mut sum = 0f64;
            let mut sq = 0f64;
            for f in 0..frames {
                let v = data[f * BANDS + b] as f64;
                sum += v;
                sq += v * v;
            }
            let mean = sum / frames as f64;
            let std = (sq / frames as f64 - mean * mean).max(0.0).sqrt().max(1e-9);
            for f in 0..frames {
                let v = &mut data[f * BANDS + b];
                *v = ((*v as f64 - mean) / std) as f32;
            }
        }
        Features { data }
    }
}

#[cfg(test)]
fn features_from_pcm(pcm: &[f32]) -> Features {
    let mut extractor = FeatureExtractor::new();
    extractor.push(pcm);
    extractor.finish()
}

/// Cross-correlates reference windows against one whole external sequence.
struct GlobalCorrelator {
    n: usize,
    frames: usize,
    spectra: Vec<Vec<Complex<f32>>>,
    energy: Vec<f64>,
    planner: RealFftPlanner<f32>,
}

impl GlobalCorrelator {
    fn new(ext: &Features, max_window: usize) -> Self {
        let frames = ext.frames();
        let n = (frames + max_window + 1).next_power_of_two();
        let mut planner = RealFftPlanner::<f32>::new();
        let fwd = planner.plan_fft_forward(n);
        let mut spectra = Vec::with_capacity(BANDS);
        let mut input = fwd.make_input_vec();
        for b in 0..BANDS {
            input.iter_mut().for_each(|v| *v = 0.0);
            for f in 0..frames {
                input[f] = ext.data[f * BANDS + b];
            }
            let mut out = fwd.make_output_vec();
            let _ = fwd.process(&mut input, &mut out);
            spectra.push(out);
        }
        GlobalCorrelator {
            n,
            frames,
            spectra,
            energy: energy_prefix(ext),
            planner,
        }
    }

    /// Normalised correlation for every lag at which the window fits inside the sequence.
    fn ncc(&mut self, window: &[f32]) -> Vec<f32> {
        let w = window.len() / BANDS;
        if w == 0 || w > self.frames {
            return Vec::new();
        }
        let fwd = self.planner.plan_fft_forward(self.n);
        let inv = self.planner.plan_fft_inverse(self.n);
        let mut acc = vec![Complex::new(0f32, 0f32); self.n / 2 + 1];
        let mut input = fwd.make_input_vec();
        let mut out = fwd.make_output_vec();
        for b in 0..BANDS {
            input.iter_mut().for_each(|v| *v = 0.0);
            for t in 0..w {
                input[t] = window[t * BANDS + b];
            }
            if fwd.process(&mut input, &mut out).is_err() {
                return Vec::new();
            }
            for (a, (e, x)) in acc.iter_mut().zip(self.spectra[b].iter().zip(&out)) {
                *a += e * x.conj();
            }
        }
        acc[0].im = 0.0;
        if let Some(last) = acc.last_mut() {
            last.im = 0.0;
        }
        let mut corr = inv.make_output_vec();
        if inv.process(&mut acc, &mut corr).is_err() {
            return Vec::new();
        }
        normalise(
            &corr[..self.frames - w + 1],
            &self.energy,
            window,
            self.n as f32,
        )
    }
}

fn energy_prefix(features: &Features) -> Vec<f64> {
    let frames = features.frames();
    let mut prefix = Vec::with_capacity(frames + 1);
    prefix.push(0.0);
    let mut acc = 0f64;
    for f in 0..frames {
        acc += features.data[f * BANDS..(f + 1) * BANDS]
            .iter()
            .map(|&v| (v as f64) * (v as f64))
            .sum::<f64>();
        prefix.push(acc);
    }
    prefix
}

fn normalise(corr: &[f32], energy: &[f64], window: &[f32], fft_len: f32) -> Vec<f32> {
    let w = window.len() / BANDS;
    let wn = window
        .iter()
        .map(|&v| (v as f64) * (v as f64))
        .sum::<f64>()
        .sqrt();
    corr.iter()
        .enumerate()
        .map(|(lag, &c)| {
            let local = (energy[lag + w] - energy[lag]).max(1e-9).sqrt();
            ((c / fft_len) as f64 / (local * wn).max(1e-9)) as f32
        })
        .collect()
}

/// Normalised correlation for lags `center - radius ..= center + radius` only.
fn local_ncc(
    ext: &Features,
    energy: &[f64],
    window: &[f32],
    center: isize,
    radius: usize,
    planner: &mut RealFftPlanner<f32>,
) -> Option<(Vec<f32>, usize)> {
    let w = window.len() / BANDS;
    let frames = ext.frames();
    if w == 0 || frames < w {
        return None;
    }
    let lo = (center - radius as isize).max(0) as usize;
    let hi = (center + radius as isize).min((frames - w) as isize);
    if hi < lo as isize {
        return None;
    }
    let hi = hi as usize;
    let seg_len = hi - lo + w;
    let n = (seg_len + w).next_power_of_two();
    let fwd = planner.plan_fft_forward(n);
    let inv = planner.plan_fft_inverse(n);
    let mut acc = vec![Complex::new(0f32, 0f32); n / 2 + 1];
    let mut a_in = fwd.make_input_vec();
    let mut b_in = fwd.make_input_vec();
    let mut a_out = fwd.make_output_vec();
    let mut b_out = fwd.make_output_vec();
    for b in 0..BANDS {
        a_in.iter_mut().for_each(|v| *v = 0.0);
        b_in.iter_mut().for_each(|v| *v = 0.0);
        for t in 0..seg_len {
            a_in[t] = ext.data[(lo + t) * BANDS + b];
        }
        for t in 0..w {
            b_in[t] = window[t * BANDS + b];
        }
        if fwd.process(&mut a_in, &mut a_out).is_err()
            || fwd.process(&mut b_in, &mut b_out).is_err()
        {
            return None;
        }
        for (a, (x, y)) in acc.iter_mut().zip(a_out.iter().zip(&b_out)) {
            *a += x * y.conj();
        }
    }
    acc[0].im = 0.0;
    if let Some(last) = acc.last_mut() {
        last.im = 0.0;
    }
    let mut corr = inv.make_output_vec();
    inv.process(&mut acc, &mut corr).ok()?;
    let local_energy = &energy[lo..];
    Some((
        normalise(&corr[..hi - lo + 1], local_energy, window, n as f32),
        lo,
    ))
}

#[derive(Clone, Copy, Debug)]
struct Peak {
    lag: f64,
    best: f32,
    second: f32,
    z: f32,
}

fn peak(ncc: &[f32], exclusion: usize) -> Option<Peak> {
    if ncc.len() < 3 {
        return None;
    }
    let (k, &best) = ncc
        .iter()
        .enumerate()
        .max_by(|a, b| a.1.partial_cmp(b.1).unwrap_or(std::cmp::Ordering::Equal))?;
    let n = ncc.len() as f64;
    let mean = ncc.iter().map(|&v| v as f64).sum::<f64>() / n;
    let var = ncc.iter().map(|&v| (v as f64 - mean).powi(2)).sum::<f64>() / n;
    let z = ((best as f64 - mean) / var.sqrt().max(1e-12)) as f32;
    let second = ncc
        .iter()
        .enumerate()
        .filter(|(i, _)| i.abs_diff(k) > exclusion)
        .map(|(_, &v)| v)
        .fold(f32::MIN, f32::max);
    let mut lag = k as f64;
    if k > 0 && k + 1 < ncc.len() {
        let (a, b, c) = (ncc[k - 1] as f64, best as f64, ncc[k + 1] as f64);
        let den = a - 2.0 * b + c;
        if den < 0.0 {
            lag += (0.5 * (a - c) / den).clamp(-0.5, 0.5);
        }
    }
    Some(Peak {
        lag,
        best,
        second: second.max(0.0),
        z,
    })
}

/// A decoded stretch of the reference. A local file is one clip covering the whole film; a
/// network source contributes evenly spaced clips.
pub struct RefClip {
    pub start_sec: f64,
    pub features: Features,
}

impl RefClip {
    fn window_at(&self, sec: f64, len_frames: usize) -> Option<&[f32]> {
        let start = ((sec - self.start_sec) * FPS).round();
        if start < 0.0 {
            return None;
        }
        let start = start as usize;
        (start + len_frames <= self.features.frames())
            .then(|| self.features.slice(start, len_frames))
    }
}

fn window_at(clips: &[RefClip], sec: f64, len_frames: usize) -> Option<&[f32]> {
    clips
        .iter()
        .find_map(|clip| clip.window_at(sec, len_frames))
}

#[derive(Clone, Copy, Debug, PartialEq, serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Anchor {
    /// Centre of the reference window.
    pub ref_sec: f64,
    /// External time (on the stretched clock) minus reference time.
    pub offset: f64,
    pub ncc: f32,
    pub z: f32,
}

#[derive(Clone, Debug, PartialEq, serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Segment {
    pub start_sec: f64,
    pub end_sec: f64,
    /// External seconds per reference second.
    pub speed: f64,
    /// External time at reference time zero: `ext = speed * ref + intercept`.
    pub intercept: f64,
    pub anchors: usize,
    pub rms_ms: f64,
}

impl Segment {
    pub fn ext_at(&self, ref_sec: f64) -> f64 {
        self.speed * ref_sec + self.intercept
    }
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub enum Verdict {
    /// The external track is this film; it was synced throughout.
    Match,
    /// The film matches in places only, typically a different cut.
    Partial,
    /// Nothing reliable matched: it is probably another film.
    Mismatch,
}

#[derive(Clone, Debug, serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Alignment {
    pub ratio: f64,
    /// Where the coarse search placed the external track, on the stretched clock; the tracking
    /// starts from it.
    pub start_offset: f64,
    pub segments: Vec<Segment>,
    /// Every window the tracking matched, including those no segment kept.
    pub anchors: Vec<Anchor>,
    pub windows: usize,
    pub matched: usize,
    pub median_z: f32,
    pub verdict: Verdict,
}

impl Alignment {
    /// Overall offset at the film's midpoint, in seconds (positive: the external audio runs late).
    pub fn headline_offset(&self, ref_duration: f64) -> f64 {
        let mid = ref_duration / 2.0;
        self.segments
            .iter()
            .find(|s| s.start_sec <= mid && mid < s.end_sec)
            .or_else(|| self.segments.iter().max_by_key(|s| s.anchors))
            .map(|s| s.ext_at(mid) - mid)
            .unwrap_or(0.0)
    }

    /// Reference times the tracking matched where no segment agrees: a stretch backed by too few
    /// windows to become a segment, so the segment around it gives it another stretch's audio.
    ///
    /// A tracking window centred within half its length of a cut holds the film on both sides of
    /// it, so whatever it matched says nothing about either.
    pub fn stray_anchors(&self) -> Vec<f64> {
        let last = self.segments.len().saturating_sub(1);
        let cuts: Vec<f64> = self.segments[..last]
            .iter()
            .map(|s| s.end_sec)
            .chain(self.segments.iter().skip(1).map(|s| s.start_sec))
            .collect();
        self.anchors
            .iter()
            .filter(|a| {
                if cuts
                    .iter()
                    .any(|c| (a.ref_sec - c).abs() < TRACK_WINDOW_SEC / 2.0)
                {
                    return false;
                }
                let ext = self.ratio * (a.ref_sec + a.offset);
                !self.segments.iter().any(|s| {
                    (s.start_sec..s.end_sec).contains(&a.ref_sec)
                        && (s.ext_at(a.ref_sec) - ext).abs() <= STRAY_TOLERANCE_SEC
                })
            })
            .map(|a| a.ref_sec)
            .collect()
    }
}

fn speed_candidates() -> [f64; 7] {
    let film = 24000.0 / 1001.0;
    [
        1.0,
        25.0 / film,
        film / 25.0,
        25.0 / 24.0,
        24.0 / 25.0,
        24.0 / film,
        film / 24.0,
    ]
}

fn coarse_probes(clips: &[RefClip], ref_duration: f64, window_sec: f64) -> Vec<f64> {
    let mut probes: Vec<f64> = [0.15, 0.35, 0.55, 0.75]
        .iter()
        .map(|f| ref_duration * f)
        .filter(|&t| window_at(clips, t, (window_sec * FPS) as usize).is_some())
        .collect();
    if probes.len() < 2 {
        // Network clips may be shorter than the coarse window; probe the start of each clip instead.
        probes = clips
            .iter()
            .filter(|c| c.features.duration_sec() >= window_sec)
            .map(|c| c.start_sec)
            .collect();
    }
    probes
}

struct Coarse {
    ratio: f64,
    offset: f64,
    score: f32,
    ext: Features,
}

fn coarse(
    clips: &[RefClip],
    ref_duration: f64,
    ext_raw: &Features,
    progress: &mut dyn FnMut(f32),
) -> Option<Coarse> {
    let window_sec = clips
        .iter()
        .map(|c| c.features.duration_sec())
        .fold(0.0, f64::max)
        .min(COARSE_WINDOW_SEC);
    if window_sec < 8.0 {
        return None;
    }
    let probes = coarse_probes(clips, ref_duration, window_sec);
    if probes.is_empty() {
        return None;
    }
    let pooled_fps = FPS / COARSE_POOL as f64;
    let w_full = (window_sec * FPS) as usize;
    let w_pooled = w_full / COARSE_POOL;
    let mut best: Option<Coarse> = None;
    let candidates = speed_candidates();
    for (ci, &ratio) in candidates.iter().enumerate() {
        progress(ci as f32 / candidates.len() as f32);
        let ext = ext_raw.stretched(ratio);
        let pooled = ext.pooled(COARSE_POOL);
        if pooled.frames() <= w_pooled {
            continue;
        }
        let mut correlator = GlobalCorrelator::new(&pooled, w_pooled);
        let mut hits = Vec::new();
        for &p in &probes {
            let Some(window) = window_at(clips, p, w_full) else {
                continue;
            };
            let window = Features {
                data: window.to_vec(),
            }
            .pooled(COARSE_POOL);
            let ncc = correlator.ncc(&window.data);
            if let Some(pk) = peak(&ncc, (2.0 * pooled_fps) as usize) {
                hits.push((p, pk.lag / pooled_fps - p, pk.z));
            }
        }
        let Some((score, offset)) = consistent_offset(&hits) else {
            continue;
        };
        if best.as_ref().is_none_or(|b| score > b.score) {
            best = Some(Coarse {
                ratio,
                offset,
                score,
                ext,
            });
        }
        // A clear same-speed match makes the speed-changed alternatives pointless.
        if ratio == 1.0 && hits.len() >= 3 && score > 25.0 * (hits.len() as f32 * 0.6) {
            break;
        }
    }
    best
}

/// The right speed puts every probe at (nearly) the same offset, while a neighbouring speed still
/// correlates inside short windows but walks the offset steadily away. The score is the summed
/// strength of the largest group of probes that agree, allowing a little clock drift between them.
fn consistent_offset(hits: &[(f64, f64, f32)]) -> Option<(f32, f64)> {
    let mut best: Option<(f32, f64)> = None;
    for &(ti, oi, _) in hits {
        let members: Vec<&(f64, f64, f32)> = hits
            .iter()
            .filter(|&&(tj, oj, _)| (oi - oj).abs() <= 0.12 + 3e-4 * (ti - tj).abs())
            .collect();
        let score: f32 = members.iter().map(|m| m.2).sum();
        if best.is_none_or(|b| score > b.0) {
            let mut offsets: Vec<f64> = members.iter().map(|m| m.1).collect();
            best = Some((score, median_f64(&mut offsets)));
        }
    }
    best
}

fn median_f32(values: &mut [f32]) -> f32 {
    if values.is_empty() {
        return 0.0;
    }
    values.sort_by(|a, b| a.partial_cmp(b).unwrap_or(std::cmp::Ordering::Equal));
    values[values.len() / 2]
}

fn median_f64(values: &mut [f64]) -> f64 {
    if values.is_empty() {
        return 0.0;
    }
    values.sort_by(|a, b| a.partial_cmp(b).unwrap_or(std::cmp::Ordering::Equal));
    values[values.len() / 2]
}

/// Reference windows tracked across the film: every [`TRACK_STEP_SEC`] inside each clip, as
/// `(start second, window frames, clip)`.
fn track_positions(clips: &[RefClip]) -> Vec<(f64, usize, usize)> {
    let full = (TRACK_WINDOW_SEC * FPS) as usize;
    let min = (8.0 * FPS) as usize;
    let mut out = Vec::new();
    for (ci, clip) in clips.iter().enumerate() {
        let frames = clip.features.frames();
        if frames < min {
            continue;
        }
        let len = full.min(frames);
        let mut start = 0usize;
        while start + len <= frames {
            out.push((clip.start_sec + start as f64 / FPS, len, ci));
            start += (TRACK_STEP_SEC * FPS) as usize;
        }
    }
    out.sort_by(|a, b| a.0.partial_cmp(&b.0).unwrap_or(std::cmp::Ordering::Equal));
    out
}

fn track(
    clips: &[RefClip],
    ext: &Features,
    start_offset: f64,
    progress: &mut dyn FnMut(f32),
) -> (Vec<Anchor>, usize) {
    let positions = track_positions(clips);
    let energy = energy_prefix(ext);
    let mut planner = RealFftPlanner::<f32>::new();
    let pooled = ext.pooled(COARSE_POOL);
    let mut global: Option<GlobalCorrelator> = None;
    let pooled_fps = FPS / COARSE_POOL as f64;
    let mut anchors = Vec::new();
    let mut estimate = start_offset;
    let total = positions.len();
    for (i, &(pos, len, ci)) in positions.iter().enumerate() {
        if i % 16 == 0 {
            progress(i as f32 / total.max(1) as f32);
        }
        let Some(window) = clips[ci].window_at(pos, len) else {
            continue;
        };
        let centre = ((pos + estimate) * FPS).round() as isize;
        let mut found = None;
        if let Some((ncc, lo)) = local_ncc(
            ext,
            &energy,
            window,
            centre,
            (TRACK_RADIUS_SEC * FPS) as usize,
            &mut planner,
        ) {
            if ncc.len() > 50 {
                if let Some(pk) = peak(&ncc, (1.5 * FPS) as usize) {
                    if pk.z > 7.0 && pk.best > 0.06 && pk.best > 1.25 * pk.second {
                        found = Some(((lo as f64 + pk.lag) / FPS - pos, pk));
                    }
                }
            }
        }
        if found.is_none() {
            // Lost the track (an advert, a cut scene): search the whole external sequence.
            let correlator = global.get_or_insert_with(|| {
                GlobalCorrelator::new(&pooled, (TRACK_WINDOW_SEC * pooled_fps) as usize + 1)
            });
            let pooled_window = Features {
                data: window.to_vec(),
            }
            .pooled(COARSE_POOL);
            let ncc = correlator.ncc(&pooled_window.data);
            if let Some(pk) = peak(&ncc, (2.0 * pooled_fps) as usize) {
                if pk.z > 9.0 && pk.best > 0.08 && pk.best > 1.5 * pk.second {
                    // Refine at full resolution around the coarse hit.
                    let centre = (pk.lag * COARSE_POOL as f64).round() as isize;
                    if let Some((ncc, lo)) = local_ncc(
                        ext,
                        &energy,
                        window,
                        centre,
                        (0.5 * FPS) as usize,
                        &mut planner,
                    ) {
                        if let Some(fine) = peak(&ncc, (0.25 * FPS) as usize) {
                            found = Some((
                                (lo as f64 + fine.lag) / FPS - pos,
                                Peak { z: pk.z, ..fine },
                            ));
                        }
                    }
                }
            }
        }
        if let Some((offset, pk)) = found {
            let half = len as f64 / FPS / 2.0;
            anchors.push(Anchor {
                ref_sec: pos + half,
                offset,
                ncc: pk.best,
                z: pk.z,
            });
            estimate = offset;
        }
    }
    (anchors, total)
}

/// Weighted least squares `offset = c0 + c1 * (t - tm)`; returns (c0, c1, tm).
fn fit(points: &[Anchor], fixed_slope: Option<f64>) -> (f64, f64, f64) {
    let wsum: f64 = points.iter().map(|p| p.z as f64).sum::<f64>().max(1e-9);
    let tm = points.iter().map(|p| p.ref_sec * p.z as f64).sum::<f64>() / wsum;
    let om = points.iter().map(|p| p.offset * p.z as f64).sum::<f64>() / wsum;
    if let Some(slope) = fixed_slope {
        return (om, slope, tm);
    }
    if points.len() < 3 {
        return (om, 0.0, tm);
    }
    let mut num = 0.0;
    let mut den = 0.0;
    for p in points {
        let w = p.z as f64;
        num += w * (p.ref_sec - tm) * (p.offset - om);
        den += w * (p.ref_sec - tm).powi(2);
    }
    let slope = if den > 1e-9 { num / den } else { 0.0 };
    (om, slope, tm)
}

fn predict(points: &[Anchor], t: f64) -> f64 {
    let (c0, c1, tm) = fit(points, None);
    c0 + c1 * (t - tm)
}

/// Groups consecutive anchors that agree on one linear mapping.
///
/// Dense anchors (a whole local file) resolve reel-change steps of a few tens of milliseconds.
/// Sparse anchors (network clips minutes apart) cannot tell such a step from drift, so only real
/// cuts split them.
fn group(anchors: &[Anchor]) -> Vec<Vec<Anchor>> {
    let mut gaps: Vec<f64> = anchors
        .windows(2)
        .map(|w| w[1].ref_sec - w[0].ref_sec)
        .collect();
    let tolerance = if median_f64(&mut gaps) > 60.0 {
        0.15
    } else {
        SEGMENT_TOLERANCE_SEC
    };
    let mut groups: Vec<Vec<Anchor>> = Vec::new();
    let mut current: Vec<Anchor> = Vec::new();
    let mut pending: Vec<Anchor> = Vec::new();
    for &a in anchors {
        if current.is_empty() {
            current.push(a);
            continue;
        }
        if (a.offset - predict(&current, a.ref_sec)).abs() <= tolerance {
            current.push(a);
            pending.clear();
            continue;
        }
        pending.push(a);
        let agree = pending.len() >= 2
            && (pending[pending.len() - 1].offset - pending[pending.len() - 2].offset).abs()
                <= tolerance;
        if agree {
            if current.len() >= 2 {
                groups.push(std::mem::take(&mut current));
            }
            current = std::mem::take(&mut pending);
        } else if pending.len() > 3 {
            pending.drain(..pending.len() - 2);
        }
    }
    if current.len() >= 2 {
        groups.push(current);
    }
    groups
}

fn span(points: &[Anchor]) -> f64 {
    match (points.first(), points.last()) {
        (Some(a), Some(b)) => b.ref_sec - a.ref_sec,
        _ => 0.0,
    }
}

struct Fitted {
    points: Vec<Anchor>,
    c0: f64,
    c1: f64,
    tm: f64,
}

impl Fitted {
    fn offset_at(&self, t: f64) -> f64 {
        self.c0 + self.c1 * (t - self.tm)
    }
}

/// The segments, and the clock drift short ones borrow.
fn clean_groups(groups: Vec<Vec<Anchor>>) -> (Vec<Fitted>, f64) {
    // Drop groups too small to trust, and groups whose slope is not a plausible clock drift.
    let mut kept: Vec<Vec<Anchor>> = groups
        .into_iter()
        .filter(|g| g.len() >= 3 && (g.len() >= 5 || span(g) >= 30.0))
        .filter(|g| {
            let (_, slope, _) = fit(g, None);
            slope.abs() < 2e-3
        })
        .collect();
    // A segment must not jump backwards through the external track unless it is substantial:
    // credits music that also plays under the opening is the usual impostor.
    let mut monotonic: Vec<Vec<Anchor>> = Vec::new();
    for g in kept.drain(..) {
        if let Some(prev) = monotonic.last() {
            let prev_end = prev.last().map(|a| a.ref_sec + a.offset).unwrap_or(0.0);
            let this_start = g.first().map(|a| a.ref_sec + a.offset).unwrap_or(0.0);
            if this_start < prev_end - 5.0 && g.len() < 10 {
                continue;
            }
        }
        monotonic.push(g);
    }
    // Long segments reveal the real clock drift; short ones borrow it instead of fitting noise.
    let mut slopes: Vec<(f64, f64)> = monotonic
        .iter()
        .filter(|g| span(g) >= LONG_SEGMENT_SEC)
        .map(|g| (fit(g, None).1, g.len() as f64))
        .collect();
    let prior = weighted_median(&mut slopes).unwrap_or(0.0);
    let mut fitted: Vec<Fitted> = monotonic
        .into_iter()
        .map(|g| {
            let fixed = (span(&g) < LONG_SEGMENT_SEC).then_some(prior);
            let (c0, c1, tm) = fit(&g, fixed);
            Fitted {
                points: g,
                c0,
                c1,
                tm,
            }
        })
        .collect();
    // Neighbours that meet without a step are one segment.
    let mut merged: Vec<Fitted> = Vec::new();
    for f in fitted.drain(..) {
        if let Some(prev) = merged.last_mut() {
            let boundary = (prev.points.last().map(|a| a.ref_sec).unwrap_or(0.0)
                + f.points.first().map(|a| a.ref_sec).unwrap_or(0.0))
                / 2.0;
            if (prev.offset_at(boundary) - f.offset_at(boundary)).abs() < 0.015
                && (prev.c1 - f.c1).abs() < 3e-5
            {
                prev.points.extend(f.points);
                let fixed = (span(&prev.points) < LONG_SEGMENT_SEC).then_some(prior);
                let (c0, c1, tm) = fit(&prev.points, fixed);
                prev.c0 = c0;
                prev.c1 = c1;
                prev.tm = tm;
                continue;
            }
        }
        merged.push(f);
    }
    (merged, prior)
}

/// Fits `f` again without the windows that reach past `[start, end)`. A window holding film from
/// both sides of a cut matches somewhere between the two mappings: it helped find the cut, but in
/// the fit it tilts the segment's speed, by parts per million that add up to milliseconds over a
/// long segment when the anchors are as few as a streamed film's.
fn refit_inside(f: &mut Fitted, start: f64, end: f64, prior: f64) {
    let half = TRACK_WINDOW_SEC / 2.0;
    let inside: Vec<Anchor> = f
        .points
        .iter()
        .copied()
        .filter(|p| p.ref_sec - half >= start && p.ref_sec + half <= end)
        .collect();
    if inside.len() < 3 || inside.len() == f.points.len() {
        return;
    }
    let fixed = (span(&inside) < LONG_SEGMENT_SEC).then_some(prior);
    (f.c0, f.c1, f.tm) = fit(&inside, fixed);
}

fn weighted_median(values: &mut [(f64, f64)]) -> Option<f64> {
    if values.is_empty() {
        return None;
    }
    values.sort_by(|a, b| a.0.partial_cmp(&b.0).unwrap_or(std::cmp::Ordering::Equal));
    let total: f64 = values.iter().map(|v| v.1).sum();
    let mut acc = 0.0;
    for v in values.iter() {
        acc += v.1;
        if acc >= total / 2.0 {
            return Some(v.0);
        }
    }
    values.last().map(|v| v.0)
}

/// Per-band mean and standard deviation of feature frames.
fn band_stats<'a>(rows: impl Iterator<Item = &'a [f32]>) -> [(f64, f64); BANDS] {
    let (mut sum, mut sq, mut n) = ([0f64; BANDS], [0f64; BANDS], 0f64);
    for row in rows {
        for (b, &v) in row.iter().enumerate() {
            sum[b] += v as f64;
            sq[b] += v as f64 * v as f64;
        }
        n += 1.0;
    }
    std::array::from_fn(|b| {
        let mean = sum[b] / n.max(1.0);
        let var = (sq[b] / n.max(1.0) - mean * mean).max(0.0);
        (mean, var.sqrt().max(1e-6))
    })
}

/// How well a frame must match a mapping, as the sum over bands of standardised products, to be
/// played from it when looking for a scene the release replaced. A matching frame scores several;
/// one neither mapping explains averages zero.
const MIN_FRAME_MATCH: f64 = 0.5;
/// A replaced scene shorter than this is left to the hand-over: seconds neither side matches are
/// more likely dialogue alone, which the two languages do not share, and the dub's own lines
/// should play there rather than silence.
const MIN_REPLACED_SEC: f64 = 10.0;

/// Where mapping `a` hands over to mapping `b`, as `(end of a, start of b)`; between the two the
/// output is silent.
///
/// When the second mapping runs earlier through the external track, the external release lacks
/// that much of the film (a cut scene); the hand-over then leaves exactly that much silence rather
/// than replaying audio already heard. A long stretch of the film neither mapping matches (a scene
/// the release replaced with an advert) stays silent too.
///
/// Every frame of the film around the hand-over scores how well each mapping's external frame
/// matches it, and the split goes where the first mapping's frames before it and the second's
/// after it score most. Frames are scored alone, so a loud side cannot pull the cut across a quiet
/// one the way whole windows straddling it would.
fn boundary(clips: &[RefClip], ext: &Features, a: &Fitted, b: &Fitted) -> (f64, f64) {
    let lo = a.points.last().map(|p| p.ref_sec).unwrap_or(0.0);
    let hi = b.points.first().map(|p| p.ref_sec).unwrap_or(lo);
    let mid = (lo + hi) / 2.0;
    let missing = (a.offset_at(mid) - b.offset_at(mid)).max(0.0);
    let fallback = (mid - missing / 2.0, mid + missing / 2.0);
    let mapped = |f: &Fitted, t: f64| {
        let e = ((t + f.offset_at(t)) * FPS).round();
        (e >= 0.0 && (e as usize) < ext.frames()).then_some(e as usize)
    };
    let mut frames: Vec<(f64, &[f32], Option<usize>, Option<usize>)> = Vec::new();
    for clip in clips {
        let from = ((lo - 10.0 - clip.start_sec) * FPS).ceil().max(0.0) as usize;
        let to = (((hi + 10.0 - clip.start_sec) * FPS).floor() + 1.0)
            .clamp(0.0, clip.features.frames() as f64) as usize;
        for f in from..to {
            let t = clip.start_sec + f as f64 / FPS;
            frames.push((t, clip.features.slice(f, 1), mapped(a, t), mapped(b, t)));
        }
    }
    frames.sort_by(|x, y| x.0.total_cmp(&y.0));
    // Clips may overlap; each moment of the film counts once.
    frames.dedup_by(|later, earlier| later.0 - earlier.0 < 0.5 / FPS);
    if frames.len() < (2.0 * FPS) as usize {
        return fallback;
    }
    let xs = band_stats(frames.iter().map(|f| f.1));
    let score = |pick: fn(&(f64, &[f32], Option<usize>, Option<usize>)) -> Option<usize>| {
        let ys = band_stats(frames.iter().filter_map(pick).map(|e| ext.slice(e, 1)));
        frames
            .iter()
            .map(|f| {
                let Some(e) = pick(f) else {
                    return 0.0;
                };
                let y = ext.slice(e, 1);
                (0..BANDS)
                    .map(|b| {
                        (f.1[b] as f64 - xs[b].0) / xs[b].1 * (y[b] as f64 - ys[b].0) / ys[b].1
                    })
                    .sum::<f64>()
            })
            .collect::<Vec<f64>>()
    };
    let (sa, sb) = (score(|f| f.2), score(|f| f.3));
    let n = frames.len();
    // Frames before index `i` played from `a`, less `penalty` each.
    let before = |sa: &[f64], penalty: f64| {
        let mut out = vec![0.0; n + 1];
        for i in 0..n {
            out[i + 1] = out[i] + sa[i] - penalty;
        }
        out
    };
    // Frames from index `i` on played from `b`.
    let after = |sb: &[f64], penalty: f64| {
        let mut out = vec![0.0; n + 1];
        for i in (0..n).rev() {
            out[i] = out[i + 1] + sb[i] - penalty;
        }
        out
    };
    let end_of = |split: usize| match split {
        0 => frames[0].0,
        _ => frames[split - 1].0 + 1.0 / FPS,
    };

    let (a_score, b_score) = (before(&sa, 0.0), after(&sb, 0.0));
    let mut cut = (f64::MIN, fallback);
    for split in 0..=n {
        let end = end_of(split);
        let resume = split + frames[split..].partition_point(|f| f.0 < end + missing - 0.5 / FPS);
        let total = a_score[split] + b_score[resume];
        if total > cut.0 {
            cut = (total, (end, end + missing));
        }
    }

    // The same with any silence between the two, where a frame must match to be played.
    let (a_score, b_score) = (before(&sa, MIN_FRAME_MATCH), after(&sb, MIN_FRAME_MATCH));
    let start_of = |resume: usize| {
        if resume < n {
            frames[resume].0
        } else {
            end_of(n)
        }
    };
    let mut gap: Option<(f64, usize, usize)> = None;
    // The best end for `a` among those leaving `missing` before each start of `b`.
    let mut lead: Option<(f64, usize)> = None;
    let mut next = 0;
    for resume in 0..=n {
        while next <= resume && end_of(next) + missing <= start_of(resume) + 0.5 / FPS {
            if lead.is_none_or(|(score, _)| a_score[next] > score) {
                lead = Some((a_score[next], next));
            }
            next += 1;
        }
        let Some((score, split)) = lead else {
            continue;
        };
        let total = score + b_score[resume];
        if gap.is_none_or(|(best, _, _)| total > best) {
            gap = Some((total, split, resume));
        }
    }
    match gap {
        Some((_, split, resume))
            if start_of(resume) - end_of(split) - missing >= MIN_REPLACED_SEC =>
        {
            (end_of(split), start_of(resume))
        }
        _ => cut.1,
    }
}

/// Runs the whole analysis. `progress` receives 0..1.
pub fn analyze(
    clips: &[RefClip],
    ref_duration: f64,
    ext_raw: &Features,
    progress: &mut dyn FnMut(f32),
) -> Alignment {
    match coarse(clips, ref_duration, ext_raw, &mut |p| progress(p * 0.3)) {
        Some(coarse) => from_coarse(clips, ref_duration, &coarse, progress),
        None => Alignment {
            ratio: 1.0,
            start_offset: 0.0,
            segments: Vec::new(),
            anchors: Vec::new(),
            windows: 0,
            matched: 0,
            median_z: 0.0,
            verdict: Verdict::Mismatch,
        },
    }
}

/// Analyses `clips` again once more of a streamed film was decoded, at the speed and offset
/// `previous` found. The coarse search reads one window per clip, as long as the longest clip: a
/// few long stretches added to place the cuts would otherwise be the only windows it reads, and a
/// chance peak in one of them could pick another speed and refuse the dub.
///
/// The verdict stays the one the evenly spaced clips gave: the stretches added are the film's
/// hardest spots (cuts, scenes the dub lacks), not a fair sample of it.
pub fn reanalyze(
    clips: &[RefClip],
    ref_duration: f64,
    ext_raw: &Features,
    previous: &Alignment,
    progress: &mut dyn FnMut(f32),
) -> Alignment {
    let coarse = Coarse {
        ratio: previous.ratio,
        offset: previous.start_offset,
        score: 0.0,
        ext: ext_raw.stretched(previous.ratio),
    };
    progress(0.3);
    let next = from_coarse(clips, ref_duration, &coarse, progress);
    if next.segments.is_empty() {
        return previous.clone();
    }
    Alignment {
        verdict: previous.verdict,
        matched: previous.matched,
        windows: previous.windows,
        median_z: previous.median_z,
        ..next
    }
}

fn from_coarse(
    clips: &[RefClip],
    ref_duration: f64,
    coarse: &Coarse,
    progress: &mut dyn FnMut(f32),
) -> Alignment {
    let (anchors, windows) = track(clips, &coarse.ext, coarse.offset, &mut |p| {
        progress(0.3 + p * 0.6)
    });
    let (mut fitted, prior) = clean_groups(group(&anchors));
    if fitted.is_empty() {
        return Alignment {
            ratio: coarse.ratio,
            start_offset: coarse.offset,
            segments: Vec::new(),
            anchors,
            windows,
            matched: 0,
            median_z: 0.0,
            verdict: Verdict::Mismatch,
        };
    }
    // Segment i covers [starts[i], ends[i]); a gap between them stays silent.
    let mut starts = vec![0.0];
    let mut ends = Vec::with_capacity(fitted.len());
    for pair in fitted.windows(2) {
        let (end, start) = boundary(clips, &coarse.ext, &pair[0], &pair[1]);
        ends.push(end);
        starts.push(start);
    }
    ends.push(ref_duration);
    for (i, f) in fitted.iter_mut().enumerate() {
        refit_inside(f, starts[i], ends[i], prior);
    }
    progress(0.95);
    let mut segments = Vec::with_capacity(fitted.len());
    let mut matched = 0usize;
    let mut zs: Vec<f32> = Vec::new();
    for (i, f) in fitted.iter().enumerate() {
        // ext_stretched = t + c0 + c1 (t - tm); raw external time is that times the base ratio.
        let speed = coarse.ratio * (1.0 + f.c1);
        let intercept = coarse.ratio * (f.c0 - f.c1 * f.tm);
        let residuals: Vec<f64> = f
            .points
            .iter()
            .map(|p| p.offset - f.offset_at(p.ref_sec))
            .collect();
        let rms =
            (residuals.iter().map(|r| r * r).sum::<f64>() / residuals.len().max(1) as f64).sqrt();
        matched += f.points.len();
        zs.extend(f.points.iter().map(|p| p.z));
        segments.push(Segment {
            start_sec: starts[i],
            end_sec: ends[i],
            speed,
            intercept,
            anchors: f.points.len(),
            rms_ms: rms * 1000.0,
        });
    }
    let median_z = median_f32(&mut zs);
    let coverage = matched as f64 / windows.max(1) as f64;
    let verdict = if coverage >= 0.45 && median_z >= 12.0 {
        Verdict::Match
    } else if matched >= 6 && coverage >= 0.12 && median_z >= 10.0 {
        Verdict::Partial
    } else {
        Verdict::Mismatch
    };
    progress(1.0);
    Alignment {
        ratio: coarse.ratio,
        start_offset: coarse.offset,
        segments,
        anchors,
        windows,
        matched,
        median_z,
        verdict,
    }
}

/// Which of two neighbouring segments a stretch of the film follows.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Follows {
    First,
    Second,
    /// Its first half follows the first and its second half the second: the cut lies inside it.
    Across,
    /// Neither clearly: a quiet stretch, or one the external track lacks.
    Neither,
}

/// Correlation, band by band around each band's own mean, of the clip's `frames` with the
/// external track where `segment` places them. Frames are mapped one by one, so a segment's speed
/// is followed exactly.
fn mapped_ncc(clip: &RefClip, frames: Range<usize>, ext: &Features, segment: &Segment) -> f64 {
    let count = frames.len();
    let pairs: Vec<(usize, usize)> = frames
        .filter_map(|f| {
            let e = (segment.ext_at(clip.start_sec + f as f64 / FPS) * FPS).round();
            (e >= 0.0 && (e as usize) < ext.frames()).then_some((f, e as usize))
        })
        .collect();
    if pairs.len() < 2 || pairs.len() * 2 < count {
        return 0.0;
    }
    let x = |f: usize, b: usize| clip.features.data[f * BANDS + b] as f64;
    let y = |e: usize, b: usize| ext.data[e * BANDS + b] as f64;
    let n = pairs.len() as f64;
    let (mut mx, mut my) = ([0f64; BANDS], [0f64; BANDS]);
    for &(f, e) in &pairs {
        for b in 0..BANDS {
            mx[b] += x(f, b) / n;
            my[b] += y(e, b) / n;
        }
    }
    let (mut xy, mut xx, mut yy) = (0f64, 0f64, 0f64);
    for &(f, e) in &pairs {
        for b in 0..BANDS {
            let (dx, dy) = (x(f, b) - mx[b], y(e, b) - my[b]);
            xy += dx * dy;
            xx += dx * dx;
            yy += dy * dy;
        }
    }
    xy / (xx * yy).sqrt().max(1e-9)
}

/// Correlation a stretch needs with the external track to count as following a segment. The
/// right mapping of shared music and effects scores 0.2 and more; a wrong one stays near zero.
const FOLLOWS_MIN: f64 = 0.1;

/// Which of two neighbouring segments `clip` of the film follows, for placing a cut between them
/// where no reference clip was decoded (a streamed film is only sampled).
pub fn follows(clip: &RefClip, ext: &Features, first: &Segment, second: &Segment) -> Follows {
    let side = |frames: Range<usize>| {
        let a = mapped_ncc(clip, frames.clone(), ext, first);
        let b = mapped_ncc(clip, frames, ext, second);
        if a >= FOLLOWS_MIN && a >= 2.0 * b.max(0.0) {
            Follows::First
        } else if b >= FOLLOWS_MIN && b >= 2.0 * a.max(0.0) {
            Follows::Second
        } else {
            Follows::Neither
        }
    };
    let frames = clip.features.frames();
    match side(0..frames) {
        Follows::Neither
            if side(0..frames / 2) == Follows::First
                && side(frames / 2..frames) == Follows::Second =>
        {
            Follows::Across
        }
        whole => whole,
    }
}

/// One stretch of the output: reference `[ref_start, ref_end)` is filled from the external track
/// starting at `ext_start`, played at `speed` external seconds per reference second.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Piece {
    pub ref_start: f64,
    pub ref_end: f64,
    pub ext_start: f64,
    pub speed: f64,
}

/// Clips every segment to the external track's extent. Reference time no segment can fill stays
/// silent in the output.
pub fn pieces(alignment: &Alignment, ref_duration: f64, ext_duration: f64) -> Vec<Piece> {
    let mut out = Vec::new();
    for s in &alignment.segments {
        let mut t0 = s.start_sec.max(0.0);
        let mut t1 = s.end_sec.min(ref_duration);
        t0 = t0.max(-s.intercept / s.speed);
        t1 = t1.min((ext_duration - s.intercept) / s.speed);
        if t1 - t0 > 0.05 {
            out.push(Piece {
                ref_start: t0,
                ref_end: t1,
                ext_start: s.ext_at(t0),
                speed: s.speed,
            });
        }
    }
    out
}

/// The ffmpeg `-filter_complex` graph and per-input seek arguments that render `pieces` from the
/// external file into one track on the reference clock. Input `i` must be opened with
/// `inputs[i]` = (`-ss`, `-t`) before `-i <external file>`.
pub struct RenderGraph {
    pub inputs: Vec<(f64, f64)>,
    pub filter: String,
    pub duration: f64,
}

/// Relative error under which a speed is rendered as is: 36 microseconds over a three-hour film.
const SPEED_EXACT: f64 = 1e-9;
const RATE_MIN: u32 = 48000;
const RATE_MAX: u32 = 96000;

/// `speed` as `aresample=native,asetrate=played` stages, each playing `played / native` times as
/// fast. FFmpeg's `asetrate` takes whole hertz only (`asetrate=48003.36` plays at 48003, and a long
/// piece drifts by milliseconds), so the rate is first changed to one that makes the product whole.
/// A speed within a few parts per million of 1 needs two such stages: one step of a hertz at these
/// rates is already ten parts per million.
pub fn speed_stages(speed: f64) -> Vec<(u32, u32)> {
    let error = |stages: &[(u32, u32)]| {
        (stages
            .iter()
            .map(|&(n, p)| p as f64 / n as f64)
            .product::<f64>()
            - speed)
            .abs()
    };
    let mut single = (RATE_MIN, (RATE_MIN as f64 * speed).round() as u32);
    let mut single_err = f64::MAX;
    for native in RATE_MIN..=RATE_MAX {
        let played = (native as f64 * speed).round() as u32;
        let err = error(&[(native, played)]);
        if err < single_err {
            single = (native, played);
            single_err = err;
            if err < 1e-13 {
                break;
            }
        }
    }
    if single_err / speed < SPEED_EXACT {
        return vec![single];
    }
    let mut best = (vec![single], single_err);
    for native in RATE_MIN..=RATE_MAX {
        for played in [native - 1, native + 1] {
            // What the second stage still has to do, as one hertz up or down at some rate.
            let rest = speed * native as f64 / played as f64 - 1.0;
            if rest.abs() < 1e-15 {
                continue;
            }
            let ideal = 1.0 / rest.abs();
            for rate in [ideal.floor(), ideal.ceil()] {
                if !(RATE_MIN as f64..=RATE_MAX as f64).contains(&rate) {
                    continue;
                }
                let second = (
                    rate as u32,
                    if rest > 0.0 {
                        rate as u32 + 1
                    } else {
                        rate as u32 - 1
                    },
                );
                let stages = [(native, played), second];
                let err = error(&stages);
                if err < best.1 {
                    best = (stages.to_vec(), err);
                }
            }
        }
    }
    best.0
}

/// Input seeks land on whole multiples of this before a piece's first sample.
const SEEK_GRID_MS: i64 = 100;

/// Where to open the external file for a piece starting at `ext_start`: a whole-millisecond point
/// one grid step or more before it. FFmpeg trims a seek on the file's own timestamps, which
/// Matroska keeps in whole milliseconds, so a sub-millisecond `-ss` change does nothing. The rest
/// of the way is counted in samples inside the graph; a re-timed render keeps the same seek point,
/// so whatever error that seek carries stays put and the measured correction applies exactly.
fn seek_point(ext_start: f64) -> f64 {
    let ms = (ext_start.max(0.0) * 1000.0).floor() as i64;
    ((ms / SEEK_GRID_MS - 1).max(0) * SEEK_GRID_MS) as f64 / 1000.0
}

/// Every length is a whole number of output samples counted from the film's start, so neither the
/// rounding of one piece nor the millisecond timestamps of the external file can move the pieces
/// after it. `seeks` are the seek points of an earlier render of the same pieces: a re-timed
/// render reuses them, so it changes only the sample counts.
pub fn render_graph(
    pieces: &[Piece],
    stream_ordinal: u32,
    layout: &str,
    sample_rate: u32,
    keep_pitch: bool,
    seeks: Option<&[f64]>,
) -> Option<RenderGraph> {
    let rate = sample_rate as f64;
    let sample_at = |sec: f64| (sec.max(0.0) * rate).round() as u64;
    let mut inputs = Vec::new();
    let mut chains = Vec::new();
    let mut labels = String::new();
    let mut cursor = 0u64;
    for (i, p) in pieces.iter().enumerate() {
        let start = sample_at(p.ref_start).max(cursor);
        let end = sample_at(p.ref_end);
        if end <= start {
            continue;
        }
        if start > cursor {
            chains.push(format!(
                "anullsrc=r={sample_rate}:cl={layout},atrim=end_sample={}[g{i}]",
                start - cursor
            ));
            labels.push_str(&format!("[g{i}]"));
        }
        let samples = end - start;
        // Where the piece's first output sample sits in the external track, to the sample.
        let ext_start = (p.ext_start + (start as f64 / rate - p.ref_start) * p.speed).max(0.0);
        let input = inputs.len();
        let seek = seeks
            .and_then(|s| s.get(input))
            .copied()
            .filter(|&s| s <= ext_start && ext_start - s < 1.0)
            .unwrap_or_else(|| seek_point(ext_start));
        let lead = ext_start - seek;
        inputs.push((seek, lead + samples as f64 / rate * p.speed + 0.5));
        let same_speed = (p.speed - 1.0).abs() <= 1e-8;
        let stages = if same_speed || keep_pitch {
            Vec::new()
        } else {
            speed_stages(p.speed)
        };
        let first_rate = stages.first().map_or(sample_rate, |s| s.0);
        let skip = (lead * first_rate as f64).round() as u64;
        let mut chain = format!(
            "[{input}:a:{stream_ordinal}]aresample={first_rate},asetpts=N/SR/TB,atrim=start_sample={skip}"
        );
        if keep_pitch && !same_speed {
            chain.push_str(&format!(",atempo={:.9}", p.speed));
        }
        for (i, (native, played)) in stages.iter().enumerate() {
            if i > 0 {
                chain.push_str(&format!(",aresample={native}"));
            }
            chain.push_str(&format!(",asetrate={played}"));
        }
        if !stages.is_empty() {
            chain.push_str(&format!(",aresample={sample_rate}"));
        }
        // Timestamps from the sample count: the decoder's carry the container's millisecond
        // rounding, which `apad` and `atrim` would otherwise turn into a slightly wrong length.
        chain.push_str(&format!(
            ",aformat=sample_fmts=fltp:channel_layouts={layout},asetpts=N/SR/TB,apad=whole_len={samples},atrim=end_sample={samples}[p{i}]"
        ));
        chains.push(chain);
        labels.push_str(&format!("[p{i}]"));
        cursor = end;
    }
    if inputs.is_empty() {
        return None;
    }
    let count = labels.matches('[').count();
    chains.push(format!("{labels}concat=n={count}:v=0:a=1[out]"));
    Some(RenderGraph {
        inputs,
        filter: chains.join(";"),
        duration: cursor as f64 / rate,
    })
}

#[derive(Clone, Debug, Default)]
pub struct VerifyStats {
    pub windows: usize,
    pub median_ms: f64,
    pub p95_ms: f64,
    /// `(reference second, remaining error in ms)` per measured window; positive means the
    /// rendered track still runs late there.
    pub samples: Vec<(f64, f64)>,
}

impl VerifyStats {
    /// Lower is better: the 95th percentile error, with an unmeasured render ranked last.
    pub fn score(&self) -> f64 {
        if self.windows == 0 {
            f64::MAX
        } else {
            self.p95_ms
        }
    }
}

/// Smallest remaining error worth a second render, in seconds, by how precisely it was measured.
/// Below it, re-timing would only move the track by less than the measurement can tell.
const CORRECTION_MIN_SEC: f64 = 0.006;
const FINE_CORRECTION_MIN_SEC: f64 = 0.0005;
/// Waveform matches inside one piece further than this from their median are chance peaks.
const FINE_INLIER_SEC: f64 = 0.002;
/// Fewest waveform matches, and the least film between the first and last, that measure a piece's
/// drift: at a few hundredths of a millisecond each, four over two minutes pin it to a fraction of
/// a part per million.
const FINE_DRIFT_MIN_MATCHES: usize = 4;
const FINE_DRIFT_MIN_SPAN_SEC: f64 = 120.0;

/// How far a rendered piece is off: at reference time `t` it plays the film's moment `t` at
/// `t + at_start + drift * (t - ref_start)`.
#[derive(Clone, Copy, Debug, PartialEq)]
struct PieceError {
    at_start: f64,
    drift: f64,
}

/// The error of one piece from the waveform matches inside it. With enough of them across a long
/// piece the drift is measured too, so a speed that is off by a few parts per million is caught.
fn fine_error(p: &Piece, fine: &[(f64, f64)]) -> Option<PieceError> {
    let inside: Vec<(f64, f64)> = fine
        .iter()
        .filter(|s| s.0 >= p.ref_start && s.0 < p.ref_end)
        .map(|s| (s.0, s.1 / 1000.0))
        .collect();
    if inside.len() < 2 {
        return None;
    }
    let mut errors: Vec<f64> = inside.iter().map(|s| s.1).collect();
    let median = median_f64(&mut errors);
    let inliers: Vec<(f64, f64)> = inside
        .into_iter()
        .filter(|s| (s.1 - median).abs() <= FINE_INLIER_SEC)
        .collect();
    if inliers.len() < 2 {
        return None;
    }
    let em = inliers.iter().map(|s| s.1).sum::<f64>() / inliers.len() as f64;
    let span = inliers[inliers.len() - 1].0 - inliers[0].0;
    if inliers.len() >= FINE_DRIFT_MIN_MATCHES && span >= FINE_DRIFT_MIN_SPAN_SEC {
        // The median of the slopes between every two matches: a chance peak a fraction of a
        // millisecond off moves it far less than it would a least-squares line, and a streamed
        // film's piece may have only a handful of matches.
        let mut slopes: Vec<f64> = Vec::new();
        for (i, a) in inliers.iter().enumerate() {
            for b in &inliers[i + 1..] {
                if b.0 - a.0 >= FINE_DRIFT_MIN_SPAN_SEC / 4.0 {
                    slopes.push((b.1 - a.1) / (b.0 - a.0));
                }
            }
        }
        let drift = median_f64(&mut slopes);
        if !slopes.is_empty() && drift.abs() < 1e-4 {
            let mut at_start: Vec<f64> = inliers
                .iter()
                .map(|s| s.1 - drift * (s.0 - p.ref_start))
                .collect();
            return Some(PieceError {
                at_start: median_f64(&mut at_start),
                drift,
            });
        }
    }
    Some(PieceError {
        at_start: em,
        drift: 0.0,
    })
}

/// Re-times each piece by the error still measured inside it, so a render that came out a little
/// late or early (the analysis's frame resolution, an imprecise seek, a decoder delay) lands on the
/// film's clock. Waveform matches (`fine`) decide where a piece has them; elsewhere the envelope
/// check (`coarse`) does, and with no waveform match anywhere a piece with too few envelope
/// measurements of its own takes their overall median. Returns `None` when nothing needs to move.
pub fn correct_pieces(
    pieces: &[Piece],
    fine: &[(f64, f64)],
    coarse: &[(f64, f64)],
) -> Option<Vec<Piece>> {
    let mut all: Vec<f64> = coarse.iter().map(|s| s.1 / 1000.0).collect();
    let overall = (fine.is_empty() && all.len() >= 5).then(|| median_f64(&mut all));
    let mut changed = false;
    let mut out = Vec::with_capacity(pieces.len());
    for p in pieces {
        let length = p.ref_end - p.ref_start;
        let error = match fine_error(p, fine) {
            Some(e) => Some(e).filter(|e| {
                e.at_start.abs().max((e.at_start + e.drift * length).abs())
                    >= FINE_CORRECTION_MIN_SEC
            }),
            None => {
                let mut inside: Vec<f64> = coarse
                    .iter()
                    .filter(|s| s.0 >= p.ref_start && s.0 < p.ref_end)
                    .map(|s| s.1 / 1000.0)
                    .collect();
                let e = if inside.len() >= 3 {
                    Some(median_f64(&mut inside))
                } else {
                    overall
                };
                e.filter(|e| e.abs() >= CORRECTION_MIN_SEC)
                    .map(|e| PieceError {
                        at_start: e,
                        drift: 0.0,
                    })
            }
        };
        let Some(error) = error else {
            out.push(*p);
            continue;
        };
        // The film's moment `t` sits `speed * error(t)` further into the external track than the
        // piece read it from.
        let mut fixed = Piece {
            ext_start: p.ext_start + error.at_start * p.speed,
            speed: p.speed * (1.0 + error.drift),
            ..*p
        };
        if fixed.ext_start < 0.0 {
            // The external track does not reach back that far: start the piece later, silent before.
            fixed.ref_start -= fixed.ext_start / fixed.speed;
            fixed.ext_start = 0.0;
        }
        if fixed.ref_end - fixed.ref_start > 0.05 {
            out.push(fixed);
            changed = true;
        }
    }
    changed.then_some(out)
}

fn summarize(samples: Vec<(f64, f64)>) -> VerifyStats {
    if samples.is_empty() {
        return VerifyStats::default();
    }
    let mut errors: Vec<f64> = samples.iter().map(|s| s.1).collect();
    let mut abs: Vec<f64> = errors.iter().map(|e| e.abs()).collect();
    let median = median_f64(&mut errors);
    abs.sort_by(|a, b| a.partial_cmp(b).unwrap_or(std::cmp::Ordering::Equal));
    let p95 = abs[((abs.len() as f64 * 0.95) as usize).min(abs.len() - 1)];
    VerifyStats {
        windows: samples.len(),
        median_ms: median,
        p95_ms: p95,
        samples,
    }
}

/// Measures the remaining offset between the reference and a rendered track that should now be
/// on the same clock, on the onset envelopes: it sees errors up to a second and a half, to a few
/// milliseconds.
pub fn verify(clips: &[RefClip], ref_duration: f64, rendered: &Features) -> VerifyStats {
    let energy = energy_prefix(rendered);
    let mut planner = RealFftPlanner::<f32>::new();
    let w = (TRACK_WINDOW_SEC * FPS) as usize;
    let mut samples = Vec::new();
    let step = (ref_duration / 40.0).max(30.0);
    let mut pos = 20.0;
    let mut positions = Vec::new();
    while pos + TRACK_WINDOW_SEC < ref_duration {
        positions.push(pos);
        pos += step;
    }
    for clip in clips {
        positions.push(clip.start_sec);
    }
    for pos in positions {
        let Some(window) = window_at(clips, pos, w) else {
            continue;
        };
        let centre = (pos * FPS).round() as isize;
        let Some((ncc, lo)) = local_ncc(
            rendered,
            &energy,
            window,
            centre,
            (1.5 * FPS) as usize,
            &mut planner,
        ) else {
            continue;
        };
        if let Some(pk) = peak(&ncc, (0.5 * FPS) as usize) {
            if pk.z > 7.0 && pk.best > 0.06 {
                let half = TRACK_WINDOW_SEC / 2.0;
                samples.push((pos + half, ((lo as f64 + pk.lag) / FPS - pos) * 1000.0));
            }
        }
    }
    summarize(samples)
}

// ---------------------------------------------------------------------------------------------
// Waveform-level check

/// Length of each stretch of raw film audio the waveform check compares.
pub const FINE_TAP_SEC: f64 = 6.0;
/// How far either side of where it belongs the rendered track is searched.
pub const FINE_MARGIN_SEC: f64 = 0.25;
/// Peak-to-sidelobe ratio a waveform match needs. Chance peaks between unrelated stretches stay
/// below 6; music and effects shared with the film reach tens to hundreds.
const FINE_MIN_PSR: f64 = 8.0;
/// Fewest waveform matches that make the waveform check the one to report.
pub const FINE_MIN_WINDOWS: usize = 6;
const FINE_LOW_HZ: f64 = 60.0;
const FINE_HIGH_HZ: f64 = 3800.0;

/// Raw analysis PCM of the film from `start_sec`, kept for the waveform check.
pub struct PcmTap {
    pub start_sec: f64,
    pub pcm: Vec<f32>,
}

/// Where a decoded stretch `[start, start + len)` of the film keeps taps, on whole seconds from
/// `start` so every tap begins exactly on a sample. A whole film gets about 64; a short network
/// clip two.
pub fn fine_tap_starts(start: f64, len: f64) -> Vec<f64> {
    let (first, step) = if len >= 600.0 {
        (15.0, (len / 64.0).max(20.0).round())
    } else {
        (2.0, 14.0)
    };
    let mut out = Vec::new();
    let mut t = first;
    while t + FINE_TAP_SEC + 1.0 <= len {
        out.push(start + t);
        t += step;
    }
    out
}

/// Keeps raw PCM for chosen stretches of a decode as it streams past.
pub struct TapRecorder {
    ranges: Vec<(usize, usize)>,
    buffers: Vec<Vec<f32>>,
    seen: usize,
}

impl TapRecorder {
    /// `ranges` are `(start, length)` in seconds from the decode's first sample.
    pub fn new(ranges: &[(f64, f64)]) -> Self {
        let rate = PCM_RATE as f64;
        let ranges: Vec<(usize, usize)> = ranges
            .iter()
            .filter(|r| r.0 >= 0.0 && r.1 > 0.0)
            .map(|&(start, len)| {
                (
                    (start * rate).round() as usize,
                    (len * rate).round() as usize,
                )
            })
            .collect();
        let buffers = ranges.iter().map(|r| Vec::with_capacity(r.1)).collect();
        TapRecorder {
            ranges,
            buffers,
            seen: 0,
        }
    }

    pub fn push(&mut self, pcm: &[f32]) {
        let (from, to) = (self.seen, self.seen + pcm.len());
        for (&(start, len), buf) in self.ranges.iter().zip(self.buffers.iter_mut()) {
            let (lo, hi) = (start.max(from), (start + len).min(to));
            if lo < hi && buf.len() == lo - start {
                buf.extend_from_slice(&pcm[lo - from..hi - from]);
            }
        }
        self.seen = to;
    }

    /// Each stretch in order, `None` where the decode ended before it was complete.
    pub fn finish(self) -> Vec<Option<Vec<f32>>> {
        self.ranges
            .iter()
            .zip(self.buffers)
            .map(|(r, b)| (b.len() == r.1).then_some(b))
            .collect()
    }
}

/// Where the rendered track is read for each film tap: the tap widened by the search margin.
pub fn rendered_tap_ranges(taps: &[PcmTap]) -> Vec<(f64, f64)> {
    taps.iter()
        .map(|t| {
            (
                t.start_sec - FINE_MARGIN_SEC,
                t.pcm.len() as f64 / PCM_RATE as f64 + 2.0 * FINE_MARGIN_SEC,
            )
        })
        .collect()
}

/// Delay of the middle of `seg` against `reference` in seconds (positive: `seg` runs late), and the
/// peak-to-sidelobe ratio of the match. `seg` is `reference`'s span widened equally on both sides.
///
/// Generalised cross-correlation with phase transform: whitening every frequency to unit
/// magnitude keeps only timing, so what two mixes share (a dub keeps the film's music and effects)
/// adds up to one needle-sharp peak, while what differs (the dialogue) spreads into the floor.
fn gcc_phat(
    reference: &[f32],
    seg: &[f32],
    planner: &mut RealFftPlanner<f32>,
) -> Option<(f64, f64)> {
    let n = reference.len();
    if n < PCM_RATE as usize || seg.len() < n + 2 {
        return None;
    }
    let lags = seg.len() - n + 1;
    let level =
        |x: &[f32]| (x.iter().map(|&v| (v as f64).powi(2)).sum::<f64>() / x.len() as f64).sqrt();
    if level(reference) < 1e-4 || level(seg) < 1e-4 {
        return None;
    }
    let mean = |x: &[f32]| (x.iter().map(|&v| v as f64).sum::<f64>() / x.len() as f64) as f32;
    let size = (seg.len() + n).next_power_of_two();
    let fwd = planner.plan_fft_forward(size);
    let inv = planner.plan_fft_inverse(size);
    let mut r_in = fwd.make_input_vec();
    let (mr, ms) = (mean(reference), mean(seg));
    let last = (n - 1) as f32;
    for (i, (dst, &v)) in r_in.iter_mut().zip(reference).enumerate() {
        let w = 0.5 - 0.5 * (std::f32::consts::TAU * i as f32 / last).cos();
        *dst = (v - mr) * w;
    }
    let mut s_in = fwd.make_input_vec();
    for (dst, &v) in s_in.iter_mut().zip(seg) {
        *dst = v - ms;
    }
    let mut r_out = fwd.make_output_vec();
    let mut s_out = fwd.make_output_vec();
    fwd.process(&mut r_in, &mut r_out).ok()?;
    fwd.process(&mut s_in, &mut s_out).ok()?;
    let bin_hz = PCM_RATE as f64 / size as f64;
    let lo = (FINE_LOW_HZ / bin_hz).ceil() as usize;
    let hi = ((FINE_HIGH_HZ / bin_hz).floor() as usize).min(size / 2 - 1);
    let mut cross = vec![Complex::new(0f32, 0f32); size / 2 + 1];
    for k in lo..=hi {
        let x = s_out[k] * r_out[k].conj();
        let m = x.norm();
        if m > 1e-30 {
            cross[k] = x / m;
        }
    }
    let mut corr = inv.make_output_vec();
    inv.process(&mut cross, &mut corr).ok()?;
    let c = &corr[..lags];
    let (k, best) = c
        .iter()
        .copied()
        .enumerate()
        .max_by(|a, b| a.1.partial_cmp(&b.1).unwrap_or(std::cmp::Ordering::Equal))?;
    let guard = (0.002 * PCM_RATE as f64) as usize;
    let (mut sum, mut sq, mut count) = (0f64, 0f64, 0usize);
    for (i, &v) in c.iter().enumerate() {
        if i.abs_diff(k) > guard {
            sum += v as f64;
            sq += (v as f64).powi(2);
            count += 1;
        }
    }
    if count < 16 {
        return None;
    }
    let floor = sum / count as f64;
    let spread = (sq / count as f64 - floor * floor).max(0.0).sqrt();
    let psr = (best as f64 - floor) / spread.max(1e-12);
    let mut lag = k as f64;
    if k > 0 && k + 1 < lags {
        let (a, b, d) = (c[k - 1] as f64, best as f64, c[k + 1] as f64);
        let den = a - 2.0 * b + d;
        if den < 0.0 {
            lag += (0.5 * (a - d) / den).clamp(-0.5, 0.5);
        }
    }
    Some(((lag - (lags - 1) as f64 / 2.0) / PCM_RATE as f64, psr))
}

/// Waveform-level check of a render: each film tap against the rendered track around it. It
/// resolves a few hundredths of a millisecond where the envelopes resolve a few milliseconds, and
/// sees errors up to [`FINE_MARGIN_SEC`]. A tap without a clear peak (dialogue only, a scene the
/// dub lacks, silence) gives no sample.
pub fn verify_fine(taps: &[PcmTap], rendered: &[Option<Vec<f32>>]) -> VerifyStats {
    let mut planner = RealFftPlanner::<f32>::new();
    let mut samples = Vec::new();
    for (tap, seg) in taps.iter().zip(rendered) {
        let Some(seg) = seg else { continue };
        if let Some((lag, psr)) = gcc_phat(&tap.pcm, seg, &mut planner) {
            if psr >= FINE_MIN_PSR {
                let centre = tap.start_sec + tap.pcm.len() as f64 / PCM_RATE as f64 / 2.0;
                samples.push((centre, lag * 1000.0));
            }
        }
    }
    summarize(samples)
}

#[cfg(test)]
mod tests {
    use super::*;

    /// A deterministic pseudo-random "film": sparse onsets with music-like repetition.
    fn film(seconds: f64, seed: u64) -> Features {
        let frames = (seconds * FPS) as usize;
        let mut state = seed;
        let mut next = || {
            state ^= state << 13;
            state ^= state >> 7;
            state ^= state << 17;
            (state % 10_000) as f32 / 10_000.0
        };
        let mut data = vec![0f32; frames * BANDS];
        for f in 0..frames {
            for b in 0..BANDS {
                let r = next();
                data[f * BANDS + b] = if r > 0.93 { r * 4.0 } else { r * 0.2 };
            }
        }
        Features { data }
    }

    fn take(src: &Features, start_sec: f64, len_sec: f64) -> Features {
        let s = (start_sec * FPS) as usize;
        let n = ((len_sec * FPS) as usize).min(src.frames() - s);
        Features {
            data: src.slice(s, n).to_vec(),
        }
    }

    fn concat(parts: &[Features]) -> Features {
        Features {
            data: parts.iter().flat_map(|p| p.data.iter().copied()).collect(),
        }
    }

    fn noisy(src: &Features, seed: u64) -> Features {
        let noise = film(src.duration_sec() + 1.0, seed);
        Features {
            data: src
                .data
                .iter()
                .zip(&noise.data)
                .map(|(&a, &n)| a * 0.8 + n * 0.5)
                .collect(),
        }
    }

    #[test]
    fn finds_a_constant_offset_and_verifies_the_render_plan() {
        let reference = film(1800.0, 7);
        // External release starts 2.37 s later: it has extra audio before the film begins.
        let lead = film(2.37, 99);
        let ext = noisy(&concat(&[lead, take(&reference, 0.0, 1800.0)]), 3);
        let clips = [RefClip {
            start_sec: 0.0,
            features: reference.clone(),
        }];
        let al = analyze(&clips, 1800.0, &ext, &mut |_| {});
        assert_eq!(al.verdict, Verdict::Match);
        assert_eq!(al.segments.len(), 1, "{:?}", al.segments);
        let seg = &al.segments[0];
        assert!((seg.ext_at(900.0) - 902.37).abs() < 0.012, "{seg:?}");
        assert!((seg.speed - 1.0).abs() < 1e-4);
        let pieces = pieces(&al, 1800.0, ext.duration_sec());
        assert_eq!(pieces.len(), 1);
        assert!((pieces[0].ext_start - 2.37).abs() < 0.012, "{pieces:?}");
    }

    #[test]
    fn detects_pal_speed_and_cut_segments() {
        let reference = film(2400.0, 11);
        let film_rate = 24000.0 / 1001.0;
        let pal = 25.0 / film_rate;
        // External: an advert inserted at 1000 s, and the whole thing sped up to PAL.
        let advert = film(95.0, 5);
        let ext_film = concat(&[
            take(&reference, 0.0, 1000.0),
            advert,
            take(&reference, 1000.0, 1400.0),
        ]);
        let ext = noisy(&ext_film.stretched(pal), 21);
        let clips = [RefClip {
            start_sec: 0.0,
            features: reference,
        }];
        let al = analyze(&clips, 2400.0, &ext, &mut |_| {});
        assert_eq!(al.verdict, Verdict::Match, "{al:?}");
        assert!((al.ratio - 1.0 / pal).abs() < 1e-6, "ratio {}", al.ratio);
        assert_eq!(al.segments.len(), 2, "{:?}", al.segments);
        let (a, b) = (&al.segments[0], &al.segments[1]);
        assert!(
            (a.end_sec - 1000.0).abs() < 0.05,
            "boundary at {}",
            a.end_sec
        );
        assert_eq!(a.end_sec, b.start_sec);
        // Before the advert: external time = t / pal; after it the advert adds 95 s / pal.
        assert!((a.ext_at(500.0) - 500.0 / pal).abs() < 0.03, "{a:?}");
        assert!(
            (b.ext_at(1500.0) - (1500.0 + 95.0) / pal).abs() < 0.03,
            "{b:?}"
        );
        assert!(al.stray_anchors().is_empty(), "{:?}", al.stray_anchors());
    }

    #[test]
    fn rejects_a_different_film() {
        let reference = film(1200.0, 1);
        let other = film(1200.0, 2);
        let clips = [RefClip {
            start_sec: 0.0,
            features: reference,
        }];
        let al = analyze(&clips, 1200.0, &other, &mut |_| {});
        assert_eq!(al.verdict, Verdict::Mismatch, "{al:?}");
    }

    #[test]
    fn another_episode_with_the_same_opening_is_refused() {
        // Episodes of one series share their opening song and nothing else.
        let opening = film(90.0, 31);
        let this_episode = concat(&[opening.clone(), film(1350.0, 32)]);
        let other_episode = noisy(&concat(&[opening, film(1350.0, 33)]), 34);
        let clips = [RefClip {
            start_sec: 0.0,
            features: this_episode,
        }];
        let al = analyze(&clips, 1440.0, &other_episode, &mut |_| {});
        assert_eq!(al.verdict, Verdict::Mismatch, "{al:?}");
    }

    #[test]
    fn a_shorter_release_of_the_same_episode_still_matches() {
        // The dub's release lacks the 20 s recap that opens this one.
        let reference = film(1500.0, 41);
        let ext = noisy(&take(&reference, 20.0, 1480.0), 42);
        let clips = [RefClip {
            start_sec: 0.0,
            features: reference,
        }];
        let al = analyze(&clips, 1500.0, &ext, &mut |_| {});
        assert_eq!(al.verdict, Verdict::Match, "{al:?}");
        let pieces = pieces(&al, 1500.0, ext.duration_sec());
        // The film's first 20 s have nothing to play from the dub.
        assert!((pieces[0].ref_start - 20.0).abs() < 0.02, "{pieces:?}");
        assert!(pieces[0].ext_start.abs() < 0.02, "{pieces:?}");
    }

    #[test]
    fn correction_moves_each_piece_by_its_own_measured_error() {
        let pieces = [
            Piece {
                ref_start: 0.0,
                ref_end: 600.0,
                ext_start: 1.0,
                speed: 1.0,
            },
            Piece {
                ref_start: 600.0,
                ref_end: 1200.0,
                ext_start: 650.0,
                speed: 25.0 / 24.0,
            },
        ];
        // The first piece came out 12 ms late, the second is already right.
        let samples: Vec<(f64, f64)> = (0..10)
            .map(|i| (30.0 + i as f64 * 55.0, 12.0))
            .chain((0..10).map(|i| (630.0 + i as f64 * 55.0, 0.5)))
            .collect();
        let fixed = correct_pieces(&pieces, &[], &samples).expect("first piece moves");
        assert!((fixed[0].ext_start - 1.012).abs() < 1e-9, "{fixed:?}");
        assert_eq!(fixed[1], pieces[1]);
        // Errors below the envelopes' resolution change nothing.
        let quiet: Vec<(f64, f64)> = samples.iter().map(|s| (s.0, 2.0)).collect();
        assert!(correct_pieces(&pieces, &[], &quiet).is_none());
    }

    #[test]
    fn correction_never_reads_before_the_external_track_starts() {
        let pieces = [Piece {
            ref_start: 0.0,
            ref_end: 300.0,
            ext_start: 0.004,
            speed: 1.0,
        }];
        let samples: Vec<(f64, f64)> = (0..6).map(|i| (20.0 + i as f64 * 40.0, -10.0)).collect();
        let fixed = correct_pieces(&pieces, &[], &samples).expect("moves");
        assert_eq!(fixed[0].ext_start, 0.0);
        assert!((fixed[0].ref_start - 0.006).abs() < 1e-9, "{fixed:?}");
    }

    #[test]
    fn verification_finds_a_render_that_is_late() {
        let reference = film(900.0, 51);
        let late = concat(&[film(0.03, 52), reference.clone()]);
        let clips = [RefClip {
            start_sec: 0.0,
            features: reference,
        }];
        let stats = verify(&clips, 900.0, &late);
        assert!(stats.windows >= 20, "{stats:?}");
        assert!((stats.median_ms - 30.0).abs() < 6.0, "{stats:?}");
    }

    #[test]
    fn network_clips_still_align() {
        let reference = film(3600.0, 4);
        let ext = noisy(&concat(&[film(0.8, 8), take(&reference, 0.0, 3600.0)]), 12);
        let clips: Vec<RefClip> = (0..12)
            .map(|i| {
                let start = 120.0 + i as f64 * 280.0;
                RefClip {
                    start_sec: start,
                    features: take(&reference, start, 30.0),
                }
            })
            .collect();
        let al = analyze(&clips, 3600.0, &ext, &mut |_| {});
        assert_eq!(al.verdict, Verdict::Match, "{al:?}");
        assert!((al.headline_offset(3600.0) - 0.8).abs() < 0.015, "{al:?}");
    }

    #[test]
    fn a_stretch_one_clip_saw_stands_once_the_clip_is_widened() {
        let reference = film(3600.0, 61);
        // A 30 s advert at 300 s: only the first clip sees the film before it.
        let ext = noisy(
            &concat(&[
                take(&reference, 0.0, 300.0),
                film(30.0, 62),
                take(&reference, 300.0, 3300.0),
            ]),
            63,
        );
        let mut clips: Vec<RefClip> = (0..12)
            .map(|i| {
                let start = 120.0 + i as f64 * 280.0;
                RefClip {
                    start_sec: start,
                    features: take(&reference, start, 30.0),
                }
            })
            .collect();
        let al = analyze(&clips, 3600.0, &ext, &mut |_| {});
        assert_eq!(al.segments.len(), 1, "{al:?}");
        let strays = al.stray_anchors();
        assert!(
            !strays.is_empty() && strays.iter().all(|t| (120.0..150.0).contains(t)),
            "{strays:?}"
        );
        clips[0] = RefClip {
            start_sec: 104.0,
            features: take(&reference, 104.0, 62.0),
        };
        let al = analyze(&clips, 3600.0, &ext, &mut |_| {});
        assert_eq!(al.segments.len(), 2, "{al:?}");
        assert!(al.stray_anchors().is_empty(), "{al:?}");
        assert!((al.segments[0].ext_at(130.0) - 130.0).abs() < 0.015);
        assert!((al.segments[1].ext_at(1000.0) - 1030.0).abs() < 0.015);
    }

    #[test]
    fn a_window_on_a_cut_is_not_a_stray_but_a_stretch_away_from_one_is() {
        let anchor = |ref_sec: f64, offset: f64| Anchor {
            ref_sec,
            offset,
            ncc: 0.5,
            z: 8.0,
        };
        let segment = |start_sec: f64, end_sec: f64, offset: f64| Segment {
            start_sec,
            end_sec,
            speed: 1.0,
            intercept: offset,
            anchors: 20,
            rms_ms: 1.0,
        };
        // A 30 s advert at 620 s, as a streamed film measured it: the window centred at 620.17 s
        // holds both sides of the cut and matched somewhere between them.
        let mut al = Alignment {
            ratio: 1.0,
            start_offset: 0.0,
            segments: vec![segment(0.0, 619.99, 0.0), segment(619.99, 1200.0, 30.0)],
            anchors: vec![
                anchor(300.0, 0.0),
                anchor(620.17, -0.613),
                anchor(900.0, 30.0),
            ],
            windows: 3,
            matched: 3,
            median_z: 8.0,
            verdict: Verdict::Match,
        };
        assert!(al.stray_anchors().is_empty(), "{:?}", al.stray_anchors());
        // Far from any cut, a match no segment agrees with still counts.
        al.anchors.push(anchor(1000.0, 0.0));
        assert_eq!(al.stray_anchors(), vec![1000.0]);
        // With the film left in one piece there is no cut to excuse it.
        al.segments = vec![segment(0.0, 1200.0, 30.0)];
        assert_eq!(al.stray_anchors(), vec![300.0, 620.17, 1000.0]);
    }

    #[test]
    fn a_scene_the_release_replaced_stays_silent() {
        let reference = film(1500.0, 51);
        // The release swapped 35 s of the film at 700 s for a 60 s advert.
        let ext = noisy(
            &concat(&[
                take(&reference, 0.0, 700.0),
                film(60.0, 52),
                take(&reference, 735.0, 765.0),
            ]),
            53,
        );
        let clips = [RefClip {
            start_sec: 0.0,
            features: reference,
        }];
        let al = analyze(&clips, 1500.0, &ext, &mut |_| {});
        assert_eq!(al.verdict, Verdict::Match, "{al:?}");
        assert_eq!(al.segments.len(), 2, "{:?}", al.segments);
        let (a, b) = (&al.segments[0], &al.segments[1]);
        // Next to silence an edge may take in a few frames of noise: a tenth of a second at most.
        assert!((a.end_sec - 700.0).abs() < 0.12, "{a:?}");
        assert!((b.start_sec - 735.0).abs() < 0.12, "{b:?}");
        // Windows that hold the film on both sides of a cut agree with neither segment.
        assert!(al.stray_anchors().is_empty(), "{:?}", al.stray_anchors());
    }

    #[test]
    fn dialogue_the_film_does_not_share_after_an_advert_is_not_silenced() {
        let reference = film(1500.0, 71);
        // A 60 s advert at 700 s, then 8 s of the dub's own lines that share nothing with the
        // film's before the music and effects match again.
        let ext = noisy(
            &concat(&[
                take(&reference, 0.0, 700.0),
                film(60.0, 72),
                film(8.0, 73),
                take(&reference, 708.0, 792.0),
            ]),
            74,
        );
        let clips = [RefClip {
            start_sec: 0.0,
            features: reference,
        }];
        let al = analyze(&clips, 1500.0, &ext, &mut |_| {});
        assert_eq!(al.verdict, Verdict::Match, "{al:?}");
        assert_eq!(al.segments.len(), 2, "{:?}", al.segments);
        let (a, b) = (&al.segments[0], &al.segments[1]);
        assert_eq!(a.end_sec, b.start_sec, "{a:?} {b:?}");
        assert!((699.9..=708.1).contains(&a.end_sec), "{a:?}");
        assert!(al.stray_anchors().is_empty(), "{:?}", al.stray_anchors());
    }

    #[test]
    fn render_graph_fills_gaps_and_keeps_the_reference_clock() {
        let pieces = [
            Piece {
                ref_start: 0.6,
                ref_end: 100.0,
                ext_start: 0.0,
                speed: 1.0,
            },
            Piece {
                ref_start: 100.0,
                ref_end: 200.0,
                ext_start: 150.0,
                speed: 1.00007,
            },
        ];
        assert!(render_graph(&[], 0, "stereo", 48000, false, None).is_none());
        let graph = render_graph(&pieces, 1, "stereo", 48000, false, None).expect("graph");
        assert_eq!(graph.inputs.len(), 2);
        assert!(graph
            .filter
            .starts_with("anullsrc=r=48000:cl=stereo,atrim=end_sample=28800[g0]"));
        assert!(graph.filter.contains(
            "[0:a:1]aresample=48000,asetpts=N/SR/TB,atrim=start_sample=0,aformat=sample_fmts=fltp:channel_layouts=stereo,asetpts=N/SR/TB,apad=whole_len=4771200,atrim=end_sample=4771200[p0]"
        ));
        // 1.00007 is 57147 / 57143: FFmpeg's whole-hertz `asetrate` plays it exactly. The input
        // opens 100 ms early and the graph counts the rest at the first stage's rate.
        assert!(graph.filter.contains(
            "[1:a:1]aresample=57143,asetpts=N/SR/TB,atrim=start_sample=5714,asetrate=57147,aresample=48000,aformat"
        ));
        assert!(graph
            .filter
            .contains("apad=whole_len=4800000,atrim=end_sample=4800000[p1]"));
        assert!(graph
            .filter
            .ends_with("[g0][p0][p1]concat=n=3:v=0:a=1[out]"));
        assert!((graph.duration - 200.0).abs() < 1e-9);
        assert_eq!(graph.inputs[0].0, 0.0);
        assert!(
            (graph.inputs[1].0 - 149.9).abs() < 1e-9,
            "{:?}",
            graph.inputs
        );

        // A piece starting between two output samples reads from the sample it actually lands on:
        // 3.99999 s is the 3.8 s seek point plus 9600 samples.
        let between = [Piece {
            ref_start: 10.00001,
            ref_end: 20.0,
            ext_start: 4.0,
            speed: 1.0,
        }];
        let graph = render_graph(&between, 0, "mono", 48000, false, None).expect("graph");
        assert!(graph
            .filter
            .starts_with("anullsrc=r=48000:cl=mono,atrim=end_sample=480000[g0]"));
        assert!((graph.inputs[0].0 - 3.8).abs() < 1e-9, "{:?}", graph.inputs);
        assert!(
            graph.filter.contains("atrim=start_sample=9600,"),
            "{}",
            graph.filter
        );
        // Re-timing it across a grid point would move the seek on its own; reusing the first
        // render's seek point moves only the count.
        let moved = [Piece {
            ext_start: 4.00042,
            ..between[0]
        }];
        let fresh = render_graph(&moved, 0, "mono", 48000, false, None).expect("graph");
        assert!((fresh.inputs[0].0 - 3.9).abs() < 1e-9, "{:?}", fresh.inputs);
        let seeks: Vec<f64> = graph.inputs.iter().map(|i| i.0).collect();
        let graph = render_graph(&moved, 0, "mono", 48000, false, Some(&seeks)).expect("graph");
        assert!((graph.inputs[0].0 - 3.8).abs() < 1e-9, "{:?}", graph.inputs);
        assert!(
            graph.filter.contains("atrim=start_sample=9620,"),
            "{}",
            graph.filter
        );
        // A seek point past the piece's start is never reused.
        let graph = render_graph(&between, 0, "mono", 48000, false, Some(&[4.2])).expect("graph");
        assert!((graph.inputs[0].0 - 3.8).abs() < 1e-9, "{:?}", graph.inputs);
    }

    #[test]
    fn speeds_render_exactly_despite_whole_hertz_rates() {
        let pal = 25.0 / (24000.0 / 1001.0);
        assert_eq!(speed_stages(pal), vec![(48000, 50050)]);
        // NTSC from PAL is 960 / 1001: any multiple of 1001 Hz carries it exactly.
        let ntsc = speed_stages(1.0 / pal);
        assert_eq!(ntsc.len(), 1);
        assert_eq!(ntsc[0].0 as u64 * 960, ntsc[0].1 as u64 * 1001);
        // Clock drift of a few parts per million, as well as the usual frame-rate conversions.
        for speed in [
            1.00007,
            0.9999731,
            1.0000042,
            0.9999958,
            1.0000003,
            0.99999981,
            24.0 / 25.0,
            1.0427,
        ] {
            let stages = speed_stages(speed);
            assert!(
                !stages.is_empty() && stages.len() <= 2,
                "{speed}: {stages:?}"
            );
            assert!(
                stages.iter().all(|s| (RATE_MIN..=RATE_MAX).contains(&s.0)),
                "{speed}: {stages:?}"
            );
            let played: f64 = stages.iter().map(|&(n, p)| p as f64 / n as f64).product();
            // Under 40 microseconds over a three-hour film.
            assert!(
                (played - speed).abs() * 10800.0 < 4e-5,
                "{speed}: {stages:?} plays {played}"
            );
        }
    }

    fn noise(len: usize, seed: u64) -> Vec<f32> {
        let mut state = seed;
        (0..len)
            .map(|_| {
                state ^= state << 13;
                state ^= state >> 7;
                state ^= state << 17;
                (state % 20_001) as f32 / 10_000.0 - 1.0
            })
            .collect()
    }

    /// A film's track and a dub of it: shared music and effects under louder, different dialogue.
    fn mixes(seconds: usize, dub_delay: usize) -> (Vec<f32>, Vec<f32>) {
        let len = seconds * PCM_RATE as usize;
        let shared = noise(len, 61);
        let film: Vec<f32> = shared
            .iter()
            .zip(noise(len, 62))
            .map(|(a, b)| a * 0.6 + b * 0.8)
            .collect();
        let dub: Vec<f32> = std::iter::repeat_n(0.0, dub_delay)
            .chain(
                shared
                    .iter()
                    .zip(noise(len, 63))
                    .map(|(a, b)| a * 0.6 + b * 0.8),
            )
            .take(len)
            .collect();
        (film, dub)
    }

    fn taps_of(film: &[f32], starts: &[f64]) -> Vec<PcmTap> {
        let mut recorder = TapRecorder::new(
            &starts
                .iter()
                .map(|&s| (s, FINE_TAP_SEC))
                .collect::<Vec<_>>(),
        );
        for chunk in film.chunks(3001) {
            recorder.push(chunk);
        }
        starts
            .iter()
            .zip(recorder.finish())
            .filter_map(|(&start_sec, pcm)| {
                Some(PcmTap {
                    start_sec,
                    pcm: pcm?,
                })
            })
            .collect()
    }

    fn rendered_taps(rendered: &[f32], taps: &[PcmTap]) -> Vec<Option<Vec<f32>>> {
        let mut recorder = TapRecorder::new(&rendered_tap_ranges(taps));
        for chunk in rendered.chunks(4096) {
            recorder.push(chunk);
        }
        recorder.finish()
    }

    #[test]
    fn waveform_check_resolves_a_fraction_of_a_millisecond_across_languages() {
        // 11 samples at 8 kHz: the dub plays 1.375 ms late.
        let (film, dub) = mixes(200, 11);
        let starts = fine_tap_starts(0.0, 200.0);
        assert_eq!(starts.len(), 14);
        let taps = taps_of(&film, &starts);
        assert_eq!(taps.len(), starts.len());
        let stats = verify_fine(&taps, &rendered_taps(&dub, &taps));
        assert_eq!(stats.windows, taps.len(), "{stats:?}");
        assert!((stats.median_ms - 1.375).abs() < 0.03, "{stats:?}");
        assert!(
            stats.samples.iter().all(|s| (s.1 - 1.375).abs() < 0.05),
            "{stats:?}"
        );
        // Audio that is not this film gives no waveform match at all.
        let other = noise(film.len(), 64);
        assert_eq!(verify_fine(&taps, &rendered_taps(&other, &taps)).windows, 0);
    }

    #[test]
    fn taps_are_kept_whole_across_chunks_and_dropped_when_cut_short() {
        let pcm: Vec<f32> = (0..PCM_RATE as usize * 10).map(|i| i as f32).collect();
        let mut recorder = TapRecorder::new(&[(1.0, 2.0), (8.5, 2.0), (-1.0, 1.0)]);
        for chunk in pcm.chunks(777) {
            recorder.push(chunk);
        }
        let out = recorder.finish();
        assert_eq!(out.len(), 2);
        let first = out[0].as_ref().expect("whole");
        assert_eq!(first.len(), PCM_RATE as usize * 2);
        assert_eq!(first[0], PCM_RATE as f32);
        assert!(first.windows(2).all(|w| w[1] == w[0] + 1.0));
        assert!(out[1].is_none(), "the decode ended inside it");
    }

    #[test]
    fn waveform_errors_re_time_each_piece_and_its_drift() {
        let pieces = [
            Piece {
                ref_start: 0.0,
                ref_end: 600.0,
                ext_start: 10.462,
                speed: 1.0,
            },
            Piece {
                ref_start: 600.0,
                ref_end: 1800.0,
                ext_start: 635.82,
                speed: 1.0,
            },
            Piece {
                ref_start: 1800.0,
                ref_end: 2400.0,
                ext_start: 1840.0,
                speed: 1.0,
            },
        ];
        // Piece one is 1.8 ms late with one chance peak, piece two starts 0.5 ms early and loses
        // 2 ms per 1000 s, piece three has no waveform match and 15 ms on the envelopes.
        let mut fine: Vec<(f64, f64)> = (0..8).map(|i| (40.0 + i as f64 * 70.0, 1.8)).collect();
        fine.push((300.0, 37.0));
        fine.extend((0..16).map(|i| {
            let t = 640.0 + i as f64 * 70.0;
            (t, -0.5 + 0.002 * (t - 600.0))
        }));
        let coarse: Vec<(f64, f64)> = (0..5).map(|i| (1850.0 + i as f64 * 100.0, 15.0)).collect();
        let fixed = correct_pieces(&pieces, &fine, &coarse).expect("moves");
        assert!((fixed[0].ext_start - 10.4638).abs() < 1e-9, "{fixed:?}");
        assert_eq!(fixed[0].speed, 1.0);
        assert!(
            (fixed[1].ext_start - (635.82 - 0.0005)).abs() < 1e-7,
            "{fixed:?}"
        );
        assert!((fixed[1].speed - 1.000002).abs() < 1e-9, "{fixed:?}");
        assert!((fixed[2].ext_start - 1840.015).abs() < 1e-9, "{fixed:?}");
        // Under half a millisecond the render is already as exact as a seek can make it.
        let close: Vec<(f64, f64)> = (0..8).map(|i| (40.0 + i as f64 * 70.0, 0.3)).collect();
        assert!(correct_pieces(&pieces[..1], &close, &[]).is_none());
    }

    #[test]
    fn a_few_waveform_matches_still_correct_a_long_pieces_drift() {
        let piece = Piece {
            ref_start: 620.0,
            ref_end: 1200.0,
            ext_start: 649.348,
            speed: 1.0,
        };
        // 1.5 ms early at the cut and 1.6 ms late by the end, as a streamed film with only four
        // waveform matches in the piece measured it, plus one chance peak. Averaged, the error
        // is nearly zero, so only the drift tells.
        let error = |t: f64| -1.5 + 0.0053 * (t - 620.0);
        let mut fine: Vec<(f64, f64)> = [680.0, 830.0, 980.0, 1130.0]
            .iter()
            .map(|&t| (t, error(t)))
            .collect();
        fine.push((920.0, 1.2));
        let fixed = correct_pieces(&[piece], &fine, &[]).expect("moves");
        assert!(
            (fixed[0].ext_start - (649.348 - 0.0015)).abs() < 1e-9,
            "{fixed:?}"
        );
        assert!((fixed[0].speed - 1.0000053).abs() < 1e-12, "{fixed:?}");
    }

    #[test]
    fn extractor_matches_one_shot_features() {
        let pcm: Vec<f32> = (0..PCM_RATE as usize * 3)
            .map(|i| (i as f32 * 0.37).sin() * ((i / 400) % 3) as f32)
            .collect();
        let whole = features_from_pcm(&pcm);
        let mut streamed = FeatureExtractor::new();
        for chunk in pcm.chunks(1234) {
            streamed.push(chunk);
        }
        let streamed = streamed.finish();
        assert_eq!(whole.frames(), streamed.frames());
        assert!(whole
            .data
            .iter()
            .zip(&streamed.data)
            .all(|(a, b)| (a - b).abs() < 1e-4));
    }

    #[test]
    fn tells_which_side_of_a_cut_a_stretch_of_the_film_follows() {
        let reference = film(1200.0, 7);
        // The dub carries a 30 s advert at 620 s of the film, and runs PAL-fast throughout.
        let ratio = 24.0 / 25.0;
        let ext = noisy(
            &concat(&[
                take(&reference, 0.0, 620.0),
                film(30.0, 99),
                take(&reference, 620.0, 580.0),
            ]),
            5,
        )
        .stretched(1.0 / ratio);
        let segment = |intercept: f64| Segment {
            start_sec: 0.0,
            end_sec: 1200.0,
            speed: ratio,
            intercept,
            anchors: 10,
            rms_ms: 0.0,
        };
        let (first, second) = (segment(0.0), segment(30.0 * ratio));
        let clip = |start: f64| RefClip {
            start_sec: start,
            features: take(&reference, start, 12.0),
        };
        assert_eq!(follows(&clip(596.0), &ext, &first, &second), Follows::First);
        assert_eq!(
            follows(&clip(640.0), &ext, &first, &second),
            Follows::Second
        );
        // A stretch with the cut in its middle.
        assert_eq!(
            follows(&clip(614.0), &ext, &first, &second),
            Follows::Across
        );
        // A stretch that matches neither mapping (a scene the dub lacks) is not forced onto one.
        let elsewhere = (segment(400.0), segment(450.0));
        assert_eq!(
            follows(&clip(640.0), &ext, &elsewhere.0, &elsewhere.1),
            Follows::Neither
        );
        // Silence follows nothing.
        let silent = RefClip {
            start_sec: 640.0,
            features: Features {
                data: vec![0.0; (12.0 * FPS) as usize * BANDS],
            },
        };
        assert_eq!(follows(&silent, &ext, &first, &second), Follows::Neither);
    }
}
