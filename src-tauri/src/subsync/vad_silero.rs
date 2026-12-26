//! Silero VAD (16 kHz) in plain Rust, so every platform gets the same speech detector without an
//! ONNX runtime. `silero_vad_16k.bin` holds the original network's weights in the order read here.
use std::sync::OnceLock;

const WEIGHTS: &[u8] = include_bytes!("../models/silero_vad_16k.bin");
pub const WIN: usize = 512;
const CONTEXT: usize = 64;
const FFT: usize = 256;
const HOP: usize = 128;
const BINS: usize = FFT / 2 + 1;
const HIDDEN: usize = 128;

struct Conv {
    inputs: usize,
    outputs: usize,
    stride: usize,
    weight: Vec<f32>,
    bias: Vec<f32>,
}

struct Net {
    basis: Vec<f32>,
    encoder: [Conv; 4],
    /// Input and state weights side by side: one row per gate unit.
    lstm: Vec<f32>,
    lstm_bias: Vec<f32>,
    out: Vec<f32>,
    out_bias: f32,
}

fn dot(a: &[f32], b: &[f32]) -> f32 {
    let (a8, b8) = (a.chunks_exact(8), b.chunks_exact(8));
    let tail: f32 = a8.remainder().iter().zip(b8.remainder()).map(|(x, y)| x * y).sum();
    let mut lanes = [0.0f32; 8];
    for (x, y) in a8.zip(b8) {
        for i in 0..8 {
            lanes[i] += x[i] * y[i];
        }
    }
    tail + lanes.iter().sum::<f32>()
}

fn net() -> &'static Net {
    static NET: OnceLock<Net> = OnceLock::new();
    NET.get_or_init(|| {
        let mut values = WEIGHTS
            .chunks_exact(4)
            .map(|b| f32::from_le_bytes([b[0], b[1], b[2], b[3]]));
        let mut take = |n: usize| values.by_ref().take(n).collect::<Vec<f32>>();
        let basis = take(BINS * 2 * FFT);
        let encoder = [(BINS, 128, 1), (128, 64, 2), (64, 64, 2), (64, 128, 1)].map(
            |(inputs, outputs, stride)| Conv {
                inputs,
                outputs,
                stride,
                weight: by_frame(&take(outputs * inputs * 3), inputs),
                bias: take(outputs),
            },
        );
        let (input, state) = (take(4 * HIDDEN * HIDDEN), take(4 * HIDDEN * HIDDEN));
        let (bias_in, bias_state) = (take(4 * HIDDEN), take(4 * HIDDEN));
        Net {
            basis,
            encoder,
            lstm: input
                .chunks(HIDDEN)
                .zip(state.chunks(HIDDEN))
                .flat_map(|(a, b)| a.iter().chain(b).copied())
                .collect(),
            lstm_bias: bias_in.iter().zip(&bias_state).map(|(a, b)| a + b).collect(),
            out: take(HIDDEN),
            out_bias: take(1)[0],
        }
    })
}

/// Stored as channel-then-frame; kept as frame-then-channel to match the time-major input.
fn by_frame(weight: &[f32], inputs: usize) -> Vec<f32> {
    weight
        .chunks_exact(inputs * 3)
        .flat_map(|row| (0..inputs * 3).map(|i| row[(i % inputs) * 3 + i / inputs]))
        .collect()
}

impl Conv {
    /// `x` is time-major (frames x channels), padded by one frame at each end.
    fn run(&self, x: &[f32], frames: usize) -> (Vec<f32>, usize) {
        let mut padded = vec![0.0; (frames + 2) * self.inputs];
        padded[self.inputs..(frames + 1) * self.inputs].copy_from_slice(x);
        let steps = (frames - 1) / self.stride + 1;
        let mut out = Vec::with_capacity(steps * self.outputs);
        for step in 0..steps {
            let at = step * self.stride * self.inputs;
            let window = &padded[at..at + 3 * self.inputs];
            for o in 0..self.outputs {
                let row = &self.weight[o * self.inputs * 3..(o + 1) * self.inputs * 3];
                out.push((dot(row, window) + self.bias[o]).max(0.0));
            }
        }
        (out, steps)
    }
}

fn sigmoid(x: f32) -> f32 {
    1.0 / (1.0 + (-x).exp())
}

