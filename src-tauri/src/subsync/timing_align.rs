//! Lines subtitle timing up with a reference: another subtitle in the same video, or detected speech.
//! Only timing is compared, so the languages may differ. Every score is taken over the parts of the
//! reference that were really observed; unheard stretches are unknown, not silent.
use realfft::num_complex::Complex;
use realfft::RealFftPlanner;

const HZ: f32 = 20.0;
const NTSC: f32 = 24.0 / 23.976;
const PAL: f32 = 25.0 / 23.976;
const PAL_FILM: f32 = 25.0 / 24.0;
pub const RATIOS: [f32; 7] = [
    1.0,
    NTSC,
    1.0 / NTSC,
    PAL,
    1.0 / PAL,
    PAL_FILM,
    1.0 / PAL_FILM,
];

const LOCAL_SEC: f32 = 300.0;
const LOCAL_HOP_SEC: f32 = 150.0;
const START_TOL_SEC: f32 = 0.35;
const SWITCH_COST: f32 = 12.0;
const MIN_SEGMENT_CUES: usize = 12;

#[derive(Clone, Copy, Debug, PartialEq, serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Segment {
    pub from_sec: f32,
    pub to_sec: f32,
    pub offset_sec: f32,
    pub ratio: f32,
}

#[derive(Clone, Debug)]
pub struct Alignment {
    /// In source-cue time. The first segment starts at 0 and the last is open-ended.
    pub segments: Vec<Segment>,
    /// Correlation over the observed time, after the correction.
    pub ncc: f32,
    /// Share of cues whose start lands on a reference start.
    pub starts: f32,
}

#[derive(Clone, Copy, Debug)]
pub struct Peak {
    pub ratio: f32,
    pub offset_sec: f32,
    pub ncc: f32,
    /// Correlation lead over the best clearly different shift, at any speed.
    pub margin: f32,
}

/// Reference activity on a fixed grid, with the parts that were observed.
pub struct Reference {
    active: Vec<f32>,
    seen: Vec<f32>,
    starts: Vec<f32>,
}

fn frame(sec: f32) -> usize {
    (sec * HZ).round().max(0.0) as usize
}

fn paint(mask: &mut [f32], from: f32, to: f32) {
    let (a, b) = (frame(from).min(mask.len()), frame(to).min(mask.len()));
    if a < b {
        mask[a..b].fill(1.0);
    }
}

impl Reference {
    pub fn new(intervals: &[(f32, f32)], observed: &[(f32, f32)], duration_sec: f32) -> Self {
        let len = frame(duration_sec).max(1);
        let (mut active, mut seen) = (vec![0.0; len], vec![0.0; len]);
        for &(a, b) in observed {
            paint(&mut seen, a, b);
        }
        for &(a, b) in intervals {
            paint(&mut active, a, b);
        }
        for (a, s) in active.iter_mut().zip(&seen) {
            *a *= s;
        }
        let mut starts: Vec<f32> = intervals.iter().map(|i| i.0).collect();
        starts.sort_by(f32::total_cmp);
        Self {
            active,
            seen,
            starts,
        }
    }

    /// Speech likelihood (0 to 1) in evenly spaced frames, one run per listened-to stretch.
    pub fn from_speech(runs: &[(f32, Vec<f32>)], frame_sec: f32, duration_sec: f32) -> Self {
        let len = frame(duration_sec).max(1);
        let (mut active, mut seen) = (vec![0.0; len], vec![0.0; len]);
        for (start, values) in runs {
            let to = (frame(start + values.len() as f32 * frame_sec)).min(len);
            for i in frame(*start).min(to)..to {
                let at = ((i as f32 + 0.5) / HZ - start) / frame_sec;
                active[i] = values[(at.max(0.0) as usize).min(values.len() - 1)];
                seen[i] = 1.0;
            }
        }
        Self {
            active,
            seen,
            starts: Vec::new(),
        }
    }

    fn start_gap(&self, at: f32) -> f32 {
        let i = self.starts.partition_point(|&s| s < at);
        let after = self.starts.get(i).map_or(f32::MAX, |s| s - at);
        let before = i.checked_sub(1).map_or(f32::MAX, |i| at - self.starts[i]);
        after.min(before)
    }
}

struct Correlator {
    size: usize,
    planner: RealFftPlanner<f32>,
}

impl Correlator {
    fn new(len: usize, max_lag: usize) -> Self {
        Self {
            size: (len + max_lag + 1).next_power_of_two(),
            planner: RealFftPlanner::new(),
        }
    }

    fn spectrum(&mut self, signal: &[f32]) -> Vec<Complex<f32>> {
        let plan = self.planner.plan_fft_forward(self.size);
        let mut input = plan.make_input_vec();
        input[..signal.len()].copy_from_slice(signal);
        let mut out = plan.make_output_vec();
        // The buffers come from the plan itself, so their sizes always fit.
        let _ = plan.process(&mut input, &mut out);
        out
    }

    /// sum over t of a[t] * b[t - lag], for lag in -max_lag..=max_lag.
    fn correlate(
        &mut self,
        a: &[Complex<f32>],
        b: &[Complex<f32>],
        max_lag: usize,
    ) -> Vec<f32> {
        let plan = self.planner.plan_fft_inverse(self.size);
        let mut product: Vec<_> = a.iter().zip(b).map(|(x, y)| x * y.conj()).collect();
        let mut out = plan.make_output_vec();
        product[0].im = 0.0;
        if let Some(last) = product.last_mut() {
            last.im = 0.0;
        }
        let _ = plan.process(&mut product, &mut out);
        let scale = 1.0 / self.size as f32;
        (0..=2 * max_lag)
            .map(|i| out[(i + self.size - max_lag) % self.size] * scale)
            .collect()
    }
}

struct Sums {
    active: Vec<Complex<f32>>,
    seen: Vec<Complex<f32>>,
    n: f32,
    on: f32,
    on_sq: f32,
}

impl Sums {
    fn new(fft: &mut Correlator, active: &[f32], seen: &[f32]) -> Self {
        Self {
            n: seen.iter().sum(),
            on: active.iter().sum(),
            on_sq: active.iter().map(|v| v * v).sum(),
            active: fft.spectrum(active),
            seen: fft.spectrum(seen),
        }
    }

    /// Pearson correlation at every lag, over observed frames only.
    fn pearson(&self, fft: &mut Correlator, cues: &[Complex<f32>], max_lag: usize) -> Vec<f32> {
        let both = fft.correlate(&self.active, cues, max_lag);
        let cue = fft.correlate(&self.seen, cues, max_lag);
        let var_ref = self.on_sq - self.on * self.on / self.n;
        both.iter()
            .zip(&cue)
            .map(|(&ab, &b)| {
                let var_cue = b - b * b / self.n;
                // A shift that leaves the observed time nearly all on or all off proves nothing.
                if var_ref < 1.0 || var_cue < self.n * 0.02 {
                    return 0.0;
                }
                (ab - self.on * b / self.n) / (var_ref * var_cue).sqrt()
            })
            .collect()
    }
}

fn cue_mask(cues: &[(f32, f32)], ratio: f32, len: usize) -> Vec<f32> {
    let mut mask = vec![0.0; len];
    for &(a, b) in cues {
        paint(&mut mask, a * ratio, b * ratio);
    }
    mask
}

fn median(values: &mut [f32]) -> f32 {
    if values.is_empty() {
        return 0.0;
    }
    let mid = values.len() / 2;
    *values.select_nth_unstable_by(mid, f32::total_cmp).1
}

fn best_index(scores: &[f32]) -> usize {
    (0..scores.len())
        .max_by(|&a, &b| scores[a].total_cmp(&scores[b]))
        .unwrap_or(0)
}