/// One speech probability per 512-sample (32 ms) frame.
pub fn probs(pcm: &[f32]) -> Vec<f32> {
    let net = net();
    let (mut hidden, mut cell) = (vec![0.0f32; HIDDEN], vec![0.0f32; HIDDEN]);
    let mut context = [0.0f32; CONTEXT];
    let mut result = Vec::with_capacity(pcm.len() / WIN);
    let mut frame = [0.0f32; CONTEXT + WIN + CONTEXT];
    for chunk in pcm.chunks_exact(WIN) {
        frame[..CONTEXT].copy_from_slice(&context);
        frame[CONTEXT..CONTEXT + WIN].copy_from_slice(chunk);
        for i in 0..CONTEXT {
            frame[CONTEXT + WIN + i] = frame[CONTEXT + WIN - 2 - i];
        }
        let mut frames = (frame.len() - FFT) / HOP + 1;
        let mut x = Vec::with_capacity(frames * BINS);
        for f in 0..frames {
            let part = &frame[f * HOP..f * HOP + FFT];
            for b in 0..BINS {
                let re = dot(&net.basis[b * FFT..(b + 1) * FFT], part);
                let im = dot(&net.basis[(BINS + b) * FFT..(BINS + b + 1) * FFT], part);
                x.push((re * re + im * im).sqrt());
            }
        }
        for conv in &net.encoder {
            (x, frames) = conv.run(&x, frames);
        }
        x.truncate(HIDDEN);
        x.extend_from_slice(&hidden);
        let gate = |i: usize| {
            dot(&net.lstm[i * 2 * HIDDEN..(i + 1) * 2 * HIDDEN], &x) + net.lstm_bias[i]
        };
        for i in 0..HIDDEN {
            let input = sigmoid(gate(i));
            let forget = sigmoid(gate(HIDDEN + i));
            cell[i] = forget * cell[i] + input * gate(2 * HIDDEN + i).tanh();
            hidden[i] = sigmoid(gate(3 * HIDDEN + i)) * cell[i].tanh();
        }
        let logit: f32 = hidden.iter().zip(&net.out).map(|(h, w)| h.max(0.0) * w).sum();
        result.push(sigmoid(logit + net.out_bias));
        context.copy_from_slice(&chunk[WIN - CONTEXT..]);
    }
    result
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn silence_is_not_speech_and_every_frame_gets_a_probability() {
        let out = probs(&vec![0.0; WIN * 40]);
        assert_eq!(out.len(), 40);
        assert!(out.iter().all(|p| (0.0..0.2).contains(p)), "{out:?}");
    }

    /// Values from the original Silero ONNX model for the same signal.
    #[test]
    fn matches_the_original_model() {
        let pcm = reference_signal();
        let out = probs(&pcm);
        for (i, want) in ORIGINAL {
            assert!((out[i] - want).abs() < 1e-3, "frame {i}: {} vs {want}", out[i]);
        }
    }

    const ORIGINAL: [(usize, f32); 13] = [
        (0, 0.0028), (5, 0.2333), (10, 0.1223), (15, 0.0848), (20, 0.1828), (25, 0.1057), (30, 0.1066), (35, 0.2014), (40, 0.1350), (45, 0.0689), (50, 0.0157), (55, 0.2137), (59, 0.0572),
    ];

    /// A buzzing vowel with moving formants, which the model hears as a voice.
    fn reference_signal() -> Vec<f32> {
        (0..WIN * 60)
            .map(|i| {
                let t = i as f32 / 16000.0;
                let pitch = 120.0 + 15.0 * (t * 5.0).sin();
                let envelope = (0.5 - 0.5 * (t * 9.0).cos()).powi(2);
                (1..=24)
                    .map(|h| {
                        let f = pitch * h as f32;
                        let near = |c: f32, w: f32| (-((f - c) / w).powi(2)).exp();
                        let gain = near(600.0 + 150.0 * (t * 3.0).sin(), 180.0)
                            + 0.6 * near(1300.0, 250.0)
                            + 0.3 * near(2500.0, 300.0);
                        gain * (std::f32::consts::TAU * f * t).sin()
                    })
                    .sum::<f32>()
                    * envelope
                    * 0.12
            })
            .collect()
    }
}