/// The best single shift and speed. None when nothing can be compared.
pub fn global_peak(reference: &Reference, cues: &[(f32, f32)], max_shift_sec: f32) -> Option<Peak> {
    let len = reference.seen.len();
    let max_lag = frame(max_shift_sec).min(len);
    if cues.is_empty() || max_lag == 0 {
        return None;
    }
    let mut fft = Correlator::new(len, max_lag);
    let sums = Sums::new(&mut fft, &reference.active, &reference.seen);
    if sums.n < 1.0 {
        return None;
    }
    let mut found: Vec<(f32, Vec<f32>)> = Vec::new();
    for ratio in RATIOS {
        let spectrum = fft.spectrum(&cue_mask(cues, ratio, len));
        found.push((ratio, sums.pearson(&mut fft, &spectrum, max_lag)));
    }
    let (ratio, scores) = found
        .iter()
        .max_by(|a, b| a.1[best_index(&a.1)].total_cmp(&b.1[best_index(&b.1)]))?;
    let peak = best_index(scores);
    let offset_sec = (peak as f32 - max_lag as f32) / HZ;
    // Compared where the reference was observed, two speeds can describe the same correction.
    let centre = {
        let (mut sum, mut n) = (0.0f64, 0.0f64);
        for (i, &s) in reference.seen.iter().enumerate() {
            sum += (i as f32 * s) as f64;
            n += s as f64;
        }
        (sum / n.max(1.0)) as f32 / HZ
    };
    let mut rival = 0.0f32;
    for (other, values) in &found {
        for (i, &v) in values.iter().enumerate() {
            let shift = (i as f32 - max_lag as f32) / HZ;
            let there = (centre - shift) / other * ratio + offset_sec;
            if (there - centre).abs() > 2.0 {
                rival = rival.max(v);
            }
        }
    }
    Some(Peak {
        ratio: *ratio,
        offset_sec,
        ncc: scores[peak],
        margin: scores[peak] - rival,
    })
}

/// A stretch of the reference, correlated on its own so a cut elsewhere cannot blur it.
struct Local {
    from: usize,
    sums: Sums,
}

fn slice_around(mask: &[f32], from: usize, len: usize, max_lag: usize) -> Vec<f32> {
    let mut out = vec![0.0; len + 2 * max_lag];
    let first = max_lag.saturating_sub(from);
    let start = (from + first).saturating_sub(max_lag);
    let end = (from + len + max_lag).min(mask.len());
    if start < end {
        out[first..first + end - start].copy_from_slice(&mask[start..end]);
    }
    out
}

fn local_windows(reference: &Reference, fft: &mut Correlator, max_lag: usize) -> Vec<Local> {
    let (len, hop) = (frame(LOCAL_SEC), frame(LOCAL_HOP_SEC));
    let total = reference.seen.len();
    (0..total)
        .step_by(hop)
        .filter_map(|from| {
            let to = (from + len).min(total);
            // Shifted by max_lag so that cue slices can start before the window.
            let pad = |v: &[f32]| {
                let mut out = vec![0.0; max_lag];
                out.extend_from_slice(&v[from..to]);
                out
            };
            let sums = Sums::new(fft, &pad(&reference.active), &pad(&reference.seen));
            (sums.n > 60.0 * HZ && sums.on > 10.0 * HZ).then_some(Local { from, sums })
        })
        .collect()
}

fn candidate_offsets(
    whole: &[f32],
    locals: &[Local],
    fft: &mut Correlator,
    mask: &[f32],
    max_lag: usize,
) -> Vec<f32> {
    let mut found: Vec<(f32, f32)> = Vec::new();
    let mut push = |scores: &[f32], take: usize, weight: f32| {
        let mut order: Vec<usize> = (1..scores.len().saturating_sub(1))
            .filter(|&i| scores[i] >= scores[i - 1] && scores[i] > scores[i + 1])
            .collect();
        order.sort_by(|&a, &b| scores[b].total_cmp(&scores[a]));
        for &i in order.iter().take(take) {
            found.push(((i as f32 - max_lag as f32) / HZ, scores[i] * weight));
        }
    };
    push(whole, 3, 4.0);
    for local in locals {
        let cues = slice_around(mask, local.from, frame(LOCAL_SEC), max_lag);
        let spectrum = fft.spectrum(&cues);
        push(&local.sums.pearson(fft, &spectrum, max_lag), 2, 1.0);
    }
    found.sort_by(|a, b| b.1.total_cmp(&a.1));
    let mut kept: Vec<f32> = Vec::new();
    for (offset, _) in found {
        if kept.iter().all(|k| (k - offset).abs() > 0.15) {
            kept.push(offset);
        }
        if kept.len() == 48 {
            break;
        }
    }
    kept
}

/// Evidence that one cue belongs at `offset`: about 0 by chance, about 1 for a true match.
fn cue_evidence(
    reference: &Reference,
    filled: &[f32],
    density: f32,
    start_rate: f32,
    cue: (f32, f32),
    ratio: f32,
    offset: f32,
) -> f32 {
    let (a, b) = (cue.0 * ratio + offset, cue.1 * ratio + offset);
    let len = reference.seen.len();
    let (from, to) = (frame(a).min(len), frame(b).min(len));
    if a < 0.0 || to <= from {
        return 0.0;
    }
    if reference.seen[from] < 0.5 {
        return 0.0;
    }
    let inside = (filled[to] - filled[from]) / (to - from) as f32;
    let near = reference.start_gap(a) / START_TOL_SEC;
    let start = (-near * near).exp();
    (inside - density) * 0.8 + (start - start_rate) * 0.8
}

struct Path {
    score: f32,
    /// (first cue index, offset)
    steps: Vec<(usize, f32)>,
}

fn best_path(
    reference: &Reference,
    cues: &[(f32, f32)],
    ratio: f32,
    offsets: &[f32],
) -> Option<Path> {
    if offsets.is_empty() {
        return None;
    }
    let mut filled = Vec::with_capacity(reference.active.len() + 1);
    filled.push(0.0);
    let mut total = 0.0;
    for v in &reference.active {
        total += v;
        filled.push(total);
    }
    let seen: f32 = reference.seen.iter().sum();
    let density = total / seen.max(1.0);
    // Chance that a random start falls near some reference start.
    let start_rate =
        (reference.starts.len() as f32 * START_TOL_SEC * 1.77 / (seen / HZ).max(1.0)).min(0.9);
    let k = offsets.len();
    let mut score = vec![0.0f32; k];
    let mut from: Vec<Vec<u16>> = Vec::with_capacity(cues.len());
    for &cue in cues {
        let lead = best_index(&score);
        let jump = score[lead] - SWITCH_COST;
        let mut back = vec![0u16; k];
        for j in 0..k {
            let prior = if jump > score[j] {
                back[j] = lead as u16;
                jump
            } else {
                back[j] = j as u16;
                score[j]
            };
            score[j] = prior
                + cue_evidence(
                    reference, &filled, density, start_rate, cue, ratio, offsets[j],
                );
        }
        from.push(back);
    }
    let mut at = best_index(&score);
    let best = score[at];
    let mut steps = vec![(0usize, offsets[at])];
    for i in (0..cues.len()).rev() {
        let previous = from[i][at] as usize;
        if previous != at {
            steps.last_mut().expect("never empty").0 = i;
            steps.push((0, offsets[previous]));
            at = previous;
        }
    }
    steps.reverse();
    Some(Path { score: best, steps })
}

/// Exact shift from the starts that already agree to within half a second.
fn refine(reference: &Reference, cues: &[(f32, f32)], ratio: f32, offset: f32) -> f32 {
    let mut out = offset;
    for reach in [0.6, 0.3] {
        let mut gaps: Vec<f32> = cues
            .iter()
            .filter_map(|c| {
                let at = c.0 * ratio + out;
                let i = reference.starts.partition_point(|&s| s < at);
                let near = |j: usize| reference.starts.get(j).map(|s| s - at);
                let (after, before) = (near(i), i.checked_sub(1).and_then(near));
                [after, before]
                    .into_iter()
                    .flatten()
                    .min_by(|a, b| a.abs().total_cmp(&b.abs()))
                    .filter(|g| g.abs() <= reach)
            })
            .collect();
        if gaps.len() >= 8 {
            out += median(&mut gaps);
        }
    }
    out
}

fn applied(cues: &[(f32, f32)], segments: &[Segment]) -> Vec<(f32, f32)> {
    cues.iter()
        .map(|&(a, b)| {
            let s = segments
                .iter()
                .find(|s| a >= s.from_sec && a < s.to_sec)
                .or(segments.last());
            s.map_or((a, b), |s| {
                (a * s.ratio + s.offset_sec, b * s.ratio + s.offset_sec)
            })
        })
        .collect()
}

/// Full alignment against a reference subtitle, following cuts where scenes were added or removed.
pub fn align_to_subtitle(
    reference: &Reference,
    cues: &[(f32, f32)],
    max_shift_sec: f32,
) -> Option<Alignment> {
    let len = reference.seen.len();
    let max_lag = frame(max_shift_sec).min(len);
    if cues.len() < MIN_SEGMENT_CUES || reference.starts.len() < MIN_SEGMENT_CUES || max_lag == 0 {
        return None;
    }
    let mut fft = Correlator::new(len, max_lag);
    let whole = Sums::new(&mut fft, &reference.active, &reference.seen);
    let mut near = Correlator::new(frame(LOCAL_SEC) + 2 * max_lag, max_lag);
    let locals = local_windows(reference, &mut near, max_lag);
    let mut best: Option<(f32, Path)> = None;
    for ratio in RATIOS {
        let mask = cue_mask(cues, ratio, len + max_lag);
        let spectrum = fft.spectrum(&mask[..len]);
        let scores = whole.pearson(&mut fft, &spectrum, max_lag);
        let offsets = candidate_offsets(&scores, &locals, &mut near, &mask, max_lag);
        if let Some(path) = best_path(reference, cues, ratio, &offsets) {
            if best.as_ref().is_none_or(|b| path.score > b.1.score) {
                best = Some((ratio, path));
            }
        }
    }
    let (ratio, path) = best?;

    let mut runs: Vec<(usize, usize, f32)> = Vec::new();
    for (i, &(from, offset)) in path.steps.iter().enumerate() {
        let to = path.steps.get(i + 1).map_or(cues.len(), |s| s.0);
        if to - from < MIN_SEGMENT_CUES && path.steps.len() > 1 {
            if let Some(last) = runs.last_mut() {
                last.1 = to;
                continue;
            }
        }
        let offset = refine(reference, &cues[from..to], ratio, offset);
        match runs.last_mut() {
            Some(last) if (last.2 - offset).abs() < 0.3 => last.1 = to,
            _ => runs.push((from, to, offset)),
        }
    }
    let segments: Vec<Segment> = runs
        .iter()
        .enumerate()
        .map(|(i, &(from, _, offset_sec))| Segment {
            from_sec: if i == 0 { 0.0 } else { cues[from].0 },
            to_sec: runs.get(i + 1).map_or(f32::MAX, |r| cues[r.0].0),
            offset_sec,
            ratio,
        })
        .collect();
    let fixed = applied(cues, &segments);
    let spectrum = fft.spectrum(&cue_mask(&fixed, 1.0, len));
    let scores = whole.pearson(&mut fft, &spectrum, max_lag);
    let inside: Vec<_> = fixed
        .iter()
        .filter(|c| c.0 >= 0.0 && reference.seen.get(frame(c.0)).is_some_and(|&s| s > 0.5))
        .collect();
    let starts = inside
        .iter()
        .filter(|c| reference.start_gap(c.0) <= START_TOL_SEC)
        .count() as f32
        / inside.len().max(1) as f32;
    Some(Alignment {
        ncc: scores[max_lag],
        starts,
        segments,
    })
}

/// Whole-file evidence: no wrong film passed these in 1,023 real mismatched pairs from 93 titles.
const SUBTITLE_MIN_NCC: f32 = 0.40;
const SUBTITLE_MIN_STARTS: f32 = 0.40;
/// Speech evidence: the lead over other shifts must grow as less is heard.
const SPEECH_MIN_NCC: f32 = 0.25;
const SPEECH_LEAD_SEC: f32 = 20.0;
const SPEECH_MIN_LEAD: f32 = 0.05;

impl Alignment {
    pub fn is_reliable(&self) -> bool {
        self.ncc >= SUBTITLE_MIN_NCC && self.starts >= SUBTITLE_MIN_STARTS
    }
}

impl Peak {
    pub fn is_reliable(&self, heard_sec: f32) -> bool {
        self.ncc >= SPEECH_MIN_NCC
            && self.margin >= (SPEECH_LEAD_SEC / heard_sec.max(1.0)).max(SPEECH_MIN_LEAD)
    }
}
